// Self-check for the comment renderer's markdown subset: what GitHub PR bodies
// actually contain, not CommonMark.
// No test framework.
//
// Run: npx esbuild src/utils/markdownBlocks.check.ts --bundle --platform=node --format=cjs --outfile=/tmp/md-check.cjs && node /tmp/md-check.cjs

import assert from "node:assert";
import { inlineSpans, parseMarkdown } from "./markdownBlocks";

const types = (s: string) => parseMarkdown(s).map((b) => b.type).join(",");
const texts = (s: string) => parseMarkdown(s).map((b) => b.text);

assert.deepEqual(parseMarkdown(""), []);
assert.equal(types("# Title\n\nbody"), "h,p");
assert.deepEqual(texts("### Recommendation"), ["Recommendation"]);
assert.equal(types("- one\n- two\n1. three"), "li,li,li");
assert.deepEqual(texts("- one\n* two\n1. three"), ["one", "two", "three"]);
assert.equal(types("> quoted"), "quote");
assert.equal(types("---"), "hr");

// A fence keeps its blank lines and its markdown uninterpreted.
assert.deepEqual(parseMarkdown("```js\nconst a = 1;\n\n# not a heading\n```"), [
  { type: "code", text: "const a = 1;\n\n# not a heading" },
]);
// An unterminated fence still renders rather than swallowing the rest.
assert.equal(types("text\n```\ndangling"), "p,code");

// Bot bookkeeping is dropped entirely.
assert.equal(types("visible\n<!-- gh-aw-workflow-call-id: x -->"), "p");
assert.deepEqual(texts("a\n<!--\nmultiline\n-->\nb"), ["a", "b"]);

// Hard-wrapped prose rejoins; a blank line starts a new paragraph.
assert.deepEqual(texts("one\ntwo\n\nthree"), ["one two", "three"]);

assert.deepEqual(inlineSpans("plain"), [{ kind: "text", text: "plain" }]);
assert.deepEqual(inlineSpans("a `code` b"), [
  { kind: "text", text: "a " },
  { kind: "code", text: "code" },
  { kind: "text", text: " b" },
]);
assert.deepEqual(inlineSpans("**bold**"), [{ kind: "strong", text: "bold" }]);
assert.deepEqual(inlineSpans("_em_"), [{ kind: "em", text: "em" }]);
assert.deepEqual(inlineSpans("[v3.1.0](https://gh/r)"), [
  { kind: "link", text: "v3.1.0", href: "https://gh/r" },
]);
assert.deepEqual(inlineSpans("see https://gh/r now"), [
  { kind: "text", text: "see " },
  { kind: "link", text: "https://gh/r", href: "https://gh/r" },
  { kind: "text", text: " now" },
]);
// Backticks win over the asterisks inside them.
assert.deepEqual(inlineSpans("`a**b**c`"), [{ kind: "code", text: "a**b**c" }]);

console.log("markdownBlocks check passed");
