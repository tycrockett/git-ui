// Run: npx esbuild src/stores/pinnedCycle.check.ts --bundle --platform=node --format=cjs --banner:js='globalThis.window={env:{}};' --outfile=/tmp/pinned-cycle-check.cjs && node /tmp/pinned-cycle-check.cjs

import assert from "node:assert";
import { createStore } from "jotai";
import {
  pinnedChippedCollapsedAtom,
  pinnedCollapsedAtom,
  sidebarModeAtom,
  togglePinnedCollapsedAtom,
} from "./searchStore";
import { sidebarVisibleAtom } from "./editorStore";

const store = createStore();
const state = () => [store.get(pinnedCollapsedAtom), store.get(pinnedChippedCollapsedAtom)];
const press = () => store.set(togglePinnedCollapsedAtom);

store.set(sidebarVisibleAtom, true);
store.set(sidebarModeAtom, "workspaces");

press();
assert.deepEqual(state(), [true, false]);
press();
assert.deepEqual(state(), [true, true]);
press();
assert.deepEqual(state(), [false, false]);
press();
assert.deepEqual(state(), [true, false]);

press();
store.set(sidebarModeAtom, "files");
press();
assert.deepEqual(state(), [false, false]);
assert.equal(store.get(sidebarModeAtom), "workspaces");

console.log("pinnedCycle ok");
