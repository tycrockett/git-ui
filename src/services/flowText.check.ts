// npx esbuild src/services/flowText.check.ts --bundle --platform=node --outfile=/tmp/ft.cjs && node /tmp/ft.cjs
import assert from "node:assert/strict";
import { splitFact, splitInferred, anchorTarget, hiddenCount } from "./flowText";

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
