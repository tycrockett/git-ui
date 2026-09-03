// npx esbuild src/services/graphLayout.check.ts --bundle --platform=node --outfile=/tmp/l.cjs && node /tmp/l.cjs
import assert from "node:assert/strict";
import type { Node, Edge } from "@xyflow/react";
import { computeHierarchicalLayout } from "./graphLayout";

const W = 220;
const FALLBACK = 112;

const node = (id: string, h?: number) =>
  ({
    id,
    position: { x: 0, y: 0 },
    data: {},
    measured: h === undefined ? undefined : { width: W, height: h },
  }) as Node;
const edge = (source: string, target: string) =>
  ({ id: `${source}-${target}`, source, target }) as Edge;

const lay = (ns: Node[], links: [string, string][], measure: boolean) => {
  const out = computeHierarchicalLayout(ns, links.map(([a, b]) => edge(a, b)), {
    width: W,
    height: FALLBACK,
    measure,
  });
  return new Map(out.map((n) => [n.id, n.position]));
};

const heightOf = (n: Node) => (n.measured?.height as number | undefined) ?? FALLBACK;
const box = (n: Node, p: { x: number; y: number }) => ({
  l: p.x, r: p.x + W, t: p.y, b: p.y + heightOf(n),
});

const chainLinks = (ids: string[]) =>
  ids.slice(0, -1).map((id, i) => [id, ids[i + 1]] as [string, string]);

// Without `measure` every node is the one estimated size, so a chain is an evenly
// spaced single column whatever the cards really measure.
{
  const ids = ["a", "b", "c", "d"];
  const ns = ids.map((id) => node(id, 300));
  const p = lay(ns, chainLinks(ids), false);
  assert.equal(new Set(ids.map((id) => p.get(id)!.x)).size, 1);
  assert.equal(p.get("b")!.y - p.get("a")!.y, FALLBACK + 90);
}

// With `measure`, real card heights are respected: nothing overlaps and every edge
// still travels downwards. This is the mode nest.ts uses.
{
  const heights = [135, 135, 124, 124, 110, 124, 110, 110, 163];
  const ns = heights.map((h, i) => node(`s${i + 1}`, h));
  const ids = ns.map((n) => n.id);
  const links = chainLinks(ids);
  const p = lay(ns, links, true);

  for (let i = 0; i < ns.length; i++) {
    for (let j = i + 1; j < ns.length; j++) {
      const a = box(ns[i], p.get(ids[i])!);
      const b = box(ns[j], p.get(ids[j])!);
      const hits = a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
      assert.ok(!hits, `${ids[i]} overlaps ${ids[j]}`);
    }
  }
  for (const [from, to] of links) {
    const src = box(ns[ids.indexOf(from)], p.get(from)!);
    const dst = box(ns[ids.indexOf(to)], p.get(to)!);
    assert.ok(dst.t >= src.b, `${from} -> ${to} points upwards`);
  }
}

// A fork keeps dagre's side-by-side placement: both branches share a rank. dagre
// centres a rank rather than top-aligning it, so cards of different heights match
// on their centre line, not their top edge.
{
  const ns = [node("a", 100), node("b", 160), node("c", 90), node("d", 100)];
  const links: [string, string][] = [["a", "b"], ["a", "c"], ["b", "d"], ["c", "d"]];
  const p = lay(ns, links, true);
  assert.equal(p.get("b")!.y + 160 / 2, p.get("c")!.y + 90 / 2);
  assert.notEqual(p.get("b")!.x, p.get("c")!.x);
}

// Edgeless nodes are packed below the graph rather than left at the origin.
{
  const ns = [node("a", 100), node("b", 100), node("lonely", 100)];
  const p = lay(ns, [["a", "b"]], true);
  assert.ok(p.get("lonely")!.y > p.get("b")!.y, "orphan should sit below the graph");
}

console.log("graphLayout.check ok");
