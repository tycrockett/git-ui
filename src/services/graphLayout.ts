import dagre from "dagre";
import type { Node, Edge } from "@xyflow/react";

export const NODE_WIDTH = 200;
export const NODE_HEIGHT = 60;

type Center = { x: number; y: number };
type Size = { w: number; h: number };

export function computeHierarchicalLayout(
  nodes: Node[],
  edges: Edge[],
  // `measure` takes the real card sizes, which is what a graph of mixed node kinds
  // wants. Without it, the layout is dagre's on one estimated size for every node.
  opts?: { width: number; height: number; measure?: boolean },
): Node[] {
  const width = opts?.width ?? NODE_WIDTH;
  const height = opts?.height ?? NODE_HEIGHT;
  const g = new dagre.graphlib.Graph({ compound: true });
  g.setGraph({
    rankdir: "TB",
    nodesep: 60,
    ranksep: 90,
    marginx: 20,
    marginy: 20,
    // network-simplex over tight-tree: slower, materially fewer edge crossings.
    ranker: "network-simplex",
  });
  g.setDefaultEdgeLabel(() => ({}));

  const connectedNodes = new Set<string>();
  for (const edge of edges) {
    connectedNodes.add(edge.source);
    connectedNodes.add(edge.target);
  }

  // What the card actually measures once rendered, when the caller asked for it.
  // Estimating from content undercounts wrapped descriptions by 50px and more.
  const size = new Map<string, Size>();
  const sized = opts?.measure;
  for (const node of nodes) {
    const w = (sized && (node.measured?.width ?? node.width)) || width;
    const h = (sized && (node.measured?.height ?? node.height)) || height;
    size.set(node.id, { w, h });
    g.setNode(node.id, { width: w + 10, height: h });
  }
  for (const edge of edges) {
    g.setEdge(edge.source, edge.target);
  }

  dagre.layout(g);

  // Compact orphan nodes (no edges) into a grid below the main graph
  const positioned: Node[] = [];
  const orphans: Node[] = [];
  let maxY = 0;

  // Centres, still in dagre's coordinates.
  const place = new Map<string, Center>();
  for (const node of nodes) {
    const pos = g.node(node.id);
    if (!pos || !connectedNodes.has(node.id)) { orphans.push(node); continue; }
    place.set(node.id, { x: pos.x, y: pos.y });
  }

  for (const node of nodes) {
    const c = place.get(node.id);
    if (!c) continue;
    const { w, h } = size.get(node.id)!;
    const y = c.y - h / 2;
    if (y + h > maxY) maxY = y + h;
    positioned.push({ ...node, position: { x: c.x - w / 2, y } });
  }

  if (orphans.length > 0) {
    const cols = Math.max(4, Math.ceil(Math.sqrt(orphans.length)));
    const startY = maxY + 80;
    for (let i = 0; i < orphans.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const own = size.get(orphans[i].id) ?? { w: width, h: height };
      positioned.push({
        ...orphans[i],
        position: {
          x: col * (width + 15),
          y: startY + row * (own.h + 20),
        },
      });
    }
  }

  return positioned;
}
