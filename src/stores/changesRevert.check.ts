// Self-check for the paths a "Remove From Branch" revert has to touch. The rename is
// the case that bites: porcelain reports "R  old -> new" and only the new path lands on
// the row, so reverting that path alone deletes the file instead of restoring it.
// No test framework.
//
// The window stub is needed because changesStore pulls in modules that read
// window.env at import time.
//
// Run: npx esbuild src/stores/changesRevert.check.ts --bundle --platform=node --format=cjs --banner:js='globalThis.window={env:{}};' --outfile=/tmp/changes-revert-check.cjs && node /tmp/changes-revert-check.cjs

import assert from "node:assert";
import { revertPaths, type ChangedFile } from "./changesStore";

const file = (x: string, y: string, oldPath?: string): ChangedFile => ({
  relativePath: "new.ts",
  oldPath,
  stagedStatus: x,
  unstagedStatus: y,
  isStaged: x !== " " && x !== "?",
  isUnstaged: y !== " ",
});

assert.deepEqual(revertPaths(file("A", " ")), ["new.ts"], "added on branch: only the new path");
assert.deepEqual(revertPaths(file("?", "?")), ["new.ts"], "untracked: only the new path");
assert.deepEqual(revertPaths(file(" ", "M")), ["new.ts"], "modified: only the path");
assert.deepEqual(revertPaths(file(" ", "D")), ["new.ts"], "deleted: only the path");
assert.deepEqual(
  revertPaths(file("R", " ", "old.ts")),
  ["new.ts", "old.ts"],
  "rename: the source is restored too"
);

console.log("changesRevert: all assertions passed");
