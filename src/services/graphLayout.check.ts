// npx esbuild src/services/graphLayout.check.ts --bundle --platform=node --outfile=/tmp/l.cjs && node /tmp/l.cjs
import assert from "node:assert/strict";
import type { Node, Edge } from "@xyflow/react";
import { computeHierarchicalLayout, ROW_GAP } from "./graphLayout";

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

const lay = (ns: Node[], links: [string, string][], stagger: boolean) => {
  const out = computeHierarchicalLayout(ns, links.map(([a, b]) => edge(a, b)), {
    width: W,
    height: FALLBACK,
    stagger,
  });
  return new Map(out.map((n) => [n.id, n.position]));
};

const heightOf = (n: Node) => (n.measured?.height as number | undefined) ?? FALLBACK;
const box = (n: Node, p: { x: number; y: number }) => ({
  l: p.x, r: p.x + W, t: p.y, b: p.y + heightOf(n),
});

const chainLinks = (ids: string[]) =>
  ids.slice(0, -1).map((id, i) => [id, ids[i + 1]] as [string, string]);

// The real flow this broke on: nine steps, cards 110-163 tall against an estimate
// of 112. Nothing may overlap, and every edge must still travel downwards.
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

  const xs = ids.map((id) => p.get(id)!.x);
  const columns = [...new Set(xs)].sort((a, b) => a - b);
  assert.equal(columns.length, 2);
  assert.ok(columns[1] - columns[0] >= W, `columns ${columns}`);

  // Rows are spaced off the taller card, not a single guess for the whole flow.
  assert.equal(p.get("s2")!.y - p.get("s1")!.y, 135 + ROW_GAP);
  assert.equal(p.get("s6")!.y - p.get("s5")!.y, 110 + ROW_GAP);

  // Shorter than the same chain laid out the old way.
  const plain = lay(ids.map((id) => node(id)), links, false);
  const span = (m: Map<string, { y: number }>) =>
    Math.max(...ids.map((id) => m.get(id)!.y)) - Math.min(...ids.map((id) => m.get(id)!.y));
  assert.ok(span(p) < span(plain), `${span(p)} vs ${span(plain)}`);
}

// Two steps stay a plain column -- a run only reads as a snake from three.
{
  const ns = [node("a", 120), node("b", 120)];
  const p = lay(ns, chainLinks(["a", "b"]), true);
  assert.equal(p.get("a")!.x, p.get("b")!.x);
}

// A fork keeps dagre's side-by-side placement and top-aligns the rank; the chain
// below resumes staggering from the side the run before it started on.
{
  const ns = [
    node("a", 100), node("b", 160), node("c", 90), node("d", 100),
    node("e", 100), node("f", 100), node("g", 100),
  ];
  const links: [string, string][] = [
    ["a", "b"], ["a", "c"], ["b", "d"], ["c", "d"], ["d", "e"], ["e", "f"], ["f", "g"],
  ];
  const p = lay(ns, links, true);
  assert.equal(p.get("b")!.y, p.get("c")!.y);
  assert.notEqual(p.get("b")!.x, p.get("c")!.x);
  // The rank clears its tallest member before the next one starts.
  assert.equal(p.get("d")!.y - p.get("b")!.y, 160 + ROW_GAP);
  const tail = ["e", "f", "g"].map((id) => p.get(id)!.x);
  assert.equal(new Set(tail).size, 2);
  assert.equal(tail[0], tail[2]);
}

// Without the stagger flag nothing is measured or re-spaced.
{
  const ids = ["a", "b", "c", "d"];
  const ns = ids.map((id) => node(id, 300));
  const p = lay(ns, chainLinks(ids), false);
  assert.equal(new Set(ids.map((id) => p.get(id)!.x)).size, 1);
  assert.equal(p.get("b")!.y - p.get("a")!.y, FALLBACK + 90);
}

console.log("graphLayout checks passed");
