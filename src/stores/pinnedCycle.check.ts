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
import { sidebarVisibleAtom } from "./editorStore";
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
store.set(settingsAtom, { ...store.get(settingsAtom), groups: ["a", "b"] });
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

console.log("pinnedCycle ok");
