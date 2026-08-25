import { atom } from "jotai";
import Fuse from "fuse.js";
import { getConnectedNodes, type VizGraph, type VizNode } from "../services/vizGraph";
import { importGraphToVizGraph } from "../services/callGraph";
import { buildImportGraph, type ImportGraph } from "../services/importGraph";
import { settingsAtom } from "./directoryStore";

export const importGraphAtom = atom<ImportGraph | null>(null);
export const callGraphAtom = atom<VizGraph | null>(null);
export const callgraphErrorAtom = atom<string | null>(null);
export const callgraphLoadingAtom = atom<{ current: number; total: number } | null>(null);
export const callgraphDirectoryAtom = atom<string>("");

export const selectedNodeIdsAtom = atom<Set<string>>(new Set<string>());

export const callgraphSearchQueryAtom = atom("");

export type LayoutMode = "hierarchical" | "force-directed";
export const layoutModeAtom = atom<LayoutMode>("force-directed");

export type DepthFilter = 1 | 2 | 3 | "all";
export const exclusiveRootAtom = atom<string | null>(null);
export const depthFilterAtom = atom<DepthFilter>(2);

// ---- Claude session drive ----
// The graph is a view onto one claude session's working set. Picked once when the
// tab opens; re-picking means closing the tab and running /callgraph again.

// `directory` is where the connection was made — the graph, focus set, and the
// picker's own listing are all scoped to it, so the connection dies with it.
export type ClaudeSessionRef = {
  pid: number;
  sessionId: string;
  label: string | null;
  directory: string;
};
export const connectedSessionAtom = atom<ClaudeSessionRef | null>(null);

export type FocusRole = "focus" | "context";
export const focusSetAtom = atom<Map<string, FocusRole>>(new Map<string, FocusRole>());

function basename(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? p : p.slice(i + 1);
}

// Node ids come from `git ls-files`, so they are repo-relative; claude sends
// absolute paths. Anything outside the repo stays verbatim and lands as an orphan.
export function toRepoRelative(raw: string, dir: string): string {
  let p = raw.trim();
  if (p.startsWith("file://")) p = p.slice("file://".length);
  const prefix = dir.endsWith("/") ? dir : dir + "/";
  if (dir && p.startsWith(prefix)) p = p.slice(prefix.length);
  if (p.startsWith("./")) p = p.slice(2);
  return p;
}

export const applyFocusSetAtom = atom(
  null,
  (get, set, entries: { path: string; role: FocusRole }[]) => {
    const dir = get(settingsAtom).directory;
    const next = new Map<string, FocusRole>();
    for (const e of entries) {
      const id = toRepoRelative(e.path ?? "", dir);
      if (id) next.set(id, e.role === "context" ? "context" : "focus");
    }
    // Not awaited: the MCP request times out at 10s and a first build can outrun
    // that. The canvas fills in on its own when the build lands.
    if (dir && !get(callGraphAtom)) set(buildCallGraphAtom, dir);
    set(focusSetAtom, next);
  },
);

export const disconnectCallgraphAtom = atom(null, (_get, set) => {
  set(connectedSessionAtom, null);
  set(callgraphErrorAtom, null);
  set(focusSetAtom, new Map<string, FocusRole>());
  set(selectedNodeIdsAtom, new Set<string>());
  set(exclusiveRootAtom, null);
  set(callgraphSearchQueryAtom, "");
});

// Paths claude named that the import graph has never heard of — a file it is
// about to create, a .md, a config. Shown edgeless rather than dropped.
export const displayGraphAtom = atom((get) => {
  const graph = get(callGraphAtom);
  if (!graph) return null;
  const focusSet = get(focusSetAtom);
  const missing = [...focusSet.keys()].filter((id) => !graph.nodes.has(id));
  if (missing.length === 0) return graph;

  const nodes = new Map(graph.nodes);
  const adjacency = new Map(graph.adjacency);
  for (const id of missing) {
    const ext = basename(id).split(".").pop();
    nodes.set(id, {
      id,
      type: ext && ext !== id ? ext : "file",
      label: basename(id),
      description: id,
    });
    adjacency.set(id, { outgoing: [], incoming: [] });
  }
  return { nodes, edges: graph.edges, adjacency } as VizGraph;
});

// Focus paths bring their neighborhood; context paths appear alone.
export const focusedNodeIdsAtom = atom((get) => {
  const graph = get(displayGraphAtom);
  const focusSet = get(focusSetAtom);
  if (!graph || focusSet.size === 0) return new Set<string>();

  const depth = get(depthFilterAtom);
  const ids = new Set<string>();
  for (const [id, role] of focusSet) {
    if (role !== "focus" || !graph.adjacency.has(id)) {
      ids.add(id);
      continue;
    }
    for (const n of getConnectedNodes(graph, id, depth)) ids.add(n);
  }
  return ids;
});

export const callgraphSidebarVisibleAtom = atom(true);
export const callgraphSidebarWidthAtom = atom(320);

// ---- Collection: the running "prompt basket" of files + symbols ----

export const collectedAtom = atom<Set<string>>(new Set<string>());

export const toggleCollectedAtom = atom(null, (get, set, token: string) => {
  const next = new Set(get(collectedAtom));
  if (next.has(token)) next.delete(token);
  else next.add(token);
  set(collectedAtom, next);
});

export const collectManyAtom = atom(null, (get, set, tokens: string[]) => {
  const next = new Set(get(collectedAtom));
  for (const t of tokens) next.add(t);
  set(collectedAtom, next);
});

export const removeCollectedAtom = atom(null, (get, set, token: string) => {
  const next = new Set(get(collectedAtom));
  next.delete(token);
  set(collectedAtom, next);
});

export const clearCollectedAtom = atom(null, (_get, set) => {
  set(collectedAtom, new Set());
});

export const collectedPromptAtom = atom((get) => [...get(collectedAtom)].join(", "));

// ---- Derived views (mirror visualizeStore, bound to callGraphAtom) ----

type SearchRecord = {
  id: string;
  label: string;
  path: string;
  type: string;
  symbols: string;
};

// Rebuilds only when the graph changes, not on every keystroke. Indexes each
// file by name, path, type, and its exported symbol names so a fuzzy query for
// a function/component surfaces the file that defines it. Mirrors the fuse.js
// setup in services/fileSearch.ts.
export const searchIndexAtom = atom((get) => {
  const graph = get(displayGraphAtom);
  if (!graph) return null;
  const ig = get(importGraphAtom);
  const records: SearchRecord[] = [...graph.nodes.values()].map((n) => ({
    id: n.id,
    label: n.label,
    path: n.id,
    type: n.type,
    symbols: ig?.nodes.get(n.id)?.exports.map((e) => e.name).join(" ") ?? "",
  }));
  return new Fuse(records, {
    keys: [
      { name: "label", weight: 2 },
      { name: "symbols", weight: 1.5 },
      { name: "path", weight: 1 },
      { name: "type", weight: 0.5 },
    ],
    threshold: 0.4,
    distance: 200,
    ignoreLocation: true,
  });
});

export const filteredNodeIdsAtom = atom((get) => {
  const graph = get(displayGraphAtom);
  if (!graph) return new Set<string>();

  const query = get(callgraphSearchQueryAtom).trim();
  const exclusiveRoot = get(exclusiveRootAtom);
  const depth = get(depthFilterAtom);

  let candidates = get(focusedNodeIdsAtom);
  if (candidates.size === 0) return candidates;

  if (exclusiveRoot && graph.adjacency.has(exclusiveRoot)) {
    const within = getConnectedNodes(graph, exclusiveRoot, depth);
    candidates = new Set([...candidates].filter((id) => within.has(id)));
  }

  if (query) {
    const fuse = get(searchIndexAtom);
    if (fuse) {
      const matched = new Set(
        fuse.search(query).map((r) => r.item.id).filter((id) => candidates.has(id)),
      );

      // Pull in direct neighbors so matched nodes keep their edges for context.
      const withConnections = new Set(matched);
      for (const id of matched) {
        const adj = graph.adjacency.get(id);
        if (!adj) continue;
        for (const dep of [...adj.outgoing, ...adj.incoming]) {
          if (candidates.has(dep)) withConnections.add(dep);
        }
      }
      candidates = withConnections;
    }
  }

  return candidates;
});

export const selectedNodesDataAtom = atom((get) => {
  const graph = get(displayGraphAtom);
  const ids = get(selectedNodeIdsAtom);
  if (!graph) return [];
  return [...ids]
    .map((id) => graph.nodes.get(id))
    .filter(Boolean) as VizNode[];
});

export const selectNodeAtom = atom(
  null,
  (get, set, payload: { nodeId: string; additive: boolean }) => {
    const current = get(selectedNodeIdsAtom);
    if (payload.additive) {
      const next = new Set(current);
      if (next.has(payload.nodeId)) next.delete(payload.nodeId);
      else next.add(payload.nodeId);
      set(selectedNodeIdsAtom, next);
    } else {
      set(selectedNodeIdsAtom, new Set([payload.nodeId]));
    }
    set(callgraphSidebarVisibleAtom, true);
  },
);

export const selectNodesAtom = atom(null, (_get, set, nodeIds: string[]) => {
  set(selectedNodeIdsAtom, new Set(nodeIds));
  if (nodeIds.length > 0) set(callgraphSidebarVisibleAtom, true);
});

export const clearSelectionAtom = atom(null, (_get, set) => {
  set(selectedNodeIdsAtom, new Set());
});

export const setExclusiveViewAtom = atom(null, (_get, set, nodeId: string) => {
  set(exclusiveRootAtom, nodeId);
});

export const clearExclusiveViewAtom = atom(null, (_get, set) => {
  set(exclusiveRootAtom, null);
});

export const buildCallGraphAtom = atom(null, async (_get, set, dir: string) => {
  set(callgraphDirectoryAtom, dir);
  set(callgraphErrorAtom, null);
  set(callgraphLoadingAtom, { current: 0, total: 0 });
  try {
    const ig = await buildImportGraph(dir, (current, total) => {
      set(callgraphLoadingAtom, { current, total });
    });
    set(importGraphAtom, ig);
    set(callGraphAtom, importGraphToVizGraph(ig));
    set(selectedNodeIdsAtom, new Set<string>());
    set(exclusiveRootAtom, null);
    if (ig.nodes.size === 0) {
      set(callgraphErrorAtom, "No code files found. Is this a git repository?");
    }
  } catch (err: any) {
    set(callgraphErrorAtom, err?.message || "Failed to build call graph");
  } finally {
    set(callgraphLoadingAtom, null);
  }
});
