export type VizNode = {
  id: string;
  type: string;
  label: string;
  description?: string;
  color?: string;
  details?: Record<string, string | number | boolean>;
};

export type VizEdge = {
  source: string;
  target: string;
  label?: string;
};

export type VizGraph = {
  nodes: Map<string, VizNode>;
  edges: VizEdge[];
  adjacency: Map<string, { outgoing: string[]; incoming: string[] }>;
};

function basename(id: string): string {
  const i = id.lastIndexOf("/");
  return i === -1 ? id : id.slice(i + 1);
}

function coerceDetails(
  raw: unknown,
): Record<string, string | number | boolean> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === null || v === undefined) continue;
    out[k] =
      typeof v === "string" || typeof v === "number" || typeof v === "boolean"
        ? v
        : JSON.stringify(v);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function jsonToVizGraph(raw: unknown): VizGraph {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(
      'Invalid visualize file: expected a JSON object with a "nodes" array',
    );
  }

  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.nodes)) {
    throw new Error('Invalid visualize file: "nodes" must be an array');
  }
  if (obj.nodes.length === 0) {
    throw new Error('Invalid visualize file: "nodes" is empty');
  }

  const nodes = new Map<string, VizNode>();
  for (let i = 0; i < obj.nodes.length; i++) {
    const n = obj.nodes[i];
    if (!n || typeof n !== "object" || Array.isArray(n)) {
      throw new Error(`Invalid visualize file: node at index ${i} is not an object`);
    }
    const rn = n as Record<string, unknown>;
    const id = typeof rn.id === "string" ? rn.id.trim() : "";
    if (!id) {
      throw new Error(
        `Invalid visualize file: node at index ${i} is missing a string "id"`,
      );
    }
    if (nodes.has(id)) {
      throw new Error(`Invalid visualize file: duplicate node id "${id}"`);
    }

    const type =
      typeof rn.type === "string" && rn.type.trim() ? rn.type.trim() : "node";
    const label =
      typeof rn.label === "string" && rn.label.trim() ? rn.label : basename(id);
    const description =
      typeof rn.description === "string" ? rn.description : undefined;
    const color = typeof rn.color === "string" ? rn.color : undefined;
    const details = coerceDetails(rn.details);

    nodes.set(id, { id, type, label, description, color, details });
  }

  const adjacency = new Map<string, { outgoing: string[]; incoming: string[] }>();
  for (const id of nodes.keys()) {
    adjacency.set(id, { outgoing: [], incoming: [] });
  }

  const edges: VizEdge[] = [];
  const rawEdges = Array.isArray(obj.edges) ? obj.edges : [];
  for (const e of rawEdges) {
    if (!e || typeof e !== "object" || Array.isArray(e)) continue;
    const re = e as Record<string, unknown>;
    const source = typeof re.source === "string" ? re.source : "";
    const target = typeof re.target === "string" ? re.target : "";
    // Drop edges that reference unknown node ids.
    if (!nodes.has(source) || !nodes.has(target)) continue;
    const label = typeof re.label === "string" ? re.label : undefined;
    edges.push({ source, target, label });

    const sAdj = adjacency.get(source);
    const tAdj = adjacency.get(target);
    if (sAdj && !sAdj.outgoing.includes(target)) sAdj.outgoing.push(target);
    if (tAdj && !tAdj.incoming.includes(source)) tAdj.incoming.push(source);
  }

  return { nodes, edges, adjacency };
}

export function getConnectedNodes(
  graph: VizGraph,
  rootId: string,
  depth: number | "all",
): Set<string> {
  const visited = new Set<string>();
  const queue: { id: string; d: number }[] = [{ id: rootId, d: 0 }];

  while (queue.length > 0) {
    const { id, d } = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);

    if (depth !== "all" && d >= depth) continue;

    const adj = graph.adjacency.get(id);
    if (!adj) continue;

    for (const neighbor of [...adj.outgoing, ...adj.incoming]) {
      if (!visited.has(neighbor)) {
        queue.push({ id: neighbor, d: d + 1 });
      }
    }
  }

  return visited;
}

const TYPE_PALETTE = [
  "#61afef", "#98c379", "#e5c07b", "#c678dd", "#e06c75",
  "#56b6c2", "#d19a66", "#ec7fa9", "#7fb069", "#9c9cff",
];

export function buildTypeColorMap(graph: VizGraph): Map<string, string> {
  const map = new Map<string, string>();
  let i = 0;
  for (const node of graph.nodes.values()) {
    if (!map.has(node.type)) {
      map.set(node.type, TYPE_PALETTE[i % TYPE_PALETTE.length]);
      i++;
    }
  }
  return map;
}

export function resolveNodeColor(
  node: VizNode,
  typeColors: Map<string, string>,
): string {
  return node.color || typeColors.get(node.type) || TYPE_PALETTE[0];
}

// Returns an rgba() string for a #rrggbb color, or null for non-hex inputs so
// callers can fall back to a theme variable.
export function hexAlpha(color: string, alpha: number): string | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(color.trim());
  if (!m) return null;
  const int = parseInt(m[1], 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
