import assert from "node:assert/strict";
import { matchThumbnails, type ThumbSource } from "./browserThumbs.ts";

const src = (name: string, dataUrl: string): ThumbSource => ({ name, dataUrl });

const targets = [
  { key: "A", title: "Skyvern", windowId: 1 },
  { key: "D", title: "New Tab", windowId: 2 },
  { key: "F", title: "New Tab", windowId: 3 },
  { key: "G", title: "Gone", windowId: 4 },
  { key: "C", title: "New window", windowId: null },
];

const thumbs = matchThumbnails(targets, [
  src("Skyvern", "one"),
  src("New Tab", "two"),
  src("New Tab", "three"),
  src("New window", "nope"),
]);

assert.equal(thumbs.A, "one", "exact title match");
assert.equal(thumbs.D, "two", "first duplicate takes the first source");
assert.equal(thumbs.F, "three", "second duplicate takes the next one, not the first");
assert.ok(!("G" in thumbs), "a target with no source gets nothing");
assert.ok(!("C" in thumbs), "new-window rows never match");

const suffixed = matchThumbnails([{ key: "A", title: "Docs", windowId: 1 }], [
  src("Docs — Google Chrome", "suffixed"),
]);
assert.equal(suffixed.A, "suffixed", "falls back to a prefix match for OS-suffixed titles");

const blank = matchThumbnails([{ key: "A", title: "", windowId: 1 }], [src("anything", "x")]);
assert.deepEqual(blank, {}, "an empty title must not prefix-match everything");

console.log(`ok — browser thumbs: ${Object.keys(thumbs).length} matched, duplicates paired in order`);
