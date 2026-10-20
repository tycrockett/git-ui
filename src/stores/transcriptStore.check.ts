// npx esbuild src/stores/transcriptStore.check.ts --bundle --platform=node --banner:js="globalThis.window={};" --outfile=/tmp/transcript.cjs && node /tmp/transcript.cjs
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { tailTranscript, transcriptEvents } from "../claudeTranscript.js";
import { EMPTY_TRANSCRIPT as empty, applyEvents, columns } from "./transcriptStore";

let failed = 0;
const is = (what: string, got: unknown, want: unknown) => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) {
    console.error(`FAIL ${what}: got ${g}, want ${w}`);
    failed += 1;
  }
};

const use = (id: string, name: string, input: object, stop_reason: string | null = null) => ({
  type: "assistant",
  message: { role: "assistant", stop_reason, content: [{ type: "tool_use", id, name, input }] },
});
const said = (text: string) => ({
  type: "assistant",
  message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text }] },
});

// --- record → events ---

is("Agent is a spawn", transcriptEvents(use("t1", "Agent", { description: "Scan", subagent_type: "Explore" }), "main"), [
  { type: "spawn", from: "main", id: "t1", title: "Scan", kind: "Explore" },
]);
is("Edit is a write", transcriptEvents(use("t2", "Edit", { file_path: "/a/b.ts" }), "t1"), [{ type: "write", from: "t1", tool: "Edit", file: "/a/b.ts" }]);
is("Bash is a tool, summed up by its description", transcriptEvents(use("t3", "Bash", { command: "ls -la\nrm x", description: "List files" }), "main"), [
  { type: "tool", from: "main", id: "t3", name: "Bash", detail: "List files" },
]);
is("without a description, the command's first line", transcriptEvents(use("t3", "Bash", { command: "ls -la\nrm x" }), "main")[0], {
  type: "tool", from: "main", id: "t3", name: "Bash", detail: "ls -la",
});
is("subagent end_turn is done", transcriptEvents(said("ok"), "t1"), [{ type: "done", from: "t1" }]);
is("main end_turn is not done", transcriptEvents(said("ok"), "main"), []);
is("a typed user turn is skipped", transcriptEvents({ type: "user", message: { role: "user", content: "hi" } }, "main"), []);
is("mcp tool splits server from tool", transcriptEvents(use("m1", "mcp__claude_ai_Linear__list_issues", {}), "main"), [
  { type: "mcp", from: "main", id: "m1", server: "claude_ai_Linear", tool: "list_issues" },
]);
is("tool_result is a result", transcriptEvents({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "m1" }] } }, "main"), [
  { type: "result", from: "main", id: "m1" },
]);

// --- events → canvas ---

const nested = applyEvents(
  empty,
  [
    { type: "read", from: "t2", tool: "Read", file: "/x/y.ts" },
    { type: "spawn", from: "main", id: "t1", title: "Scan", kind: "Explore" },
    { type: "spawn", from: "t1", id: "t2", title: "Deep", kind: "Explore" },
    { type: "done", from: "t2" },
  ],
  0,
);
is("a subagent seen before its spawn re-parents", nested.edges.map((e) => e.id).sort(), ["main->t1", "t1->t2", "t2->tool:Read:/x/y.ts"]);
is("spawn names the early placeholder", nested.nodes.find((n) => n.id === "t2")?.title, "Deep");
is("done is recorded", nested.done, ["t2"]);
is("live events pulse", nested.pulses.length, 4);
is("done pulses back up its spawn edge", nested.pulses.at(-1)!.edgeId + (nested.pulses.at(-1)!.reverse ? " back" : ""), "t1->t2 back");

const replayed = applyEvents(empty, [{ type: "write", from: "main", tool: "Write", file: "/a.ts" }], 0, true);
is("replay does not pulse", replayed.pulses.length, 0);
const later = applyEvents(nested, [{ type: "tool", from: "t2", id: "g1", name: "Grep", detail: "foo" }], 0);
is("an event from a done agent wakes it", later.done, []);

const mcp = applyEvents(
  empty,
  [
    { type: "mcp", from: "main", id: "m1", server: "bolt", tool: "graphUpsert" },
    { type: "result", from: "main", id: "m1" },
    { type: "result", from: "main", id: "not-mcp" },
  ],
  0,
);
is("an mcp call adds one server card", mcp.nodes.find((n) => n.id === "mcp:bolt")?.detail, "graphUpsert");
is("the call pulses out and its result pulses back", mcp.pulses.map((p) => `${p.edgeId}${p.reverse ? " back" : ""}`), ["main->mcp:bolt", "main->mcp:bolt back"]);
is("a returned call is forgotten", mcp.calls, {});

// --- columns ---

const board = applyEvents(
  empty,
  [
    { type: "read", from: "main", tool: "Read", file: "/a/one.ts" },
    { type: "spawn", from: "main", id: "t1", title: "Scan", kind: "Explore" },
    { type: "write", from: "t1", tool: "Edit", file: "/a/two.ts" },
    { type: "mcp", from: "t1", id: "m1", server: "bolt", tool: "graphUpsert" },
    { type: "mcp", from: "main", id: "m2", server: "linear", tool: "list_issues" },
    { type: "spawn", from: "main", id: "t2", title: "Other", kind: "Plan" },
  ],
  0,
  true,
);
const ids = (cs: { id: string }[]) => cs.map((c) => c.id);
const cols = columns(board);
is("claude is the root", cols.root.id, "main");
is("tools newest first", ids(cols.tool), ["tool:Edit:/a/two.ts", "tool:Read:/a/one.ts"]);
is("agents newest first", ids(cols.agent), ["t2", "t1"]);
is("mcp newest first", ids(cols.mcp), ["mcp:linear", "mcp:bolt"]);
const again = columns(applyEvents(board, [{ type: "read", from: "t1", tool: "Read", file: "/a/one.ts" }], 0));
is("touching an old file moves it to the top", ids(again.tool), ["tool:Read:/a/one.ts", "tool:Edit:/a/two.ts"]);
const both = columns(applyEvents(board, [{ type: "write", from: "t1", tool: "Edit", file: "/a/one.ts" }], 0));
is("each tool + file pair is its own card", ids(both.tool), ["tool:Edit:/a/one.ts", "tool:Edit:/a/two.ts", "tool:Read:/a/one.ts"]);
const shell = applyEvents(
  board,
  [
    { type: "tool", from: "main", id: "b1", name: "Bash", detail: "List files" },
    { type: "tool", from: "t1", id: "b2", name: "Bash", detail: "Run tests" },
    { type: "result", from: "main", id: "b1" },
  ],
  0,
);
is("one Bash card for every Bash call", ids(columns(shell).tool).filter((id) => id.startsWith("tool:Bash")), ["tool:Bash"]);
is("the Bash card shows the latest call", shell.nodes.find((n) => n.id === "tool:Bash")?.detail, "Run tests");
is("a tool result pulses back", shell.pulses.at(-1)!.edgeId + (shell.pulses.at(-1)!.reverse ? " back" : ""), "main->tool:Bash back");
is("the agent that touched it moves up too", ids(again.agent), ["t1", "t2"]);
const back = columns(applyEvents(board, [{ type: "result", from: "t1", id: "m1" }], 0));
is("an mcp result moves its server up", ids(back.mcp), ["mcp:bolt", "mcp:linear"]);

// --- tailing the files ---

const dir = mkdtempSync(join(tmpdir(), "transcript-"));
const file = join(dir, "s.jsonl");
const sub = join(dir, "s", "subagents");
mkdirSync(sub, { recursive: true });
writeFileSync(file, JSON.stringify(use("t1", "Agent", { description: "Scan", subagent_type: "Explore" })) + "\n");
writeFileSync(join(sub, "agent-a1.meta.json"), JSON.stringify({ toolUseId: "t1" }));
writeFileSync(join(sub, "agent-a1.jsonl"), JSON.stringify(use("u1", "Read", { file_path: "/r.ts" })) + "\n");

const batches: { events: TranscriptEvent[]; replay: boolean }[] = [];
const stop = tailTranscript(file, (events: TranscriptEvent[], replay: boolean) => batches.push({ events, replay }));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await wait(200);
  // Half a line first: nothing until the newline lands.
  const line = JSON.stringify(use("u2", "Write", { file_path: "/w.ts" }));
  appendFileSync(join(sub, "agent-a1.jsonl"), line.slice(0, 20));
  await wait(600);
  appendFileSync(join(sub, "agent-a1.jsonl"), line.slice(20) + "\n");
  await wait(600);
  stop();

  is("first batch is the replay", batches[0]?.replay, true);
  is("replay has the spawn then the subagent read", batches[0]?.events.map((e) => `${e.type}:${e.from}`), ["spawn:main", "read:t1"]);
  is("a split line arrives once, whole", batches.slice(1).map((b) => b.events), [[{ type: "write", from: "t1", tool: "Write", file: "/w.ts" }]]);
  is("later batches are live", batches[1]?.replay, false);

  console.log(failed === 0 ? "PASS" : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
