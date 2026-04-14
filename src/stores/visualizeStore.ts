import { atom } from "jotai";
import {
  buildImportGraph,
  getTransitiveDeps,
  type ImportGraph,
  type ImportGraphNode,
} from "../services/importGraph";
import { settingsAtom } from "./directoryStore";

export const importGraphAtom = atom<ImportGraph | null>(null);
export const visualizeLoadingAtom = atom(false);
export const visualizeErrorAtom = atom<string | null>(null);
export const visualizeProgressAtom = atom<{ current: number; total: number } | null>(null);

export const selectedNodeIdsAtom = atom<Set<string>>(new Set<string>());
export const hoveredNodeIdAtom = atom<string | null>(null);

export const visualizeSearchQueryAtom = atom("");
export const showOnlyChangedAtom = atom(false);

export type LayoutMode = "hierarchical" | "force-directed";
export const layoutModeAtom = atom<LayoutMode>("force-directed");

export type DepthFilter = 1 | 2 | 3 | "all";
export const exclusiveRootAtom = atom<string | null>(null);
export const depthFilterAtom = atom<DepthFilter>("all");

export const visualizeSidebarVisibleAtom = atom(false);
export const visualizeSidebarWidthAtom = atom(300);

export const filteredNodeIdsAtom = atom((get) => {
  const graph = get(importGraphAtom);
  if (!graph) return new Set<string>();

  const query = get(visualizeSearchQueryAtom).toLowerCase();
  const changedOnly = get(showOnlyChangedAtom);
  const exclusiveRoot = get(exclusiveRootAtom);
  const depth = get(depthFilterAtom);

  let candidates = new Set(graph.nodes.keys());

  if (exclusiveRoot && graph.adjacency.has(exclusiveRoot)) {
    candidates = getTransitiveDeps(graph, exclusiveRoot, depth);
  }

  if (changedOnly) {
    candidates = new Set(
      [...candidates].filter((id) => {
        const node = graph.nodes.get(id);
        return node && node.gitStatus !== "unmodified";
      }),
    );
  }

  if (query) {
    const terms = query.split(",").map((t) => t.trim()).filter((t) => t.length > 0);
    if (terms.length > 0) {
      const matched = new Set<string>();
      for (const id of candidates) {
        const node = graph.nodes.get(id);
        if (!node) continue;
        const pathLower = node.filePath.toLowerCase();
        const matches = terms.some(
          (term) =>
            pathLower.includes(term) ||
            node.exports.some((e) => e.name.toLowerCase().includes(term)),
        );
        if (matches) matched.add(id);
      }

      const withConnections = new Set(matched);
      for (const id of matched) {
        const adj = graph.adjacency.get(id);
        if (!adj) continue;
        for (const dep of [...adj.imports, ...adj.importedBy]) {
          if (candidates.has(dep)) withConnections.add(dep);
        }
      }
      candidates = withConnections;
    }
  }

  return candidates;
});

export const selectedNodesDataAtom = atom((get) => {
  const graph = get(importGraphAtom);
  const ids = get(selectedNodeIdsAtom);
  if (!graph) return [];
  return [...ids]
    .map((id) => graph.nodes.get(id))
    .filter(Boolean) as ImportGraphNode[];
});

export const loadImportGraphAtom = atom(null, async (get, set, _arg?: void) => {
  const settings = get(settingsAtom);
  const directory = settings.directory;
  if (!directory) return;

  set(visualizeLoadingAtom, true);
  set(visualizeErrorAtom, null);

  try {
    const graph = await buildImportGraph(directory, (current, total) => {
      set(visualizeProgressAtom, { current, total });
    });
    set(importGraphAtom, graph);
    set(visualizeProgressAtom, null);
  } catch (err: any) {
    set(visualizeErrorAtom, err?.message || "Failed to build import graph");
  } finally {
    set(visualizeLoadingAtom, false);
  }
});

export const selectNodeAtom = atom(
  null,
  (get, set, payload: { nodeId: string; additive: boolean }) => {
    const current = get(selectedNodeIdsAtom);
    if (payload.additive) {
      const next = new Set(current);
      if (next.has(payload.nodeId)) {
        next.delete(payload.nodeId);
      } else {
        next.add(payload.nodeId);
      }
      set(selectedNodeIdsAtom, next);
    } else {
      set(selectedNodeIdsAtom, new Set([payload.nodeId]));
    }
    set(visualizeSidebarVisibleAtom, true);
  },
);

export const selectNodesAtom = atom(null, (_get, set, nodeIds: string[]) => {
  set(selectedNodeIdsAtom, new Set(nodeIds));
  if (nodeIds.length > 0) {
    set(visualizeSidebarVisibleAtom, true);
  }
});

export const clearSelectionAtom = atom(null, (_get, set) => {
  set(selectedNodeIdsAtom, new Set());
  set(visualizeSidebarVisibleAtom, false);
});

export const setExclusiveViewAtom = atom(null, (_get, set, nodeId: string) => {
  set(exclusiveRootAtom, nodeId);
});

export const clearExclusiveViewAtom = atom(null, (_get, set) => {
  set(exclusiveRootAtom, null);
});
