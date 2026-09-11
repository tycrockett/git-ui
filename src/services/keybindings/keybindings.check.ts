// Self-check for keybinding matching. Modifiers reshape the printed key, so ⌘⇧1
// arrives as { key: "!", code: "Digit1" } — a digit binding matched on event.key
// alone could never fire, which is why matchesEvent falls back to event.code.
// No test framework.
//
// The window stub is needed because keybindings.ts reads window.env.platform at
// import time to decide whether "cmd" means meta or ctrl.
//
// Run: npx esbuild src/services/keybindings/keybindings.check.ts --bundle --platform=node --format=cjs --banner:js='globalThis.window={env:{platform:"darwin"}};' --outfile=/tmp/keys-check.cjs && node /tmp/keys-check.cjs

import assert from "node:assert/strict";
import { matchesEvent, parseKeyCombo } from "./keybindings.ts";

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

console.log("ok — keybindings: shifted digits match on code, not the printed key");
