import { atom } from "jotai";
import { getConnectedNodes, type VizGraph, type VizNode } from "../services/vizGraph";
import {
  importGraphToVizGraph,
  buildClaudeIndex,
  extractClaudeResultText,
  parseClaudeResponse,
  type ClaudeResult,
} from "../services/callGraph";
import { buildImportGraph, type ImportGraph } from "../services/importGraph";

export const importGraphAtom = atom<ImportGraph | null>(null);
export const callGraphAtom = atom<VizGraph | null>(null);
export const callgraphErrorAtom = atom<string | null>(null);
export const callgraphLoadingAtom = atom<{ current: number; total: number } | null>(null);
export const callgraphDirectoryAtom = atom<string>("");

export const selectedNodeIdsAtom = atom<Set<string>>(new Set<string>());

export const callgraphSearchQueryAtom = atom("");

export type SearchMode = "filter" | "claude";
export const searchModeAtom = atom<SearchMode>("filter");

// Claude-assisted search: null = not run yet (no filtering), [] = ran, no matches.
export const claudeResultsAtom = atom<ClaudeResult[] | null>(null);
export const claudeSearchLoadingAtom = atom(false);
export const claudeSearchErrorAtom = atom<string | null>(null);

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

export const filteredNodeIdsAtom = atom((get) => {
  const graph = get(callGraphAtom);
  if (!graph) return new Set<string>();
  const ig = get(importGraphAtom);

  const query = get(callgraphSearchQueryAtom).toLowerCase();
  const exclusiveRoot = get(exclusiveRootAtom);
  const depth = get(depthFilterAtom);

  let candidates = new Set(graph.nodes.keys());

  if (exclusiveRoot && graph.adjacency.has(exclusiveRoot)) {
    candidates = getConnectedNodes(graph, exclusiveRoot, depth);
  }

  if (get(searchModeAtom) === "claude") {
    const results = get(claudeResultsAtom);
    if (!results) return candidates;
    const ids = new Set(results.map((r) => r.fileId));
    return new Set([...candidates].filter((id) => ids.has(id)));
  }

  if (query) {
    const terms = query.split(",").map((t) => t.trim()).filter((t) => t.length > 0);
    if (terms.length > 0) {
      const matched = new Set<string>();
      for (const id of candidates) {
        const node = graph.nodes.get(id);
        if (!node) continue;
        // Include the file's exported symbol names so searching a function or
        // component name surfaces the file that defines it.
        const symbols = ig?.nodes.get(id)?.exports.map((e) => e.name).join(" ") ?? "";
        const haystack = `${node.label} ${node.type} ${node.description ?? ""} ${symbols}`.toLowerCase();
        if (terms.some((term) => haystack.includes(term))) matched.add(id);
      }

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

const CLAUDE_SEARCH_INSTRUCTIONS = [
  "You are a code search assistant. From the project index below, select the files",
  "(and specific exported symbols) most relevant to the user's query.",
  "Do NOT use any tools. Answer only from the provided index.",
  "Output ONLY the matches, one per line, no prose, no markdown, no code fences.",
  "Each line is an exact file path from the index, optionally followed by ' | ' and a",
  "comma-separated list of the specific relevant symbol names from that file.",
  "Example:",
  "src/auth/login.ts | login, validateToken",
  "Return at most 40 lines, most relevant first.",
].join("\n");

export const runClaudeSearchAtom = atom(null, async (get, set, query: string) => {
  const q = query.trim();
  const ig = get(importGraphAtom);
  const graph = get(callGraphAtom);
  const dir = get(callgraphDirectoryAtom);
  if (!q || !ig || !graph) return;

  set(claudeSearchLoadingAtom, true);
  set(claudeSearchErrorAtom, null);
  try {
    const prompt = `${CLAUDE_SEARCH_INSTRUCTIONS}\n\nQuery: ${q}\n\nProject index:\n${buildClaudeIndex(ig)}`;
    const res = await window.cli.run(
      "claude",
      [
        "-p", prompt,
        "--output-format", "json",
        "--disallowed-tools", "Bash", "Read", "Edit", "Write", "Glob", "Grep", "WebFetch", "WebSearch", "Task",
      ],
      dir,
    );
    const parsed = parseClaudeResponse(extractClaudeResultText(res.stdout), ig);
    set(claudeResultsAtom, parsed);
    if (parsed.length === 0) set(claudeSearchErrorAtom, "Claude returned no matches.");
  } catch (err: any) {
    set(claudeSearchErrorAtom, err?.message || "Claude search failed. Is the claude CLI installed?");
    set(claudeResultsAtom, null);
  } finally {
    set(claudeSearchLoadingAtom, false);
  }
});

export const clearClaudeSearchAtom = atom(null, (_get, set) => {
  set(claudeResultsAtom, null);
  set(claudeSearchErrorAtom, null);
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
