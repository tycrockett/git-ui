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

// Half the gap between the two columns of a staggered run. Doubled it spans one
// card width plus a gutter -- the least that lets rows sit side by side.
const STAGGER_X = 122;
// Breathing room between one row's lowest card and the next row's top.
const ROW_GAP = 28;

type Center = { x: number; y: number };
type Size = { w: number; h: number };

/**
 * Re-spaces the graph on real card heights and snakes straight runs left and right.
 * Rows never overlap vertically: a card that sits level with the one before it reads
 * as a sibling rather than a successor, and its edge has to travel upwards to reach
 * it. Ranks holding more than one node keep dagre's x -- a fork is already spread
 * horizontally and staggering it would only confuse the order.
 */
function reflow(
  place: Map<string, Center>,
  ranks: Map<number, string[]>,
  size: Map<string, Size>,
  fallback: number,
) {
  const order = [...ranks.keys()].sort((a, b) => a - b);
  const solo = order.map((y) => ranks.get(y)!.length === 1);

  // Two lone steps in a row just look crooked; it only reads as a snake from three.
  const staggered = new Array<boolean>(order.length).fill(false);
  for (let i = 0; i < order.length; ) {
    if (!solo[i]) { i++; continue; }
    let j = i;
    while (j < order.length && solo[j]) j++;
    if (j - i >= 3) for (let k = i; k < j; k++) staggered[k] = true;
    i = j;
  }

  let top = 20;
  let side = 0;

  for (let i = 0; i < order.length; i++) {
    const ids = ranks.get(order[i])!;
    let tallest = 0;
    for (const id of ids) {
      const h = size.get(id)?.h ?? fallback;
      if (h > tallest) tallest = h;
      // Top-aligned within the rank, so a short card never floats mid-air beside a
      // tall one.
      place.get(id)!.y = top + h / 2;
    }
    if (staggered[i]) {
      place.get(ids[0])!.x += side % 2 === 0 ? -STAGGER_X : STAGGER_X;
      side++;
    } else {
      // A snake always restarts on the same side after a fork.
      side = 0;
    }
    top += tallest + ROW_GAP;
  }
}

export function computeHierarchicalLayout(
  nodes: Node[],
  edges: Edge[],
  // `stagger` is flow mode: measured card heights plus the snake. Without it the
  // layout is dagre's, on one estimated size for every node.
  opts?: { width: number; height: number; stagger?: boolean },
): Node[] {
  const width = opts?.width ?? NODE_WIDTH;
  const height = opts?.height ?? NODE_HEIGHT;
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

  // What the card actually measures once rendered, when the caller asked for it.
  // Estimating from content undercounts wrapped descriptions by 50px and more.
  const size = new Map<string, Size>();
  for (const node of nodes) {
    const w = (opts?.stagger && node.measured?.width) || width;
    const h = (opts?.stagger && node.measured?.height) || height;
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

  // Centres, still in dagre's coordinates, grouped by rank. dagre gives every node
  // in a rank the same y, so the raw value is the rank key.
  const place = new Map<string, Center>();
  const ranks = new Map<number, string[]>();
  for (const node of nodes) {
    const pos = g.node(node.id);
    if (!pos || !connectedNodes.has(node.id)) { orphans.push(node); continue; }
    place.set(node.id, { x: pos.x, y: pos.y });
    const bucket = ranks.get(pos.y);
    if (bucket) bucket.push(node.id);
    else ranks.set(pos.y, [node.id]);
  }

  if (opts?.stagger) reflow(place, ranks, size, height);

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
