// Run: npx esbuild src/stores/pinnedCycle.check.ts --bundle --platform=node --format=cjs --banner:js='globalThis.window={env:{}};' --outfile=/tmp/pinned-cycle-check.cjs && node /tmp/pinned-cycle-check.cjs

import assert from "node:assert";
import { createStore } from "jotai";
import {
  chippedCollapsedAtom,
  collapsedGroupsAtom,
  cycleStepAtom,
  pinnedChippedCollapsedAtom,
  pinnedCollapsedAtom,
  sidebarModeAtom,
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
assert.equal(store.get(cycleStepAtom), 2);
store.set(prPathsAtom, []);
press();
assert.deepEqual(state(), [false, false, [], []]);

console.log("pinnedCycle ok");
