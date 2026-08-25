// npx esbuild src/services/callgraphPrompt.check.ts --bundle --platform=node --outfile=/tmp/p.cjs && node /tmp/p.cjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { buildStepPrompt, shellQuote, forkCommand, bracketedPaste } from "./callgraphPrompt";
import type { FlowStep } from "../stores/callgraphStore";

const step = (over: Partial<FlowStep>): FlowStep => ({
  id: "s",
  label: "Step",
  files: [],
  ...over,
});

assert.equal(buildStepPrompt([], "  why?  "), "why?");

const one = buildStepPrompt(
  [step({ label: "Resolve the session", description: "pid to sessionId", files: ["src/main.js"] })],
  "why does this go stale?",
);
assert.ok(one.startsWith("About this step of the flow:"));
assert.ok(one.includes("Resolve the session — pid to sessionId"));
assert.ok(one.includes("  src/main.js"));
assert.ok(one.endsWith("why does this go stale?"));

const many = buildStepPrompt([step({ label: "A" }), step({ id: "b", label: "B" })], "how do these relate?");
assert.ok(many.startsWith("About these 2 steps of the flow:"));
assert.ok(many.includes("A") && many.includes("B"));

// The shell must see every one of these as literal text, never as syntax.
const nasty = `it's "quoted" \`backtick\` $(whoami) $HOME ; rm -rf / && echo no\nsecond line`;
const echoed = execFileSync("/bin/sh", ["-c", `printf %s ${shellQuote(nasty)}`], { encoding: "utf8" });
assert.equal(echoed, nasty);

assert.equal(shellQuote("plain"), "'plain'");
assert.equal(shellQuote("it's"), `'it'\\''s'`);

const cmd = forkCommand("abc-123", "what's this?");
assert.ok(cmd.startsWith("claude --resume 'abc-123' --fork-session "));
// The whole prompt stays inside one quoted argument.
const argv = execFileSync("/bin/sh", ["-c", `set -- ${cmd}; echo $#`], { encoding: "utf8" }).trim();
assert.equal(argv, "5");

// Multi-line prompts must arrive as one paste, not as a line that submits early.
const wrapped = bracketedPaste("line one\nline two");
assert.equal(wrapped, "\x1b[200~line one\nline two\x1b[201~");
assert.ok(wrapped.startsWith("\x1b[200~") && wrapped.endsWith("\x1b[201~"));

console.log("callgraphPrompt checks passed");
