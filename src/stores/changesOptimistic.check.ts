// Self-check for the optimistic stage/unstage shapes that let a ChangesTab row
// move on click instead of after `git add` + status + numstat + show. Encodes
// the porcelain XY transitions git actually performs.
// No test framework.
//
// The window stub is needed because changesStore pulls in modules that read
// window.env at import time.
//
// Run: npx esbuild src/stores/changesOptimistic.check.ts --bundle --platform=node --format=cjs --banner:js='globalThis.window={env:{}};' --outfile=/tmp/changes-check.cjs && node /tmp/changes-check.cjs

import assert from "node:assert";
import { stagedShape, unstagedShape, type ChangedFile } from "./changesStore";

const file = (x: string, y: string): ChangedFile => ({
  relativePath: "a.ts",
  stagedStatus: x,
  unstagedStatus: y,
  isStaged: x !== " " && x !== "?",
  isUnstaged: y !== " ",
});

const xy = (f: ChangedFile) => f.stagedStatus + f.unstagedStatus;

// stage — `git add`
assert.equal(xy(stagedShape(file("?", "?"))), "A ", "stage: untracked becomes added");
assert.equal(xy(stagedShape(file(" ", "M"))), "M ", "stage: modified moves to the index");
assert.equal(xy(stagedShape(file(" ", "D"))), "D ", "stage: deletion moves to the index");
assert.equal(xy(stagedShape(file("M", "M"))), "M ", "stage: partially staged keeps its index status");
assert.equal(xy(stagedShape(file("A", "M"))), "A ", "stage: added-then-edited stays added");

// unstage — `git reset HEAD`
assert.equal(xy(unstagedShape(file("A", " "))), "??", "unstage: added returns to untracked");
assert.equal(xy(unstagedShape(file("M", " "))), " M", "unstage: staged edit returns to the worktree");
assert.equal(xy(unstagedShape(file("D", " "))), " D", "unstage: staged deletion returns to the worktree");
assert.equal(xy(unstagedShape(file("M", "M"))), " M", "unstage: partially staged keeps the worktree edit");

// flags stay consistent with the columns
for (const f of [file("?", "?"), file(" ", "M"), file("M", "M"), file("A", "M")]) {
  const s = stagedShape(f);
  assert.ok(s.isStaged && !s.isUnstaged, "stage: flags follow the columns");
  assert.equal(s.relativePath, f.relativePath, "stage: identity is preserved");
}
for (const f of [file("A", " "), file("M", " "), file("M", "M")]) {
  const u = unstagedShape(f);
  assert.ok(!u.isStaged && u.isUnstaged, "unstage: flags follow the columns");
}

// round trip is a no-op for the common case
assert.equal(xy(unstagedShape(stagedShape(file(" ", "M")))), " M", "stage then unstage returns to start");
assert.equal(xy(unstagedShape(stagedShape(file("?", "?")))), "??", "untracked survives a stage/unstage round trip");

console.log("changesOptimistic: all assertions passed");
