import assert from "node:assert/strict";
import {
  adjacentGroupIndex,
  adjacentTabIndex,
  cursor,
  equalWidths,
  isAvailable,
  maximizedWidths,
  MAXIMIZE_STEPS,
  nextMaximizeStep,
  type PaneState,
} from "./paneActions.ts";

const build = (spec: number[], activeGroup: number, activeTab = 0): PaneState => ({
  groups: spec.map((n, i) => ({
    id: `group-${i + 1}`,
    tabs: Array.from({ length: n }, (_, t) => t),
    activeIndex: i === activeGroup ? activeTab : 0,
  })),
  activeGroupId: `group-${activeGroup + 1}`,
});

const three = build([2, 2, 2], 1);
assert.deepEqual(cursor(three), { groupIndex: 1, tabIndex: 0, tabCount: 2 });
assert.equal(adjacentGroupIndex(three, -1), 0);
assert.equal(adjacentGroupIndex(three, 1), 2);

const first = build([2, 2], 0);
assert.equal(adjacentGroupIndex(first, -1), -1, "leftmost group has no left neighbour");
const last = build([2, 2], 1);
assert.equal(adjacentGroupIndex(last, 1), -1, "rightmost group has no right neighbour");
assert.ok(!isAvailable(last, "move-right"), "move-right must dim in the last column");
assert.ok(isAvailable(last, "move-left"));

const soloTab = build([1], 0);
assert.ok(!isAvailable(soloTab, "split-left"), "splitting the only tab would empty its group");
assert.ok(!isAvailable(soloTab, "split-right"));
assert.ok(!isAvailable(soloTab, "rotate"), "rotate needs a second column");
assert.ok(!isAvailable(soloTab, "equalize"));
assert.ok(!isAvailable(soloTab, "maximize"));

const threeTabs = build([3], 0, 1);
assert.equal(adjacentTabIndex(threeTabs, -1), 0);
assert.equal(adjacentTabIndex(threeTabs, 1), 2);
assert.equal(adjacentTabIndex(build([3], 0, 0), -1), -1, "first tab cannot reorder left");
assert.equal(adjacentTabIndex(build([3], 0, 2), 1), -1, "last tab cannot reorder right");
assert.ok(isAvailable(build([2], 0), "split-right"), "two tabs in one group can split");

const detached: PaneState = { groups: [], activeGroupId: "group-9" };
assert.equal(cursor(detached), null, "missing active group must not throw");
assert.ok(!isAvailable(detached, "focus-left"));

const equal = equalWidths(three);
assert.deepEqual(Object.keys(equal), ["group-1", "group-2", "group-3"]);
assert.ok(Object.values(equal).every((v) => Math.abs(v - 1 / 3) < 1e-9));
assert.ok(Object.values(equal).every((v) => v > 0), "fractions must stay positive — negative means pixels");

for (const frac of MAXIMIZE_STEPS) {
  const sized = maximizedWidths(three, frac);
  assert.equal(sized["group-2"], frac, "active group gets the step's share");
  assert.ok(Math.abs(Object.values(sized).reduce((a, b) => a + b, 0) - 1) < 1e-9, "widths must sum to 1");
  assert.ok(Object.values(sized).every((v) => v > 0));
}
assert.ok(MAXIMIZE_STEPS[0] > MAXIMIZE_STEPS[1], "cycle grows before it shrinks");
assert.deepEqual(
  maximizedWidths(build([1], 0), MAXIMIZE_STEPS[0]),
  equalWidths(build([1], 0)),
  "single column falls back to equal"
);

assert.equal(nextMaximizeStep(null), 0, "first press starts the cycle");
assert.equal(nextMaximizeStep(0), 1);
assert.equal(nextMaximizeStep(MAXIMIZE_STEPS.length - 1), null, "last step restores");

console.log(`ok — pane actions: ${three.groups.length}-column cursor, edges, ${MAXIMIZE_STEPS.length}-step width cycle`);
