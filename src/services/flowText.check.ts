// npx esbuild src/services/flowText.check.ts --bundle --platform=node --outfile=/tmp/ft.cjs && node /tmp/ft.cjs
import assert from "node:assert/strict";
import { splitFact, splitInferred, anchorTarget, hiddenCount, codeSegments, proseLines } from "./flowText";

assert.deepEqual(splitFact("Loads: pending ports"), ["Loads:", "pending ports"]);
assert.deepEqual(splitFact("Emits:port.submitted"), ["Emits:", "port.submitted"]);
// No colon, a leading colon, and one too far in to be a lead: all plain text.
assert.deepEqual(splitFact("just a line"), ["", "just a line"]);
assert.deepEqual(splitFact(": leading"), ["", ": leading"]);
assert.deepEqual(splitFact("a much longer lead: value"), ["", "a much longer lead: value"]);

assert.deepEqual(splitInferred("Likely: prevents duplicate orders"), [true, "prevents duplicate orders"]);
assert.deepEqual(splitInferred("Likely purpose: keeps the SIM"), [true, "keeps the SIM"]);
assert.deepEqual(splitInferred("LIKELY:  spacing"), [true, "spacing"]);
// Only the mark at the front counts; the word on its own is ordinary prose.
assert.deepEqual(splitInferred("This likely: runs twice"), [false, "This likely: runs twice"]);
assert.deepEqual(splitInferred("SKIP LOCKED prevents claims"), [false, "SKIP LOCKED prevents claims"]);

assert.deepEqual(anchorTarget("port_submitter.dart:182"), { file: "port_submitter.dart", line: 182 });
assert.deepEqual(anchorTarget("  src/a/b.ts:9  "), { file: "src/a/b.ts", line: 9 });
// A bare symbol, a path with no line, and a trailing non-number are not openable.
assert.equal(anchorTarget("submitTMobilePorts()"), null);
assert.equal(anchorTarget("src/a.ts"), null);
assert.equal(anchorTarget("src/a.ts:notaline"), null);

// Nothing over a cap means nothing to expand, and no control on the card.
assert.equal(hiddenCount({}), 0);
assert.equal(hiddenCount({ tags: ["a", "b", "c"], highlights: ["x", "y"], anchors: ["p", "q"], files: ["1", "2", "3", "4"] }), 0);
// Overflow is summed across all four lists, since one toggle uncaps them together.
assert.equal(hiddenCount({ tags: ["a", "b", "c", "d"] }), 1);
assert.equal(hiddenCount({ files: ["1", "2", "3", "4", "5", "6"] }), 2);
assert.equal(
  hiddenCount({ tags: ["a", "b", "c", "d"], highlights: ["x", "y", "z"], anchors: ["p", "q", "r"], files: ["1", "2", "3", "4", "5"] }),
  4,
);

console.log("flowText checks passed");

const code = (t: string) => codeSegments(t).filter((s) => s.code).map((s) => s.text);
assert.deepEqual(code("setFlow rebuilds the graph"), ["setFlow"]);
assert.deepEqual(code("Writes: flow.json with records"), ["flow.json"]);
assert.deepEqual(code("see flowStore.ts:182 and cleanEdges()"), ["flowStore.ts:182", "cleanEdges()"]);
assert.deepEqual(code("answers initialize and tools/list itself"), ["tools/list"]);
assert.deepEqual(code("Unsets CLAUDE_CODE_SSE_PORT or the fork attaches"), ["CLAUDE_CODE_SSE_PORT"]);
// Ordinary prose stays prose: neither an address nor a hyphenated acronym is a name.
assert.deepEqual(code("Both transports bind 127.0.0.1 only, one JSON-RPC dispatcher, e.g. this"), []);
assert.deepEqual(codeSegments("a `literal` span")[1], { text: "literal", code: true });
// The split loses nothing: every character of the sentence comes back out.
const prose = "setFlow writes flow.json on a debounce, and useMcpBridge.ts:92 picks the session.";
assert.equal(codeSegments(prose).map((s) => s.text).join(""), prose);

// A branch mapping is a lead line and one row per outgoing edge, so its line breaks
// are content. Any of the three markers claude might reach for is a row.
assert.deepEqual(proseLines("one line only"), [{ bullet: false, text: "one line only" }]);
assert.deepEqual(proseLines("Branches on `s`:\n- `OK` -> commit\n* `BAD` -> roll back\n\u2022 `NEW` -> hold"), [
  { bullet: false, text: "Branches on `s`:" },
  { bullet: true, text: "`OK` -> commit" },
  { bullet: true, text: "`BAD` -> roll back" },
  { bullet: true, text: "`NEW` -> hold" },
]);
// Blank lines and stray indentation are formatting, not rows.
assert.deepEqual(proseLines("  a  \n\n   -   b\n"), [
  { bullet: false, text: "a" },
  { bullet: true, text: "b" },
]);
assert.deepEqual(proseLines(""), []);
// A hyphenated word is not a bullet: the marker needs the space after it.
assert.deepEqual(proseLines("-not a row"), [{ bullet: false, text: "-not a row" }]);
