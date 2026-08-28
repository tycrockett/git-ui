// Self-check for the bm view breadcrumb: crumbs() must span from the bookmark
// root down to the current directory, one clickable entry per level.
// No test framework.
//
// Run: npx esbuild src/components/bookmarkCrumbs.check.ts --bundle --platform=node --format=cjs --outfile=/tmp/bm-check.cjs && node /tmp/bm-check.cjs

import assert from "node:assert";
import { crumbs, join } from "./bookmarkCrumbs";

const labels = (p: string, r: string) => crumbs(p, r).map((c) => c.label);
const paths = (p: string, r: string) => crumbs(p, r).map((c) => c.path);

// sitting on the bookmark itself — one crumb, the bookmark's own basename
assert.deepEqual(labels("/Users/t/previ", "/Users/t/previ"), ["previ"]);
assert.deepEqual(paths("/Users/t/previ", "/Users/t/previ"), ["/Users/t/previ"]);

// drilled two levels down
assert.deepEqual(labels("/Users/t/previ/src/components", "/Users/t/previ"), [
  "previ",
  "src",
  "components",
]);
assert.deepEqual(paths("/Users/t/previ/src/components", "/Users/t/previ"), [
  "/Users/t/previ",
  "/Users/t/previ/src",
  "/Users/t/previ/src/components",
]);

// a trailing slash on the stored bookmark must not produce an empty crumb
assert.deepEqual(labels("/Users/t/previ/src", "/Users/t/previ/"), ["previ", "src"]);
assert.deepEqual(paths("/Users/t/previ/src", "/Users/t/previ/"), [
  "/Users/t/previ",
  "/Users/t/previ/src",
]);

// a bookmark at the filesystem root still has a clickable first crumb
assert.deepEqual(labels("/etc", "/"), ["/", "etc"]);
assert.deepEqual(paths("/etc", "/"), ["/", "/etc"]);

// join never doubles the separator
assert.equal(join("/Users/t", "previ"), "/Users/t/previ");
assert.equal(join("/", "etc"), "/etc");

console.log("bookmarkCrumbs: ok");
