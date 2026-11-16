// Run: npx esbuild src/stores/pinnedCycle.check.ts --bundle --platform=node --format=cjs --banner:js='globalThis.window={env:{}};' --outfile=/tmp/pinned-cycle-check.cjs && node /tmp/pinned-cycle-check.cjs

import assert from "node:assert";
import { createStore } from "jotai";
import {
  chippedCollapsedAtom,
  collapsedGroupsAtom,
  cycleStepAtom,
  homeOnlyGroupsAtom,
  lockedGroupsAtom,
  pinnedLockedAtom,
  pinnedChippedCollapsedAtom,
  pinnedCollapsedAtom,
  sidebarModeAtom,
  toggleGroupCollapsedAtom,
  togglePinnedCollapsedAtom,
} from "./searchStore";
import { prPathsAtom, sidebarVisibleAtom } from "./editorStore";
import { settingsAtom } from "./directoryStore";

(globalThis as any).document = { documentElement: { toggleAttribute() {} } };
(window as any).store = { write: async () => {} };

const store = createStore();
const state = () => [
  store.get(pinnedCollapsedAtom),
  store.get(pinnedChippedCollapsedAtom),
  store.get(collapsedGroupsAtom),
  store.get(chippedCollapsedAtom),
];
const press = () => store.set(togglePinnedCollapsedAtom);

store.set(sidebarVisibleAtom, true);
store.set(sidebarModeAtom, "workspaces");
store.set(settingsAtom, {
  ...store.get(settingsAtom),
  groups: ["a", "b"],
  pinned: [{ name: "p", path: "/p" }],
});
store.set(prPathsAtom, ["/p"]);
store.set(collapsedGroupsAtom, ["b"]);

press();
assert.deepEqual(state(), [true, false, ["a", "b"], []]);
press();
assert.deepEqual(state(), [true, true, ["a", "b"], ["a", "b"]]);
press();
assert.deepEqual(state(), [false, false, ["b"], []]);
press();
assert.deepEqual(state(), [true, false, ["a", "b"], []]);

press();
store.set(sidebarModeAtom, "files");
press();
assert.deepEqual(state(), [false, false, ["a", "b"], ["a", "b"]]);
assert.equal(store.get(sidebarModeAtom), "workspaces");

// Desync: pinned collapsed by hand while the groups sit open. One press has to
// land both on the same step rather than push them further apart.
store.set(pinnedCollapsedAtom, true);
store.set(pinnedChippedCollapsedAtom, false);
store.set(collapsedGroupsAtom, []);
store.set(chippedCollapsedAtom, []);
store.set(sidebarModeAtom, "workspaces");
press();
assert.deepEqual(state(), [true, false, ["a", "b"], []]);
assert.equal(store.get(cycleStepAtom), 1);

// No chipped row anywhere: step two would collapse nothing, so the cycle is two
// presses and every one of them moves both halves.
store.set(prPathsAtom, []);
store.set(pinnedCollapsedAtom, false);
store.set(pinnedChippedCollapsedAtom, false);
store.set(collapsedGroupsAtom, []);
store.set(chippedCollapsedAtom, []);
press();
assert.deepEqual(state(), [true, false, ["a", "b"], []]);
press();
assert.deepEqual(state(), [false, false, [], []]);

// Stranded at step two when the last chip closes — one press still reaches open.
store.set(prPathsAtom, ["/p"]);
press();
press();
assert.equal(store.get(cycleStepAtom), 3);
store.set(prPathsAtom, []);
press();
assert.deepEqual(state(), [false, false, [], []]);

// The header walks open → collapsed → session only → folded, skipping session only
// without a home and folded without chips.
const groupStep = (g: string) =>
  !store.get(collapsedGroupsAtom).includes(g)
    ? "open"
    : store.get(chippedCollapsedAtom).includes(g)
      ? "folded"
      : store.get(homeOnlyGroupsAtom).includes(g)
        ? "session"
        : "collapsed";
const click = (g: string, chips: boolean, home: boolean) => {
  store.set(toggleGroupCollapsedAtom, g, chips, home);
  return groupStep(g);
};
store.set(collapsedGroupsAtom, []);
store.set(chippedCollapsedAtom, []);
assert.deepEqual([1, 2, 3, 4].map(() => click("a", true, true)), ["collapsed", "session", "folded", "open"]);
assert.deepEqual([1, 2, 3].map(() => click("a", true, false)), ["collapsed", "folded", "open"]);
assert.deepEqual([1, 2, 3].map(() => click("a", false, true)), ["collapsed", "session", "open"]);

// A locked group keeps what it shows through every ⌘0 press, doesn't hold the cycle
// at step 0, and its header still moves it.
store.set(prPathsAtom, ["/p"]);
store.set(pinnedCollapsedAtom, false);
store.set(pinnedChippedCollapsedAtom, false);
store.set(lockedGroupsAtom, ["a"]);
const seen = [1, 2, 3].map(() => {
  press();
  return [groupStep("a"), groupStep("b")];
});
assert.deepEqual(seen, [["open", "collapsed"], ["open", "folded"], ["open", "open"]]);
assert.equal(click("a", true, true), "collapsed");

// The cycle's last press puts a session-only group back where it was.
store.set(lockedGroupsAtom, []);
store.set(collapsedGroupsAtom, []);
click("b", true, true);
click("b", true, true);
press();
press();
press();
assert.deepEqual([groupStep("a"), groupStep("b")], ["open", "session"]);

// A locked Pinned keeps its step through every ⌘0 press, and doesn't hold the groups
// at step 0 while it sits open.
store.set(collapsedGroupsAtom, []);
store.set(homeOnlyGroupsAtom, []);
store.set(pinnedCollapsedAtom, false);
store.set(pinnedChippedCollapsedAtom, false);
store.set(pinnedLockedAtom, true);
const pinSeen = [1, 2, 3].map(() => {
  press();
  return [store.get(pinnedCollapsedAtom), groupStep("a")];
});
assert.deepEqual(pinSeen, [[false, "collapsed"], [false, "folded"], [false, "open"]]);
store.set(pinnedLockedAtom, false);

// With a home, ⌘0 walks four steps: step two shows only that group's session card,
// while a group without one and Pinned stay as they were at step one.
store.set(settingsAtom, {
  ...store.get(settingsAtom),
  tabs: [{ name: "h", path: "/h", group: "a", hidden: true, home: true }],
});
store.set(collapsedGroupsAtom, []);
store.set(chippedCollapsedAtom, []);
store.set(homeOnlyGroupsAtom, []);
store.set(pinnedCollapsedAtom, false);
store.set(pinnedChippedCollapsedAtom, false);
const four = [1, 2, 3, 4].map(() => {
  press();
  return [store.get(cycleStepAtom), groupStep("a"), groupStep("b"), store.get(pinnedCollapsedAtom), store.get(pinnedChippedCollapsedAtom)];
});
assert.deepEqual(four, [
  [1, "collapsed", "collapsed", true, false],
  [2, "session", "collapsed", true, false],
  [3, "folded", "folded", true, true],
  [0, "open", "open", false, false],
]);

console.log("pinnedCycle ok");
