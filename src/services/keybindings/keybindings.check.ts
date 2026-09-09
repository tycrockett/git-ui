// Self-check for keybinding matching. Shift reshapes the printed key, so ⌘⇧1
// arrives as { key: "!", code: "Digit1" } — a digit binding matched on event.key
// alone could never fire, which is exactly what group.toggle is bound to.
// No test framework.
//
// The window stub is needed because keybindings.ts reads window.env.platform at
// import time to decide whether "cmd" means meta or ctrl.
//
// Run: npx esbuild src/services/keybindings/keybindings.check.ts --bundle --platform=node --format=cjs --banner:js='globalThis.window={env:{platform:"darwin"}};' --outfile=/tmp/keys-check.cjs && node /tmp/keys-check.cjs

import assert from "node:assert/strict";
import { DEFAULT_KEYBINDINGS, matchesEvent, parseKeyCombo } from "./keybindings.ts";

const ev = (key: string, code: string, shift: boolean): KeyboardEvent =>
  ({ metaKey: true, ctrlKey: false, shiftKey: shift, altKey: false, key, code }) as KeyboardEvent;

const cmd1 = parseKeyCombo("cmd+1");
const cmdShift1 = parseKeyCombo("cmd+shift+1");

const shifted = ev("!", "Digit1", true);
const plain = ev("1", "Digit1", false);

assert.equal(matchesEvent(shifted, cmdShift1), true, '⌘⇧1 matches even though it arrives as "!"');
assert.equal(matchesEvent(shifted, cmd1), false, "⌘⇧1 is not ⌘1");
assert.equal(matchesEvent(plain, cmd1), true, "⌘1 still matches");
assert.equal(matchesEvent(plain, cmdShift1), false, "⌘1 is not ⌘⇧1");

// The numpad reports code "Numpad1", so the event.key path still has to carry it.
assert.equal(matchesEvent(ev("1", "Numpad1", false), cmd1), true);

// A shifted letter is unaffected: those bindings already match on event.key.
assert.equal(matchesEvent(ev("x", "KeyX", true), parseKeyCombo("cmd+shift+x")), true);

const toggles = DEFAULT_KEYBINDINGS.filter((kb) => kb.command === "group.toggle");
assert.deepEqual(
  toggles.filter((kb) => kb.key.startsWith("cmd+")).map((kb) => kb.args.index),
  [0, 1, 2, 3, 4, 5, 6, 7, 8],
  "⌘⇧1-9 covers nine groups"
);
assert.equal(new Set(toggles.map((kb) => kb.key)).size, 18, "cmd and ctrl variants, no duplicates");

console.log("ok — keybindings: shifted digits match on code, ⌘⇧1-9 bound to group.toggle");
