import assert from "node:assert/strict";
import { GROUP_PREFIXES, FALLBACK_PREFIX, BANNED_PREFIXES, labelsForGroup, generateLabels } from "./hintLabels.ts";

const tabs = labelsForGroup("editor-tabs", 3);
assert.deepEqual(tabs, ["FA", "FS", "FD"], `editor tabs drifted: ${tabs}`);

const tree = labelsForGroup("file-tree", 14);
assert.equal(tree[8], "EL", "home row should be spent before reaching up");
assert.equal(tree[9], "EQ", "10th label should be the first top-row reach");
assert.equal(new Set(tree.map((l) => l.length)).size, 1, "labels must be uniform length");

assert.equal(labelsForGroup("nope", 1)[0], FALLBACK_PREFIX + "A", "unknown group needs fallback");

const prefixes = Object.values(GROUP_PREFIXES);
assert.equal(new Set(prefixes).size, prefixes.length, "group prefixes must be unique");
assert.ok(!prefixes.includes(FALLBACK_PREFIX), "fallback prefix must not be claimed by a group");
assert.ok(![...prefixes, FALLBACK_PREFIX].some((p) => BANNED_PREFIXES.includes(p)), "Q and Z are never prefixes");

// "workspace-group" is digit-labelled, so it is not in GROUP_PREFIXES and has to be
// named here or the cross-check below never sees a digit against a letter.
const all = [...Object.keys(GROUP_PREFIXES), "nope", "workspace-group"].flatMap((g) =>
  labelsForGroup(g, 30)
);
for (const a of all) {
  for (const b of all) {
    assert.ok(a === b || !b.startsWith(a), `${a} is a prefix of ${b} — startsWith matching breaks`);
  }
}

const headers = labelsForGroup("workspace-group", 3);
assert.deepEqual(headers, ["1", "2", "3"], `group headers drifted: ${headers}`);

const overflow = labelsForGroup("workspace-group", 10);
assert.equal(new Set(overflow.map((l) => l.length)).size, 1, "a 10th group must not leave '1' next to '11'");
assert.equal(overflow[9], "21", "digits carry like any other alphabet");

const skipped = generateLabels(3, ["A"]);
assert.deepEqual(skipped, ["S", "D", "F"], `skip dropped the wrong chars: ${skipped}`);

// A scoped pass: flow nodes bare, the rest of the flow prefixed.
const scoped = ["bolt", "bolt-card", "overlay"];
const bare = generateLabels(30, [...BANNED_PREFIXES, ...scoped.map((g) => GROUP_PREFIXES[g])]);
const pass = [...bare, ...scoped.flatMap((g) => labelsForGroup(g, 30))];
for (const a of pass) {
  for (const b of pass) {
    assert.ok(a === b || !b.startsWith(a), `scoped pass: ${a} is a prefix of ${b}`);
  }
}

for (const l of [...all, ...pass]) assert.ok(!BANNED_PREFIXES.includes(l[0]), `${l} starts with a banned prefix`);

console.log(`ok — ${all.length} labels across ${prefixes.length + 1} groups, prefix-free`);
