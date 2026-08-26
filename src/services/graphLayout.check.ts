// npx esbuild src/services/graphLayout.check.ts --bundle --platform=node --outfile=/tmp/l.cjs && node /tmp/l.cjs
import assert from "node:assert/strict";
import type { Node, Edge } from "@xyflow/react";
import { computeHierarchicalLayout } from "./graphLayout";

const SIZE = { width: 220, height: 112 };
const node = (id: string) => ({ id, position: { x: 0, y: 0 }, data: {} }) as Node;
const edge = (source: string, target: string) =>
  ({ id: `${source}-${target}`, source, target }) as Edge;

const lay = (ids: string[], links: [string, string][], stagger: boolean) => {
  const out = computeHierarchicalLayout(ids.map(node), links.map(([a, b]) => edge(a, b)), {
    ...SIZE,
    stagger,
  });
  return new Map(out.map((n) => [n.id, n.position]));
};

const chain = (n: number): [string[], [string, string][]] => {
  const ids = Array.from({ length: n }, (_, i) => `s${i + 1}`);
  return [ids, ids.slice(0, -1).map((id, i) => [id, ids[i + 1]] as [string, string])];
};

// A nine-step chain snakes: x alternates between exactly two columns, y stays
// strictly increasing, and the whole thing is shorter than the column it replaces.
{
  const [ids, links] = chain(9);
  const p = lay(ids, links, true);
  const xs = ids.map((id) => p.get(id)!.x);
  const ys = ids.map((id) => p.get(id)!.y);
  const columns = [...new Set(xs)].sort((a, b) => a - b);
  assert.equal(columns.length, 2);
  // Offset by more than a card width, so overlapping rows never collide.
  assert.ok(columns[1] - columns[0] >= SIZE.width, `columns ${columns}`);
  for (let i = 1; i < xs.length; i++) assert.notEqual(xs[i], xs[i - 1]);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] > ys[i - 1]);

  const plain = lay(ids, links, false);
  const height = (m: Map<string, { y: number }>) =>
    Math.max(...ids.map((id) => m.get(id)!.y)) - Math.min(...ids.map((id) => m.get(id)!.y));
  assert.ok(height(p) < height(plain) * 0.6, `${height(p)} vs ${height(plain)}`);
  assert.equal(new Set(ids.map((id) => plain.get(id)!.x)).size, 1);
}

// Two steps stay a plain column -- a run only reads as a snake from three.
{
  const [ids, links] = chain(2);
  const p = lay(ids, links, true);
  assert.equal(p.get("s1")!.x, p.get("s2")!.x);
}

// A fork keeps dagre's side-by-side placement, and the chain below it resumes
// staggering from the same side the run before it started on.
{
  const ids = ["a", "b", "c", "d", "e", "f", "g"];
  const links: [string, string][] = [
    ["a", "b"], ["a", "c"], ["b", "d"], ["c", "d"], ["d", "e"], ["e", "f"], ["f", "g"],
  ];
  const p = lay(ids, links, true);
  assert.equal(p.get("b")!.y, p.get("c")!.y);
  assert.notEqual(p.get("b")!.x, p.get("c")!.x);
  const tail = ["e", "f", "g"].map((id) => p.get(id)!.x);
  assert.equal(new Set(tail).size, 2);
  assert.equal(tail[0], tail[2]);
}

console.log("graphLayout checks passed");
