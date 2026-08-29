import assert from "node:assert/strict";
import { costOf, monthKey, overBudget, recordUsage } from "./aiUsage.js";

const AUG = new Date(2026, 7, 15);
const SEP = new Date(2026, 8, 1);
const p = { id: "a", label: "A", inputPer1M: 3, outputPer1M: 15, budgetUSD: 0.02 };

assert.equal(monthKey(AUG), "2026-08");
assert.equal(costOf(p, { input: 1_000_000, output: 100_000 }), 4.5);
assert.equal(costOf({ ...p, inputPer1M: undefined, outputPer1M: undefined }, { input: 999 }), 0);

const once = recordUsage([p], "a", { input: 1000, output: 200 }, AUG);
assert.deepEqual(once[0].usage, { month: "2026-08", input: 1000, output: 200, costUSD: 0.006 });

const twice = recordUsage(once, "a", { input: 1000, output: 200 }, AUG);
assert.equal(twice[0].usage.input, 2000);
assert.equal(twice[0].usage.costUSD, 0.012);

const rolled = recordUsage(twice, "a", { input: 10, output: 0 }, SEP);
assert.deepEqual(rolled[0].usage, { month: "2026-09", input: 10, output: 0, costUSD: 0.00003 });

assert.equal(recordUsage([p], "other", { input: 5 }, AUG)[0].usage, undefined);

assert.equal(overBudget(twice[0], AUG), false);
assert.equal(overBudget(recordUsage(twice, "a", { input: 3_000_000 }, AUG)[0], AUG), true);
assert.equal(overBudget(rolled[0], SEP), false);
assert.equal(overBudget({ ...twice[0], budgetUSD: undefined }, AUG), false);

console.log("ok");
