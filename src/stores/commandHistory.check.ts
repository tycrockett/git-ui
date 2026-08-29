// Self-check for the command-history reducers behind the palette's ArrowUp
// recall: dedupe-to-front, cap, prefix (not substring) filtering, and the index
// clamp that decides when walking forward lands back on the draft line.
// No test framework.
//
// Run: npx esbuild src/stores/commandHistory.check.ts --bundle --platform=node --format=cjs --outfile=/tmp/history-check.cjs && node /tmp/history-check.cjs

import assert from "node:assert";
import {
  MAX_HISTORY,
  pushHistory,
  matchHistory,
  recallAt,
  clampIndex,
} from "./commandHistoryStore";

// push — newest first, dedupe moves rather than duplicates
assert.deepEqual(pushHistory([], "status"), ["status"], "push: first entry");
assert.deepEqual(
  pushHistory(["go main"], "status"),
  ["status", "go main"],
  "push: newest goes to the front"
);
assert.deepEqual(
  pushHistory(["go main", "status"], "status"),
  ["status", "go main"],
  "push: a repeat moves to the front, it does not duplicate"
);
assert.equal(pushHistory(["status"], "   ").length, 1, "push: blank is ignored");
assert.deepEqual(pushHistory(["status"], "  status  "), ["status"], "push: entry is trimmed");

// cap
const overflowing = Array.from({ length: MAX_HISTORY }, (_, i) => `cmd${i}`);
const capped = pushHistory(overflowing, "newest");
assert.equal(capped.length, MAX_HISTORY, "push: cap holds");
assert.equal(capped[0], "newest", "push: newest survives the cap");
assert.ok(!capped.includes(`cmd${MAX_HISTORY - 1}`), "push: oldest is dropped");

// prefix filter — prefix, never substring
const history = ["status", "stash", "go main", "list -c"];
assert.deepEqual(matchHistory(history, "st"), ["status", "stash"], "match: prefix");
assert.deepEqual(matchHistory(history, ""), history, "match: empty prefix is everything");
assert.deepEqual(matchHistory(history, "tat"), [], "match: is not a substring search");
assert.deepEqual(matchHistory(history, "zzz"), [], "match: no hits");

// recall
assert.equal(recallAt(history, "", 0), "status", "recall: index 0 is the last command run");
assert.equal(recallAt(history, "", 2), "go main", "recall: walks back");
assert.equal(recallAt(history, "st", 1), "stash", "recall: honors the prefix");
assert.equal(recallAt(history, "", -1), null, "recall: -1 is the draft, not an entry");
assert.equal(recallAt(history, "zzz", 0), null, "recall: no match yields the draft");
assert.equal(recallAt(history, "", 99), "list -c", "recall: past the end pins to the oldest");

// clamp — -1 means the stashed draft line comes back
assert.equal(clampIndex(history, "", -5), -1, "clamp: forward past newest lands on the draft");
assert.equal(clampIndex(history, "", 99), history.length - 1, "clamp: back past oldest pins");
assert.equal(clampIndex(history, "st", 99), 1, "clamp: bounded by the filtered list");
assert.equal(clampIndex(history, "zzz", 0), -1, "clamp: empty match is always the draft");
assert.equal(clampIndex([], "", 0), -1, "clamp: empty history is always the draft");

console.log("commandHistory.check: all assertions passed");
