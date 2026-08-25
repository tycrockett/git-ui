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
  [step({ id: "attribute", label: "Attribute the call", description: "pid to sessionId", files: ["src/main.js"] })],
  "why does this go stale?",
  [3],
  8,
);
assert.ok(one.startsWith("[Bolt flow] The user selected a step in Bolt's flow view (step 3 of 8)"));
assert.ok(one.includes("Step id: attribute"));
assert.ok(one.includes("Label: Attribute the call"));
assert.ok(one.includes("What it does: pid to sessionId"));
assert.ok(one.includes("  src/main.js"));
// The question must be the last thing Claude reads, and clearly labelled as one.
assert.ok(one.endsWith("Question:\nwhy does this go stale?"));

// No description and no files: those lines are omitted, never left empty.
const bare = buildStepPrompt([step({ id: "b", label: "Bare" })], "what?", [1], 2);
assert.ok(!bare.includes("What it does:"));
assert.ok(!bare.includes("Files:"));

// Positions are optional -- without them the prompt still names the step.
const noPos = buildStepPrompt([step({ id: "z", label: "Z" })], "hm?");
assert.ok(noPos.startsWith("[Bolt flow] The user selected a step in Bolt's flow view and"));

const many = buildStepPrompt(
  [step({ id: "a", label: "A" }), step({ id: "b", label: "B" })],
  "how do these relate?",
  [1, 4],
  9,
);
assert.ok(many.startsWith("[Bolt flow] The user selected 2 steps"));
assert.ok(many.includes("Step id: a (step 1 of 9)"));
assert.ok(many.includes("Step id: b (step 4 of 9)"));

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
