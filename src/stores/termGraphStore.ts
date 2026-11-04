import { atom } from "jotai";
import { atomFamily } from "jotai/utils";
import dagre from "dagre";

export const GRID = 20;

export type NodeStatus = "explore" | "ignore";
export const NODE_STATUSES: NodeStatus[] = ["explore", "ignore"];

export type GraphNode = {
  id: string;
  status?: NodeStatus;
  color?: string;
  title: string;
  kind?: string;
  description?: string;
  file?: string;
  line?: number;
  x: number;
  y: number;
};

export type GraphEdge = { id: string; from: string; to: string; label?: string; centerX?: number; centerY?: number };

export type Landmark = { x: number; y: number };

export type TermPage = "graph" | "transcript" | "orbit" | "board";

// share is the panel's fraction of the terminal + panel width (1/3 when unset); width is the old px size, kept only because saved sessions carry it.
export type TermGraph = {
  open: boolean;
  width: number;
  share?: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  landmark?: Landmark;
  name?: string;
  page?: TermPage;
  autoOpenedFor?: number;
};

export const DEFAULT_SHARE = 1 / 3;

export type NodeInput = Omit<Partial<GraphNode>, "status"> & { title?: string; status?: string };
export type EdgeInput = { from: string; to: string; label?: string };

const EMPTY: TermGraph = { open: false, width: 420, nodes: [], edges: [] };

export const snap = (n: number) => Math.round(n / GRID) * GRID;

export const nodeWidth = (n: Pick<GraphNode, "title">) => Math.max(6, Math.ceil((n.title.length * 7.5 + 60) / GRID)) * GRID;
export const NODE_HEIGHT = 2 * GRID;

// Keyed by pty session id; editorStore re-keys it when a restored terminal gets a new id.
export const termGraphsAtom = atom<Record<string, TermGraph>>({});

export const termGraphAtom = atomFamily((termId: string) => atom((get) => get(termGraphsAtom)[termId] ?? EMPTY));

const edgeId = (e: EdgeInput) => `${e.from}->${e.to}`;

// Only nodes without a position are placed, so a node the user dragged stays put.
export function place(nodes: GraphNode[], edges: GraphEdge[], unplaced: Set<string>): GraphNode[] {
  if (unplaced.size === 0) return nodes;
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: GRID * 2, ranksep: GRID * 4 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) g.setNode(n.id, { width: nodeWidth(n), height: NODE_HEIGHT });
  for (const e of edges) g.setEdge(e.from, e.to);
  dagre.layout(g);
  return nodes.map((n) => {
    if (!unplaced.has(n.id)) return n;
    const p = g.node(n.id);
    return { ...n, x: snap(p.x - nodeWidth(n) / 2), y: snap(p.y - NODE_HEIGHT / 2) };
  });
}

// New nodes keep their own left-to-right shape, centered on the landmark instead of beside the rest.
export function placeAround(nodes: GraphNode[], edges: GraphEdge[], unplaced: Set<string>, at: Landmark): GraphNode[] {
  const fresh = nodes.filter((n) => unplaced.has(n.id));
  const laid = place(
    fresh,
    edges.filter((e) => unplaced.has(e.from) && unplaced.has(e.to)),
    unplaced,
  );
  const minX = Math.min(...laid.map((n) => n.x));
  const minY = Math.min(...laid.map((n) => n.y));
  const maxX = Math.max(...laid.map((n) => n.x + nodeWidth(n)));
  const maxY = Math.max(...laid.map((n) => n.y + NODE_HEIGHT));
  const dx = snap(at.x - (minX + maxX) / 2);
  const dy = snap(at.y - (minY + maxY) / 2);
  const byId = new Map(laid.map((n) => [n.id, { ...n, x: n.x + dx, y: n.y + dy }]));
  return nodes.map((n) => byId.get(n.id) ?? n);
}

export function merge(graph: TermGraph, input: { nodes?: NodeInput[]; edges?: EdgeInput[] }): TermGraph {
  const nodes = [...graph.nodes];
  const unplaced = new Set<string>();
  for (const raw of input.nodes ?? []) {
    const id = String(raw.id ?? raw.title ?? "").trim();
    if (!id) continue;
    const i = nodes.findIndex((n) => n.id === id);
    const prev = i === -1 ? null : nodes[i];
    const next: GraphNode = {
      ...prev,
      id,
      title: String(raw.title ?? prev?.title ?? id),
      x: typeof raw.x === "number" ? snap(raw.x) : (prev?.x ?? 0),
      y: typeof raw.y === "number" ? snap(raw.y) : (prev?.y ?? 0),
    };
    if (typeof raw.kind === "string") next.kind = raw.kind;
    if (typeof raw.description === "string") next.description = raw.description;
    if (typeof raw.file === "string") next.file = raw.file;
    if (typeof raw.line === "number") next.line = raw.line;
    if (raw.color === "") delete next.color;
    else if (typeof raw.color === "string") next.color = raw.color;
    if (raw.status === "") delete next.status;
    else if (NODE_STATUSES.includes(raw.status as NodeStatus)) next.status = raw.status as NodeStatus;
    if (!prev && typeof raw.x !== "number") unplaced.add(id);
    if (i === -1) nodes.push(next);
    else nodes[i] = next;
  }
  const ids = new Set(nodes.map((n) => n.id));
  const edges = [...graph.edges];
  for (const e of input.edges ?? []) {
    if (!ids.has(e.from) || !ids.has(e.to)) continue;
    const id = edgeId(e);
    const i = edges.findIndex((x) => x.id === id);
    const next: GraphEdge = { id, from: e.from, to: e.to, ...(e.label ? { label: e.label } : {}) };
    if (i === -1) edges.push(next);
    else edges[i] = { ...next, centerX: edges[i].centerX, centerY: edges[i].centerY };
  }
  const landmark = graph.landmark;
  if (landmark && unplaced.size > 0)
    return { ...graph, open: true, nodes: placeAround(nodes, edges, unplaced, landmark), edges, landmark: undefined };
  return { ...graph, open: true, nodes: place(nodes, edges, unplaced), edges };
}

export function remove(graph: TermGraph, nodeIds: string[] = [], edgeIds: string[] = []): TermGraph {
  const gone = new Set(nodeIds);
  const cut = new Set(edgeIds);
  return {
    ...graph,
    nodes: graph.nodes.filter((n) => !gone.has(n.id)),
    edges: graph.edges.filter((e) => !cut.has(e.id) && !gone.has(e.from) && !gone.has(e.to)),
  };
}

const update = atom(null, (get, set, payload: { termId: string; fn: (g: TermGraph) => TermGraph }) => {
  const all = get(termGraphsAtom);
  set(termGraphsAtom, { ...all, [payload.termId]: payload.fn(all[payload.termId] ?? EMPTY) });
});

export const upsertGraphAtom = atom(
  null,
  (_get, set, payload: { termId: string; nodes?: NodeInput[]; edges?: EdgeInput[] }) =>
    set(update, { termId: payload.termId, fn: (g) => merge(g, payload) }),
);

export const removeFromGraphAtom = atom(
  null,
  (_get, set, payload: { termId: string; nodeIds?: string[]; edgeIds?: string[] }) =>
    set(update, { termId: payload.termId, fn: (g) => remove(g, payload.nodeIds, payload.edgeIds) }),
);

export const setNodeDescriptionAtom = atom(
  null,
  (_get, set, payload: { termId: string; nodeId: string; description: string }) =>
    set(update, {
      termId: payload.termId,
      fn: (g) => ({
        ...g,
        nodes: g.nodes.map((n) => (n.id === payload.nodeId ? { ...n, description: payload.description || undefined } : n)),
      }),
    }),
);

export const setLandmarkAtom = atom(null, (_get, set, payload: { termId: string; landmark: Landmark | null }) =>
  set(update, {
    termId: payload.termId,
    fn: (g) => ({ ...g, landmark: payload.landmark ? { x: snap(payload.landmark.x), y: snap(payload.landmark.y) } : undefined }),
  }),
);

export const moveNodeAtom = atom(
  null,
  (_get, set, payload: { termId: string; moves: { nodeId: string; x: number; y: number }[] }) =>
    set(update, {
      termId: payload.termId,
      fn: (g) => ({
        ...g,
        nodes: g.nodes.map((n) => {
          const m = payload.moves.find((m) => m.nodeId === n.id);
          return m ? { ...n, x: snap(m.x), y: snap(m.y) } : n;
        }),
      }),
    }),
);

export const setEdgeBendAtom = atom(
  null,
  (_get, set, payload: { termId: string; edgeId: string; bend: { x: number; y: number } | null }) =>
    set(update, {
      termId: payload.termId,
      fn: (g) => ({
        ...g,
        edges: g.edges.map((e) =>
          e.id !== payload.edgeId
            ? e
            : { ...e, centerX: payload.bend ? snap(payload.bend.x) : undefined, centerY: payload.bend ? snap(payload.bend.y) : undefined },
        ),
      }),
    }),
);

export const setGraphShareAtom = atom(null, (_get, set, payload: { termId: string; share: number }) =>
  set(update, { termId: payload.termId, fn: (g) => ({ ...g, share: Math.min(0.85, Math.max(0.15, payload.share)) }) }),
);

export const setGraphPageAtom = atom(null, (_get, set, payload: { termId: string; page: TermPage }) =>
  set(update, { termId: payload.termId, fn: (g) => ({ ...g, open: true, page: payload.page }) }),
);

export const toggleGraphAtom = atom(null, (_get, set, termId: string) =>
  set(update, { termId, fn: (g) => ({ ...g, open: !g.open }) }),
);

export const openGraphAtom = atom(null, (_get, set, payload: { termId: string; claudePid: number }) =>
  set(update, {
    termId: payload.termId,
    fn: (g) => (g.autoOpenedFor === payload.claudePid ? g : { ...g, open: true, autoOpenedFor: payload.claudePid }),
  }),
);

export const replaceGraphAtom = atom(
  null,
  (_get, set, payload: { termId: string; nodes: GraphNode[]; edges: GraphEdge[]; name?: string }) =>
    set(update, {
      termId: payload.termId,
      fn: (g) => ({ ...g, open: true, nodes: payload.nodes, edges: payload.edges, name: payload.name, landmark: undefined }),
    }),
);

export const setGraphNameAtom = atom(null, (_get, set, payload: { termId: string; name: string }) =>
  set(update, { termId: payload.termId, fn: (g) => ({ ...g, name: payload.name }) }),
);

export type SavedGraph = { nodes: GraphNode[]; edges: GraphEdge[]; savedAt: number };

const SAVED_FILE = "graphs.json";

export async function readSavedGraphs(): Promise<Record<string, SavedGraph>> {
  return ((await window.store.read(SAVED_FILE)) as Record<string, SavedGraph> | null) ?? {};
}

export async function saveGraph(name: string, graph: TermGraph): Promise<void> {
  const saved = await readSavedGraphs();
  saved[name] = { nodes: graph.nodes, edges: graph.edges, savedAt: Date.now() };
  await window.store.write(SAVED_FILE, saved);
}

export function uniqueGraphName(base: string, taken: Record<string, unknown>): string {
  if (!(base in taken)) return base;
  let i = 2;
  while (`${base} ${i}` in taken) i++;
  return `${base} ${i}`;
}
