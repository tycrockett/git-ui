import { atom } from "jotai";
import {
  jsonToVizGraph,
  getConnectedNodes,
  type VizGraph,
  type VizNode,
} from "../services/vizGraph";

export const vizGraphAtom = atom<VizGraph | null>(null);
export const visualizeErrorAtom = atom<string | null>(null);

export const selectedNodeIdsAtom = atom<Set<string>>(new Set<string>());
export const hoveredNodeIdAtom = atom<string | null>(null);

export const visualizeSearchQueryAtom = atom("");

export type LayoutMode = "hierarchical" | "force-directed";
export const layoutModeAtom = atom<LayoutMode>("force-directed");

export type DepthFilter = 1 | 2 | 3 | "all";
export const exclusiveRootAtom = atom<string | null>(null);
export const depthFilterAtom = atom<DepthFilter>("all");

export const visualizeSidebarVisibleAtom = atom(true);
export const visualizeSidebarWidthAtom = atom(300);

// ---- File picker state ------------------------------------------

export type VisualizeFileEntry = {
  name: string;
  path: string;
  birthtimeMs: number;
  mtimeMs: number;
};

export const visualizeDirectoryAtom = atom<string>("");
export const visualizeFileListAtom = atom<VisualizeFileEntry[]>([]);
export const visualizeUseRecentAtom = atom(false);
export const visualizeSelectedFileAtom = atom<string | null>(null);

function recencyKey(e: VisualizeFileEntry): number {
  return e.birthtimeMs || e.mtimeMs || 0;
}

function joinPath(dir: string, name: string): string {
  return dir.endsWith("/") ? dir + name : `${dir}/${name}`;
}

export const filteredNodeIdsAtom = atom((get) => {
  const graph = get(vizGraphAtom);
  if (!graph) return new Set<string>();

  const query = get(visualizeSearchQueryAtom).toLowerCase();
  const exclusiveRoot = get(exclusiveRootAtom);
  const depth = get(depthFilterAtom);

  let candidates = new Set(graph.nodes.keys());

  if (exclusiveRoot && graph.adjacency.has(exclusiveRoot)) {
    candidates = getConnectedNodes(graph, exclusiveRoot, depth);
  }

  if (query) {
    const terms = query.split(",").map((t) => t.trim()).filter((t) => t.length > 0);
    if (terms.length > 0) {
      const matched = new Set<string>();
      for (const id of candidates) {
        const node = graph.nodes.get(id);
        if (!node) continue;
        const haystack = `${node.label} ${node.type} ${node.description ?? ""}`.toLowerCase();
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
  const graph = get(vizGraphAtom);
  const ids = get(selectedNodeIdsAtom);
  if (!graph) return [];
  return [...ids]
    .map((id) => graph.nodes.get(id))
    .filter(Boolean) as VizNode[];
});

export const loadVisualizeFileAtom = atom(
  null,
  async (_get, set, filePath: string) => {
    set(visualizeSelectedFileAtom, filePath);
    set(visualizeErrorAtom, null);
    try {
      const content = await window.file.read(filePath);
      const parsed = JSON.parse(content);
      const graph = jsonToVizGraph(parsed);
      set(vizGraphAtom, graph);
      set(selectedNodeIdsAtom, new Set());
      set(exclusiveRootAtom, null);
    } catch (err: any) {
      // Keep the previously rendered graph; just surface the problem.
      const msg =
        err instanceof SyntaxError
          ? `Invalid JSON: ${err.message}`
          : err?.message || "Failed to load file";
      set(visualizeErrorAtom, msg);
    }
  },
);

export const loadVisualizeDirectoryAtom = atom(
  null,
  async (get, set, dir: string) => {
    set(visualizeDirectoryAtom, dir);
    set(visualizeErrorAtom, null);

    if (typeof window.file.readdirStats !== "function") {
      set(visualizeFileListAtom, []);
      set(
        visualizeErrorAtom,
        "Restart the app to enable the file picker (the preload bridge was updated).",
      );
      return;
    }

    let entries: Awaited<ReturnType<typeof window.file.readdirStats>>;
    try {
      entries = await window.file.readdirStats(dir);
    } catch (err: any) {
      set(visualizeFileListAtom, []);
      set(visualizeErrorAtom, err?.message || `Cannot read directory: ${dir}`);
      return;
    }

    const jsonFiles: VisualizeFileEntry[] = entries
      .filter((e) => !e.isDirectory && e.name.toLowerCase().endsWith(".json"))
      .map((e) => ({
        name: e.name,
        path: joinPath(dir, e.name),
        birthtimeMs: e.birthtimeMs || 0,
        mtimeMs: e.mtimeMs || 0,
      }))
      .sort((a, b) => recencyKey(b) - recencyKey(a));

    set(visualizeFileListAtom, jsonFiles);

    if (get(visualizeUseRecentAtom) && jsonFiles.length > 0) {
      await set(loadVisualizeFileAtom, jsonFiles[0].path);
    }
  },
);

export const setUseRecentAtom = atom(null, (get, set, value: boolean) => {
  set(visualizeUseRecentAtom, value);
  if (value) {
    const list = get(visualizeFileListAtom);
    if (list.length > 0) set(loadVisualizeFileAtom, list[0].path);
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
});

export const setExclusiveViewAtom = atom(null, (_get, set, nodeId: string) => {
  set(exclusiveRootAtom, nodeId);
});

export const clearExclusiveViewAtom = atom(null, (_get, set) => {
  set(exclusiveRootAtom, null);
});
