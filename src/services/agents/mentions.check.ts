// npx esbuild src/services/agents/mentions.check.ts --bundle --platform=node --outfile=/tmp/mentions.cjs && node /tmp/mentions.cjs
import assert from "node:assert/strict";
import { parseSubmission, resolveMention } from "./mentions";
import type { Settings } from "../../types/app";

const settings = {
  directory: "/w/permits/tra-99",
  home: "/home/u",
  groups: ["permits", "billing"],
  tabs: [
    { name: "tra-99", path: "/w/permits/tra-99", group: "permits", color: "#ff0000" },
    { name: "tra-14", path: "/w/permits/tra-14", group: "permits" },
    { name: "main", path: "/w/billing/main", group: "billing" },
  ],
  pinned: [{ name: "docs", path: "/w/docs/main" }],
} as Settings;

const paths = (raw: string) => resolveMention(raw, settings).map((t) => t.path);

// A group fans out to every tab in it; the second segment narrows to one.
assert.deepEqual(paths("permits"), ["/w/permits/tra-99", "/w/permits/tra-14"]);
assert.deepEqual(paths("permits/tra-99"), ["/w/permits/tra-99"]);
assert.deepEqual(paths("billing"), ["/w/billing/main"]);

// A repo with no group still resolves, and so does a bare tab name.
assert.deepEqual(paths("docs"), ["/w/docs/main"]);
assert.deepEqual(paths("tra-14"), ["/w/permits/tra-14"]);

// An exact path beats every other reading of the same string.
assert.deepEqual(paths("/w/billing/main"), ["/w/billing/main"]);

// A mention that matches nothing resolves to nothing rather than to everything --
// fanning a command out to every workspace because of a typo is the bad failure.
assert.deepEqual(paths("nope"), []);

// The colour rides along, because the card is tinted from it.
assert.equal(resolveMention("permits/tra-99", settings)[0].color, "#ff0000");

// A slash command behind a mention is direct; the same command with no target is not,
// because it has nowhere to land.
const direct = parseSubmission("@permits/tra-99 /bolt setup deps", settings);
assert.equal(direct.command, "/bolt setup deps");
assert.deepEqual(direct.mentions.map((m) => m.raw), ["permits/tra-99"]);

assert.equal(parseSubmission("/bolt setup deps", settings).command, null);

// Prose behind a mention goes to the hub, not to the terminal.
const prose = parseSubmission("@permits run the tests please", settings);
assert.equal(prose.command, null);
assert.equal(prose.body, "run the tests please");
assert.equal(prose.mentions[0].targets.length, 2);

// Several mentions in a row all count.
const many = parseSubmission("@permits/tra-99 @billing /cut pull", settings);
assert.deepEqual(many.mentions.map((m) => m.raw), ["permits/tra-99", "billing"]);
assert.equal(many.command, "/cut pull");

// `@target open` is the escape hatch to the terminal itself, not a dispatch.
const opened = parseSubmission("@permits/tra-99 open", settings);
assert.equal(opened.open, true);
assert.equal(opened.command, null);
assert.deepEqual(opened.mentions[0].targets.map((t) => t.path), ["/w/permits/tra-99"]);

// Only the bare word counts -- "open the PR" is something to ask the hub, not a jump.
assert.equal(parseSubmission("@permits open the PR", settings).open, false);
assert.equal(parseSubmission("open", settings).open, false);
assert.equal(parseSubmission("@permits OPEN", settings).open, true);

console.log("mentions: ok");
