// npx esbuild src/services/flowPrompt.check.ts --bundle --platform=node --outfile=/tmp/p.cjs && node /tmp/p.cjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  buildStepPrompt,
  buildDraftPrompt,
  shellQuote,
  forkCommand,
  headlessRedrawCommand,
  bracketedPaste,
} from "./flowPrompt";
import type { Flow, FlowStep } from "../stores/flowStore";

const step = (over: Partial<FlowStep>): FlowStep => ({
  id: "s",
  label: "Step",
  files: [],
  ...over,
});

assert.equal(buildStepPrompt([], "  why?  "), "why?");

const one = buildStepPrompt(
  [step({ id: "attribute", label: "Attribute the call", summary: "pid to sessionId", files: ["src/main.js"] })],
  "why does this go stale?",
  [3],
  8,
);
assert.ok(one.startsWith("[Bolt flow] The user selected a step in Bolt's flow view (step 3 of 8)"));
assert.ok(one.includes("Step id: attribute"));
assert.ok(one.includes("Label: Attribute the call"));
assert.ok(one.includes("What it does: pid to sessionId"));

// A question about a step carries what the card shows, in the card's own order,
// plus the detail the card leaves off.
const rich = buildStepPrompt(
  [
    step({
      id: "claim",
      label: "Claim a SIM from the pool",
      tags: ["DB · ATOMIC CLAIM"],
      summary: "Claims the oldest available SIM.",
      highlights: ["SKIP LOCKED prevents concurrent claims."],
      anchors: ["claimCarrierLine()", "db.dart:613"],
      facts: ["Writes: status, mobile_line_id"],
      files: ["db.dart"],
    }),
  ],
  "why?",
);
assert.ok(rich.includes("Tags: DB · ATOMIC CLAIM"), rich);
assert.ok(rich.includes("Worth knowing:\n  SKIP LOCKED prevents concurrent claims."), rich);
assert.ok(rich.includes("Code anchors:\n  claimCarrierLine()\n  db.dart:613"), rich);
assert.ok(rich.includes("Details:\n  Writes: status, mobile_line_id"), rich);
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

const headless = headlessRedrawCommand("sess-1", "/tmp/it's a repo");
assert.ok(
  headless.includes(
    "--fork-session --permission-mode default --allowedTools mcp__bolt__setFlow,Read,Grep,Glob -p",
  ),
);
// Without this the fork loads no MCP servers, so there is no setFlow to call.
assert.ok(headless.startsWith("env -u CLAUDE_CODE_SSE_PORT claude --resume 'sess-1'"));
// The prompt is one argument, and the cwd inside it survives the quote in it.
const hArgv = execFileSync("/bin/sh", ["-c", `set -- ${headless}; echo $#; shift $(($# - 1)); echo "$1"`], {
  encoding: "utf8",
}).split("\n");
assert.equal(hArgv[0], "13");
assert.ok(hArgv[1].includes("cwd /tmp/it's a repo"));
// The fork is its own session; without the parent's id the flow it draws lands
// under a session nobody is watching, and the redraw looks like it did nothing.
assert.ok(hArgv[1].includes("sessionId sess-1"));

// Multi-line prompts must arrive as one paste, not as a line that submits early.
const wrapped = bracketedPaste("line one\nline two");
assert.equal(wrapped, "\x1b[200~line one\nline two\x1b[201~");
assert.ok(wrapped.startsWith("\x1b[200~") && wrapped.endsWith("\x1b[201~"));

// ---- buildDraftPrompt ----

const flow: Flow = {
  steps: [
    step({ id: "a", label: "Attribute the call", summary: "pid to sessionId", files: ["src/main.js"] }),
    step({ id: "b", label: "Render the picker", files: ["src/components/Editor/FlowTab.tsx"] }),
  ],
  edges: [{ source: "a", target: "b" }],
};

const drafted = buildDraftPrompt(flow, {
  steps: [{ id: "draft-1", label: "Cache the label", prompt: "key it by sessionId" }],
  edges: [
    { source: "a", target: "draft-1" },
    { source: "draft-1", target: "b" },
  ],
});

// Plan mode is the first thing claude reads: a session already running has no
// flag left to switch it with.
assert.ok(drafted.startsWith("Enter plan mode, then plan the work below."));
assert.ok(drafted.includes("NEW -- Cache the label"));
assert.ok(drafted.includes("   key it by sessionId"));
// Where a new step sits is the part claude cannot look up for itself.
assert.ok(drafted.includes("   after: Attribute the call"));
assert.ok(drafted.includes("   before: Render the picker"));
// Untouched steps are NOT repeated -- claude reads them over MCP if it needs them.
assert.ok(!drafted.includes("pid to sessionId"));
assert.ok(drafted.includes("Call"));
assert.ok(drafted.includes("getSelectedFlow"));
// And the flow has to end up matching whatever actually got built.
assert.ok(drafted.includes("setFlow"));
assert.ok(drafted.trimEnd().endsWith("matches what you actually built."));

// An unwired step says so rather than silently claiming a position.
const orphan = buildDraftPrompt(flow, {
  steps: [{ id: "draft-1", label: "", prompt: "figure it out" }],
  edges: [{ source: "a", target: "b" }],
});
assert.ok(orphan.includes("NEW -- New step"));
assert.ok(orphan.includes("not wired to anything yet"));

// A prompt on a step claude already drew is a change request, with its files named.
const edited = buildDraftPrompt(flow, {
  steps: [],
  edges: [{ source: "a", target: "b" }],
  prompts: { b: "paginate it" },
});
assert.ok(edited.includes("Changes asked for on existing steps:"));
assert.ok(edited.includes("  Render the picker"));
assert.ok(edited.includes("   paginate it"));
assert.ok(edited.includes("   files: src/components/Editor/FlowTab.tsx"));
assert.ok(!edited.includes("New steps to build:"));

// A cut wire is named as cut: the shape alone cannot show what was removed.
const rewired = buildDraftPrompt(flow, {
  steps: [],
  edges: [{ source: "b", target: "a" }],
});
assert.ok(rewired.includes("Attribute the call -> Render the picker   (removed)"));
assert.ok(rewired.includes("Render the picker -> Attribute the call   (added)"));

// Untouched wiring says nothing about wiring at all.
assert.ok(!edited.includes("Wiring changes:"));

// Nothing drawn yet: the draft is the whole flow, and this must not throw.
const scratch = buildDraftPrompt(null, {
  steps: [{ id: "draft-1", label: "Start here", prompt: "the first thing" }],
  edges: [],
});
assert.ok(scratch.includes("NEW -- Start here"));

console.log("flowPrompt checks passed");
