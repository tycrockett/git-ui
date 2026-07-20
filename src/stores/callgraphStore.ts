import { atom } from "jotai";
import Fuse from "fuse.js";
import { getConnectedNodes, type VizGraph, type VizNode } from "../services/vizGraph";
import { importGraphToVizGraph } from "../services/callGraph";
import { buildImportGraph, type ImportGraph } from "../services/importGraph";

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
export const depthFilterAtom = atom<DepthFilter>("all");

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
  const graph = get(callGraphAtom);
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
  const graph = get(callGraphAtom);
  if (!graph) return new Set<string>();

  const query = get(callgraphSearchQueryAtom).trim();
  const exclusiveRoot = get(exclusiveRootAtom);
  const depth = get(depthFilterAtom);

  let candidates = new Set(graph.nodes.keys());

  if (exclusiveRoot && graph.adjacency.has(exclusiveRoot)) {
    candidates = getConnectedNodes(graph, exclusiveRoot, depth);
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
  const graph = get(callGraphAtom);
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
    set(selectedNodeIdsAtom, new Set());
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
