// npx esbuild src/stores/boardStore.check.ts --bundle --platform=node --outfile=/tmp/board.cjs && node /tmp/board.cjs
import { createStore } from "jotai";
import assert from "node:assert/strict";
import { boardsAtom, clearFlagsAtom, ensureBoardAtom, flaggedFor, lastSentTo, postNoteAtom } from "./boardStore";

const store = createStore();
const board = store.set(ensureBoardAtom, "b");
store.set(postNoteAtom, { boardId: board.id, from: "@a", text: "hi @b @c", to: ["b", "c"], flags: ["b", "c"] });
store.set(postNoteAtom, { boardId: board.id, from: "you", text: "plain" });
const get = () => store.get(boardsAtom)[0];
assert.equal(flaggedFor(get(), "b").length, 1);
assert.equal("flags" in get().notes[1], false);
store.set(clearFlagsAtom, { boardId: board.id, sessionId: "b" });
assert.equal(flaggedFor(get(), "b").length, 0);
assert.deepEqual(get().notes[0].flags, ["c"]);
assert.equal(lastSentTo(get(), "c")?.text, "hi @b @c");
assert.equal(lastSentTo(get(), "z"), undefined);
console.log("boardStore ok");
