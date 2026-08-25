import dagre from "dagre";
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCenter,
  forceCollide,
  type SimulationNodeDatum,
  type SimulationLinkDatum,
} from "d3-force";
import type { Node, Edge } from "@xyflow/react";

export const NODE_WIDTH = 200;
export const NODE_HEIGHT = 60;

export function computeHierarchicalLayout(
  nodes: Node[],
  edges: Edge[],
  size?: { width: number; height: number },
): Node[] {
  const width = size?.width ?? NODE_WIDTH;
  const height = size?.height ?? NODE_HEIGHT;
  const g = new dagre.graphlib.Graph({ compound: true });
  g.setGraph({
    rankdir: "TB",
    nodesep: 30,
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

  for (const node of nodes) {
    g.setNode(node.id, { width: width + 10, height });
  }
  for (const edge of edges) {
    g.setEdge(edge.source, edge.target);
  }

  dagre.layout(g);

  // Compact orphan nodes (no edges) into a grid below the main graph
  const positioned: Node[] = [];
  const orphans: Node[] = [];
  let maxY = 0;

  for (const node of nodes) {
    const pos = g.node(node.id);
    if (!pos) { orphans.push(node); continue; }

    if (connectedNodes.has(node.id)) {
      const y = pos.y - height / 2;
      if (y + height > maxY) maxY = y + height;
      positioned.push({
        ...node,
        position: { x: pos.x - width / 2, y },
      });
    } else {
      orphans.push(node);
    }
  }

  if (orphans.length > 0) {
    const cols = Math.max(4, Math.ceil(Math.sqrt(orphans.length)));
    const startY = maxY + 80;
    for (let i = 0; i < orphans.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      positioned.push({
        ...orphans[i],
        position: {
          x: col * (width + 15),
          y: startY + row * (height + 20),
        },
      });
    }
  }

  return positioned;
}

type ForceNode = SimulationNodeDatum & { id: string };
type ForceLink = SimulationLinkDatum<ForceNode>;

export function computeForceLayout(nodes: Node[], edges: Edge[]): Node[] {
  const spread = Math.sqrt(nodes.length) * 80;
  const simNodes: ForceNode[] = nodes.map((n, i) => ({
    id: n.id,
    x: Math.cos(i * 2.399) * spread * Math.sqrt(i + 1) / Math.sqrt(nodes.length),
    y: Math.sin(i * 2.399) * spread * Math.sqrt(i + 1) / Math.sqrt(nodes.length),
  }));
  const simLinks: ForceLink[] = edges.map((e) => ({ source: e.source, target: e.target }));

  const simulation = forceSimulation(simNodes)
    .force("link", forceLink<ForceNode, ForceLink>(simLinks).id((d) => d.id).distance(180))
    .force("charge", forceManyBody().strength(-500))
    .force("center", forceCenter(0, 0))
    .force("collide", forceCollide(NODE_WIDTH / 2 + 20))
    .stop();

  for (let i = 0; i < 300; i++) simulation.tick();

  const posMap = new Map<string, { x: number; y: number }>();
  for (const sn of simNodes) {
    posMap.set(sn.id, { x: sn.x ?? 0, y: sn.y ?? 0 });
  }

  return nodes.map((node) => {
    const pos = posMap.get(node.id);
    return {
      ...node,
      position: pos ? { x: pos.x - NODE_WIDTH / 2, y: pos.y - NODE_HEIGHT / 2 } : node.position,
    };
  });
}
