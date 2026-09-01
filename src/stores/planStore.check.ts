// npx esbuild src/stores/planStore.check.ts --bundle --platform=node --format=esm --banner:js='globalThis.window={store:{write:async()=>{}}};globalThis.document={documentElement:{toggleAttribute(){}}};' --outfile=/tmp/p.mjs && node /tmp/p.mjs
import assert from "node:assert/strict";
import {
  MIN_HEIGHT,
  MAX_HEIGHT,
  DECISION_DIVISOR,
  hardnessOf,
  cubeHeight,
  normalizePieces,
  patchPieces,
  pruneSelected,
  type PlanPiece,
} from "./planStore";

const piece = (over: Partial<PlanPiece> = {}): PlanPiece => ({
  id: "p",
  label: "Piece",
  settled: [],
  open: [],
  ...over,
});

// hardness is the settled fraction, and an unexamined piece is fully soft rather
// than a division by zero.
assert.equal(hardnessOf(piece()), 0);
assert.equal(hardnessOf(piece({ settled: ["a", "b", "c"], open: ["d", "e"] })), 0.6);
assert.equal(hardnessOf(piece({ settled: ["a"] })), 1);
assert.equal(hardnessOf(piece({ open: ["a"] })), 0);

// height floors at MIN_HEIGHT so a zero-decision piece is still a visible slab,
// and clamps at MAX_HEIGHT so one huge piece cannot run off the top.
assert.equal(cubeHeight(piece()), MIN_HEIGHT);
assert.equal(cubeHeight(piece({ open: Array(DECISION_DIVISOR).fill("q") })), MAX_HEIGHT);
assert.equal(cubeHeight(piece({ open: Array(DECISION_DIVISOR * 5).fill("q") })), MAX_HEIGHT);
const half = cubeHeight(piece({ open: Array(DECISION_DIVISOR / 2).fill("q") }));
assert.ok(half > MIN_HEIGHT && half < MAX_HEIGHT);

// The divisor is fixed, so adding a huge piece leaves every other height alone.
const before = cubeHeight(piece({ settled: ["a"], open: ["b"] }));
cubeHeight(piece({ open: Array(40).fill("q") }));
assert.equal(cubeHeight(piece({ settled: ["a"], open: ["b"] })), before);

// normalize: no label means no piece; ids are derived from the label and deduped.
assert.equal(normalizePieces([{ label: "" }, { label: "  " }, {}]).length, 0);
assert.equal(normalizePieces("nonsense").length, 0);
const derived = normalizePieces([{ label: "Session Auth" }, { label: "Session Auth" }]);
assert.deepEqual(derived.map((p) => p.id), ["session-auth", "session-auth-2"]);
const cleaned = normalizePieces([
  { id: "a", label: "A", settled: ["x", "", 7, "  y  "], open: null, summary: "  s  " },
]);
assert.deepEqual(cleaned[0].settled, ["x", "y"]);
assert.deepEqual(cleaned[0].open, []);
assert.equal(cleaned[0].summary, "s");

// patch: named pieces get their whole lists replaced, unnamed ones are untouched.
const start = normalizePieces([
  { id: "a", label: "A", open: ["q1", "q2"] },
  { id: "b", label: "B", settled: ["done"] },
]);
const patched = patchPieces(start, [{ id: "a", settled: ["q1"], open: ["q2"] }]);
assert.equal(patched.patched, 1);
assert.deepEqual(patched.pieces[0].settled, ["q1"]);
assert.deepEqual(patched.pieces[0].open, ["q2"]);
assert.deepEqual(patched.pieces[1], start[1]);
assert.equal(patchPieces(start, [{ id: "nope", settled: [] }]).patched, 0);
// A patch that omits a list leaves that list alone rather than emptying it.
assert.deepEqual(patchPieces(start, [{ id: "b", label: "B2" }]).pieces[1].settled, ["done"]);

// selection survives a redraw by id, and drops when the id is gone.
assert.deepEqual(pruneSelected(["a", "b", "gone"], start), ["a", "b"]);
assert.deepEqual(pruneSelected([], start), []);

console.log("planStore.check ok");
