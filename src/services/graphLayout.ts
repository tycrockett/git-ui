import dagre from "dagre";
import type { Node, Edge } from "@xyflow/react";

export const NODE_WIDTH = 200;
export const NODE_HEIGHT = 60;

// How far past half a card each column of a staggered run steps from centre, so
// the two columns clear each other by twice this. Derived from the real card
// width rather than a fixed x, which drifted whenever the card was resized.
const STAGGER_GUTTER = 60;
// Breathing room between one row's lowest card and the next row's top. In
// stagger mode reflow throws away dagre's y, so this is the only vertical gap.
export const ROW_GAP = 56;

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
  width: number,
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
      const offset = width / 2 + STAGGER_GUTTER;
      place.get(ids[0])!.x += side % 2 === 0 ? -offset : offset;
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
  // `stagger` is flow mode: measured card heights plus the snake. `measure` takes the
  // real card sizes without the snake, which is what a graph of mixed node kinds
  // wants. Without either, the layout is dagre's on one estimated size for every node.
  opts?: { width: number; height: number; stagger?: boolean; measure?: boolean },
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
  const sized = opts?.stagger || opts?.measure;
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

  if (opts?.stagger) reflow(place, ranks, size, height, width);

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
    // Packed on the sizes the nodes actually are. A fixed column pitch lays a wide node
    // straight over the one beside it, which is how an expanded box ends up on top of
    // its sibling.
    let y = maxY + 80;
    for (let i = 0; i < orphans.length; i += cols) {
      const row = orphans.slice(i, i + cols);
      let x = 0;
      let tallest = 0;
      for (const node of row) {
        const own = size.get(node.id) ?? { w: width, h: height };
        positioned.push({ ...node, position: { x, y } });
        x += own.w + 24;
        if (own.h > tallest) tallest = own.h;
      }
      y += tallest + 24;
    }
  }

  return positioned;
}
