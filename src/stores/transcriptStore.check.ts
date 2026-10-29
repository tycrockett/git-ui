// npx esbuild src/stores/transcriptStore.check.ts --bundle --platform=node --banner:js="globalThis.window={};" --outfile=/tmp/transcript.cjs && node /tmp/transcript.cjs
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { shellPaths, shellProgram, shellWrites, tailTranscript, transcriptEvents } from "../claudeTranscript.js";
import { EMPTY_TRANSCRIPT as empty, PULSE_MS, applyEvents, busy, columns, diamondRows, mergeTranscripts, settle, shortDir } from "./transcriptStore";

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
is("Edit is a write", transcriptEvents(use("t2", "Edit", { file_path: "/a/b.ts" }), "t1"), [{ type: "write", from: "t1", id: "t2", tool: "Edit", file: "/a/b.ts" }]);
is("Bash shows its whole command, not its description", transcriptEvents(use("t3", "Bash", { command: "ls -la\nrm x", description: "List files" }), "main"), [
  { type: "tool", from: "main", id: "t3", name: "Bash", detail: "ls -la\nrm x", program: "ls" },
]);
is("a huge command is capped", (transcriptEvents(use("t4", "Bash", { command: "x".repeat(1000) }), "main")[0] as { detail: string }).detail.length, 400);
is("subagent end_turn says its text, then is done", transcriptEvents(said("ok"), "t1"), [
  { type: "say", from: "t1", text: "ok" },
  { type: "done", from: "t1" },
]);

{
  const bg = transcriptEvents(use("s1", "Bash", { command: "npm run dev", description: "Dev server", run_in_background: true }), "main");
  is("a background Bash is a shell task", bg, [{ type: "task", from: "main", id: "s1", title: "Dev server", kind: "shell", detail: "npm run dev" }]);
  const started = { type: "user", toolUseResult: { backgroundTaskId: "b9" }, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "s1", content: "running" }] } };
  const poll = transcriptEvents(use("s2", "BashOutput", { bash_id: "b9" }), "main");
  is("polling a background shell messages it", poll, [{ type: "message", from: "main", id: "s2", to: "b9" }]);
  const note = { type: "user", message: { role: "user", content: "<task-notification>\n<task-id>b9</task-id>\n<tool-use-id>s1</tool-use-id>\n<status>completed</status>" } };
  is("its notification finishes it, not a new turn", transcriptEvents(note, "main"), [{ type: "done", from: "s1" }]);
  const t = applyEvents(empty, [...bg, ...transcriptEvents(started, "main"), ...poll], 0);
  is("the shell is a task, not an agent card", [t.nodes.some((n) => n.id === "s1"), t.tasks.s1?.owner], [false, "main"]);
  const fin = applyEvents(t, transcriptEvents(note, "main"), 0);
  is("the shell task is done once notified", [fin.tasks.s1?.done, fin.nodes.some((n) => n.id === "s1")], [true, false]);
  is("a second finish makes no agent", applyEvents(fin, transcriptEvents(note, "main"), 0).nodes.length, fin.nodes.length);
  const queued = { type: "attachment", attachment: { type: "queued_command", prompt: note.message.content } };
  is("a mid-turn queued notification finishes it", applyEvents(t, transcriptEvents(queued, "main"), 0).tasks.s1?.done, true);

  const mon = transcriptEvents(use("m1", "Monitor", { command: "tail -f log", description: "Watch log" }), "main");
  is("a Monitor is a monitor task", mon, [{ type: "task", from: "main", id: "m1", title: "Watch log", kind: "monitor", detail: "tail -f log" }]);
  const armed = { type: "user", toolUseResult: { taskId: "k7" }, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "m1", content: "ok" }] } };
  const event = { type: "user", message: { role: "user", content: "<task-notification>\n<task-id>k7</task-id>\n<summary>Monitor event</summary>\n<event>build failed</event>\n</task-notification>" } };
  is("a Monitor event is a note, not a turn", transcriptEvents(event, "main"), [{ type: "note", from: "main", task: "k7", text: "build failed" }]);
  const m = applyEvents(empty, [...mon, ...transcriptEvents(armed, "main"), ...transcriptEvents(event, "main")], 0);
  is("the note lands on the monitor, turns untouched", [m.tasks.m1?.said, m.turns], ["build failed", 0]);
  const stop = transcriptEvents(use("m2", "TaskStop", { task_id: "k7" }), "main");
  is("TaskStop ends the monitor", applyEvents(m, stop, 0).tasks.m1?.done, true);
  is("TaskStop on an unknown task makes no agent", applyEvents(empty, stop, 0).nodes.length, 1);
  const orphan = { type: "user", message: { role: "user", content: "<task-notification>\n<task-id>k7</task-id>\n<task-id>b2</task-id>\n<task-id>__orphan_summary__:shell</task-id>\n<status>stopped</status>\n</task-notification>" } };
  is("a status notice stops each task it names", transcriptEvents(orphan, "main"), [{ type: "stop", from: "main", task: "k7" }, { type: "stop", from: "main", task: "b2" }]);
  is("the orphan sweep ends the monitor", applyEvents(m, transcriptEvents(orphan, "main"), 0).tasks.m1?.done, true);

  const slow = transcriptEvents(use("w1", "Bash", { command: "npm test" }), "main");
  const moved = { type: "user", toolUseResult: { backgroundTaskId: "b2" }, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "w1", content: "moved" }] } };
  const w = applyEvents(empty, [...slow, ...transcriptEvents(moved, "main")], 0);
  is("a Bash moved to the background becomes a task", [w.tasks.w1?.kind, w.tasks.w1?.title], ["shell", "npm"]);
}
is("main end_turn only says", transcriptEvents(said("ok"), "main"), [{ type: "say", from: "main", text: "ok" }]);
is("blank text and thinking say nothing", transcriptEvents({
  type: "assistant",
  message: { role: "assistant", stop_reason: null, content: [{ type: "text", text: "  " }, { type: "thinking", thinking: "" }] },
}, "t1"), []);
is("a long report keeps only its tail", (transcriptEvents(said("x".repeat(1000) + "END"), "main")[0] as { text: string }).text.length, 300);
is("text alongside a tool call is not done", transcriptEvents({
  type: "assistant",
  message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "Now the store." }, { type: "tool_use", id: "x", name: "Bash", input: { command: "ls" } }] },
}, "t1").map((e) => e.type), ["say", "tool"]);
is("a typed prompt starts a turn", transcriptEvents({ type: "user", message: { role: "user", content: "hi" } }, "main"), [{ type: "turn", from: "main" }]);
is("an interrupt starts a turn", transcriptEvents({ type: "user", message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] } }, "t1"), [
  { type: "turn", from: "t1" },
]);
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
    { type: "read", from: "t2", id: "r1", tool: "Read", file: "/x/y.ts" },
    { type: "spawn", from: "main", id: "t1", title: "Scan", kind: "Explore" },
    { type: "spawn", from: "t1", id: "t2", title: "Deep", kind: "Explore" },
    { type: "done", from: "t2" },
  ],
  0,
);
is("a subagent seen before its spawn re-parents", nested.edges.map((e) => e.id).sort(), ["main->t1", "t1->t2", "t2->tool:Read", "tool:Read->tool:Read:/x/y.ts"]);
is("spawn names the early placeholder", nested.nodes.find((n) => n.id === "t2")?.title, "Deep");
is("done is recorded", nested.done, ["t2"]);
is("live events pulse, the early placeholder too", nested.pulses.length, 5);
const colors = applyEvents(
  empty,
  [
    { type: "read", from: "main", id: "r1", tool: "Read", file: "/a.ts" },
    { type: "result", from: "main", id: "r1" },
    { type: "write", from: "main", id: "w1", tool: "Edit", file: "/a.ts" },
    { type: "result", from: "main", id: "w1" },
  ],
  0,
).pulses.map((p) => p.kind);
is("every dot of a read is a read, every dot of a write a write", colors, ["read", "read", "read", "write", "write", "write", "write"]);
is("done pulses back up its spawn edge", nested.pulses.at(-1)!.edgeId + (nested.pulses.at(-1)!.reverse ? " back" : ""), "t1->t2 back");

const replayed = applyEvents(empty, [{ type: "write", from: "main", id: "w1", tool: "Write", file: "/a.ts" }], 0, true);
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
is("an mcp call flies agent → server → resource and back", mcp.pulses.map((p) => `${p.edgeId}${p.reverse ? " back" : ""} @${p.delay}`), [
  "main->mcp:bolt @0",
  "mcp:bolt->mcp:bolt:graphUpsert @500",
  "mcp:bolt->mcp:bolt:graphUpsert back @1000",
  "main->mcp:bolt back @1500",
]);
is("a returned call is forgotten", mcp.calls, {});

const reached = (name: string, input: object) => (transcriptEvents(use("x1", name, input), "main")[0] as { resource?: { id: string } }).resource?.id;
is("WebFetch reaches its host", reached("WebFetch", { url: "https://docs.anthropic.com/en/api", prompt: "x" }), "web:docs.anthropic.com");
is("WebSearch reaches the search", reached("WebSearch", { query: "jotai" }), "web:search");
is("Skill reaches its skill", reached("Skill", { skill: "ponytail" }), "skill:ponytail");
is("AskUserQuestion and ExitPlanMode reach the user", [reached("AskUserQuestion", {}), reached("ExitPlanMode", {})], ["user", "user"]);
is("TodoWrite and TaskCreate reach the task list", [reached("TodoWrite", {}), reached("TaskCreate", {})], ["tasks", "tasks"]);
is("Bash reaches nothing", reached("Bash", { command: "ls" }), undefined);
is("EnterPlanMode reaches the user", reached("EnterPlanMode", {}), "user");
is("TaskOutput and TaskStop with no task id reach Bash", [reached("TaskOutput", {}), reached("TaskStop", {})], ["tool:Bash", "tool:Bash"]);
is("LSP reads the file it queries", transcriptEvents({ ...use("l1", "LSP", { operation: "hover", filePath: "src/a.ts", line: 1, character: 1 }), cwd: "/repo" }, "main"), [
  { type: "read", from: "main", id: "l1", tool: "LSP", file: "/repo/src/a.ts" },
]);
const polled = applyEvents(empty, [
  { type: "tool", from: "main", id: "b1", name: "Bash", detail: "npm start" },
  { type: "tool", from: "main", id: "o1", name: "TaskOutput", detail: "", resource: { id: "tool:Bash", title: "Bash" } },
], 0);
is("TaskOutput flies on to the Bash card", polled.pulses.map((p) => p.edgeId), ["main->tool:Bash", "main->tool:TaskOutput", "tool:TaskOutput->tool:Bash"]);
is("the Bash card stays a tool and keeps its command", [columns(polled).tool.some((n) => n.id === "tool:Bash"), polled.nodes.find((n) => n.id === "tool:Bash")?.detail], [true, "npm start"]);
const asked = applyEvents(empty, [
  { type: "tool", from: "main", id: "q1", name: "AskUserQuestion", detail: "", resource: { id: "user", title: "You" } },
  { type: "result", from: "main", id: "q1" },
], 0);
is("a tool with a resource flies on to it and back", asked.pulses.map((p) => `${p.edgeId}${p.reverse ? " back" : ""} @${p.delay}`), [
  "main->tool:AskUserQuestion @0",
  "tool:AskUserQuestion->user @500",
  "tool:AskUserQuestion->user back @1000",
  "main->tool:AskUserQuestion back @1500",
]);
is("the resource is a files / resources card", columns(asked).file.map((n) => n.id), ["user"]);

// --- columns ---

const board = applyEvents(
  empty,
  [
    { type: "read", from: "main", id: "r1", tool: "Read", file: "/a/one.ts" },
    { type: "spawn", from: "main", id: "t1", title: "Scan", kind: "Explore" },
    { type: "write", from: "t1", id: "w1", tool: "Edit", file: "/a/two.ts" },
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
is("files newest first, keyed by tool + file", ids(cols.file), ["mcp:linear:list_issues", "mcp:bolt:graphUpsert", "tool:Edit:/a/two.ts", "tool:Read:/a/one.ts"]);
is("agents newest first", ids(cols.agent), ["t2", "t1"]);
is("tools and mcp servers share a column, newest first", ids(cols.tool), ["mcp:linear", "mcp:bolt", "tool:Edit", "tool:Read"]);
const again = columns(applyEvents(board, [{ type: "read", from: "t1", id: "r2", tool: "Read", file: "/a/one.ts" }], 0));
is("touching an old file moves it to the top", ids(again.file), ["tool:Read:/a/one.ts", "mcp:linear:list_issues", "mcp:bolt:graphUpsert", "tool:Edit:/a/two.ts"]);
const both = columns(applyEvents(board, [{ type: "write", from: "t1", id: "w2", tool: "Edit", file: "/a/one.ts" }], 0));
is("each tool + file pair is its own card", ids(both.file), ["tool:Edit:/a/one.ts", "mcp:linear:list_issues", "mcp:bolt:graphUpsert", "tool:Edit:/a/two.ts", "tool:Read:/a/one.ts"]);
const shell = applyEvents(
  board,
  [
    { type: "tool", from: "main", id: "b1", name: "Bash", detail: "List files" },
    { type: "tool", from: "t1", id: "b2", name: "Bash", detail: "Run tests" },
    { type: "result", from: "main", id: "b1" },
  ],
  0,
);
is("one Bash card for every Bash call, in tools", ids(columns(shell).tool).filter((id) => id.startsWith("tool:Bash")), ["tool:Bash"]);
is("the Bash card shows the latest call", shell.nodes.find((n) => n.id === "tool:Bash")?.detail, "Run tests");
is("a tool result pulses back", shell.pulses.at(-1)!.edgeId + (shell.pulses.at(-1)!.reverse ? " back" : ""), "main->tool:Bash back");
is("the agent that touched it moves up too", ids(again.agent), ["t1", "t2"]);
const back = columns(applyEvents(board, [{ type: "result", from: "t1", id: "m1" }], 0));
is("an mcp result moves its server up", ids(back.tool)[0], "mcp:bolt");
const seen = (cs: { id: string }[], t: typeof board) => new Map(cs.map((c) => [c.id, t.touched[c.id]]));
const onScreen = seen(cols.file, board);
is("a visible card touched again keeps its spot", ids(settle(onScreen, again.file, applyEvents(board, [{ type: "read", from: "t1", id: "r2", tool: "Read", file: "/a/one.ts" }], 0).touched, 4)), ids(cols.file));
is("a hidden card touched again jumps to the front", ids(settle(onScreen, again.file, applyEvents(board, [{ type: "read", from: "t1", id: "r2", tool: "Read", file: "/a/one.ts" }], 0).touched, 2)), ["tool:Read:/a/one.ts", "mcp:linear:list_issues", "mcp:bolt:graphUpsert", "tool:Edit:/a/two.ts"]);

// --- in use ---

const running = applyEvents(
  empty,
  [
    { type: "spawn", from: "main", id: "t1", title: "Scan", kind: "Explore" },
    { type: "tool", from: "main", id: "b1", name: "Bash", detail: "ls" },
    { type: "read", from: "t1", id: "r1", tool: "Read", file: "/a.ts" },
    { type: "mcp", from: "main", id: "m1", server: "bolt", tool: "graphRead" },
    { type: "result", from: "main", id: "m1" },
  ],
  0,
);
is("pending calls light the tool and its file, plus live agents", [...busy(running)].sort(), ["t1", "tool:Bash", "tool:Read", "tool:Read:/a.ts"]);
const answered = applyEvents(running, [{ type: "result", from: "t1", id: "r1" }], 0);
is("a result frees its card", busy(answered).has("tool:Read:/a.ts"), false);
const back2 = answered.pulses.slice(running.pulses.length).map((p) => `${p.edgeId}${p.reverse ? " back" : ""} @${p.delay}`);
is("a read's result comes back from the file, then on to the agent", back2, ["tool:Read->tool:Read:/a.ts back @0", "t1->tool:Read back @500"]);
const interrupted = applyEvents(running, [{ type: "turn", from: "main" }], 0);
is("a new turn drops that agent's pending calls only", [...busy(interrupted)].sort(), ["t1", "tool:Read", "tool:Read:/a.ts"]);
const finished = applyEvents(running, [{ type: "done", from: "t1" }], 0);
is("a finished agent and its calls go idle", [...busy(finished)].sort(), ["tool:Bash"]);

const wrote = applyEvents(
  empty,
  [
    { type: "write", from: "main", id: "w1", tool: "Edit", file: "/a.ts" },
    { type: "result", from: "main", id: "w1" },
  ],
  0,
);
is(
  "a write runs agent → Edit → file and back, and a result in the same batch waits for it",
  wrote.pulses.map((p) => `${p.edgeId}${p.reverse ? " back" : ""} @${p.delay}`),
  ["main->tool:Edit @0", "tool:Edit->tool:Edit:/a.ts @500", "tool:Edit->tool:Edit:/a.ts back @1000", "main->tool:Edit back @1500"],
);
const parallel = applyEvents(
  empty,
  [
    { type: "write", from: "main", id: "w1", tool: "Write", file: "/a.ts" },
    { type: "write", from: "main", id: "w2", tool: "Write", file: "/b.ts" },
  ],
  0,
);
const gap = parallel.pulses.filter((p) => p.edgeId === "main->tool:Write").map((p) => p.delay);
is("parallel planes from one card trail by a random gap", gap[0] === 0 && gap[1] >= PULSE_MS * 0.15 && gap[1] <= PULSE_MS * 0.5, true);

const talked = applyEvents(board, [{ type: "say", from: "t1", text: "Now the store." }], 0);
is("say sets the card's text", talked.nodes.find((n) => n.id === "t1")?.said, "Now the store.");
is("say moves the agent to the top", ids(columns(talked).agent)[0], "t1");
is("say flies from the agent back to its parent", talked.pulses.slice(board.pulses.length).map((p) => `${p.edgeId} ${p.reverse}`), ["main->t1 true"]);
is("main saying something flies nothing", applyEvents(board, [{ type: "say", from: "main", text: "ok" }], 0).pulses.length, board.pulses.length);
const prompted = applyEvents(running, [{ type: "turn", from: "main" }], 0);
is("a new turn flies nothing", prompted.pulses.length, running.pulses.length);
const messaged = applyEvents(board, [{ type: "message", from: "main", id: "s1", to: "t1" }, { type: "result", from: "main", id: "s1" }], 0);
is("a SendMessage result flies back to main", messaged.pulses.slice(board.pulses.length).map((p) => `${p.edgeId} ${p.reverse}`), ["main->t1 false", "main->t1 true"]);

is("a file card shows its last two folders", shortDir("/Users/me/repo/src/stores/a.ts"), "src/stores");
is("a shallow file shows what it has", shortDir("/a.ts"), "");

const stamped = transcriptEvents({ ...use("s1", "Bash", { command: "ls" }), timestamp: "2026-10-20T17:00:00.000Z" }, "main");
is("an event carries its record's time", stamped[0].at, Date.parse("2026-10-20T17:00:00.000Z"));
const aged = applyEvents(empty, stamped, Date.parse("2026-10-20T17:05:00.000Z"));
is("a card's time is when it happened, not when it was replayed", aged.seenAt["tool:Bash:ls"], Date.parse("2026-10-20T17:00:00.000Z"));
is("an event without a time falls back to now", applyEvents(empty, [{ type: "tool", from: "main", id: "x", name: "Bash", detail: "" }], 42).seenAt["tool:Bash"], 42);

// --- files a shell command writes ---

const cwd = "/repo";
is("sed -i writes its files", shellWrites("sed -i '' 's/a/b/' src/x.ts lib/y.js", cwd), ["/repo/src/x.ts", "/repo/lib/y.js"]);
is("a redirect writes its target", shellWrites("echo hi > out.txt 2>&1", cwd), ["/repo/out.txt"]);
is("appending and tee write too", shellWrites("echo a >> log.md | tee -a /tmp/t.txt", cwd), ["/repo/log.md", "/tmp/t.txt"]);
is("stderr to stdout and /dev/null are not files", shellWrites("npx tsc -p . 2>&1 | tail -3 > /dev/null", cwd), []);
is("reading commands write nothing", shellWrites("grep -c foo src/a.ts && cat src/b.ts | head", cwd), []);
is("cat > file <<EOF writes the file, not the JSX inside", shellWrites("cat > notes.md <<'EOF'\n<div> a > b.ts\nEOF", cwd), ["/repo/notes.md"]);
is(
  "a Python here-doc that opens for writing writes its path literals",
  shellWrites(`python3 - <<'EOF'\np="src/a.ts"\ns=open(p).read()\nopen(p,"w").write(s.replace("x", "<b>y</b>"))\nEOF`, cwd),
  ["/repo/src/a.ts"],
);
is("a Python here-doc that only reads writes nothing", shellWrites(`python3 - <<'EOF'\nprint(open("src/a.ts").read())\nEOF`, cwd), []);
is("~ is home", shellWrites("echo x > ~/n.txt", cwd)[0].endsWith("/n.txt") && !shellWrites("echo x > ~/n.txt", cwd)[0].startsWith("/repo"), true);

const bashRec = { ...use("b9", "Bash", { command: "sed -i '' 's/a/b/' src/x.ts" }), cwd };
is("a Bash call that writes is a tool, then a shell write", transcriptEvents(bashRec, "main"), [
  { type: "tool", from: "main", id: "b9", name: "Bash", detail: "sed -i '' 's/a/b/' src/x.ts", program: "sed" },
  { type: "write", from: "main", id: "b9", tool: "Bash", file: "/repo/src/x.ts", shell: true },
]);
const shelled = applyEvents(empty, transcriptEvents(bashRec, "main") as TranscriptEvent[], 0);
is("the shell write's file hangs off the Bash card", shelled.edges.map((e) => e.id), ["main->tool:Bash:sed", "tool:Bash:sed->tool:Bash:/repo/src/x.ts"]);
is("the Bash card keeps its command", shelled.nodes.find((n) => n.id === "tool:Bash:sed")?.detail, "sed -i '' 's/a/b/' src/x.ts");
is("planes: agent → Bash, then Bash → file", shelled.pulses.map((p) => `${p.edgeId} @${p.delay}`), ["main->tool:Bash:sed @0", "tool:Bash:sed->tool:Bash:/repo/src/x.ts @500"]);
const shellDone = applyEvents(shelled, [{ type: "result", from: "main", id: "b9" }], 0);
is("its result frees the Bash card and the file", busy(shellDone).size, 0);
const twoRec = { ...use("b8", "Bash", { command: "echo a > x.ts && echo b > y.ts" }), cwd };
const two = applyEvents(empty, transcriptEvents(twoRec, "main") as TranscriptEvent[], 0);
is("two shell writes keep both files busy", [...busy(two)].sort(), ["tool:Bash:/repo/x.ts", "tool:Bash:/repo/y.ts", "tool:Bash:echo"]);
const twoDone = applyEvents(two, [{ type: "result", from: "main", id: "b8" }], 0);
is("both files fly back, then Bash to the agent", twoDone.pulses.slice(two.pulses.length).map((p) => `${p.edgeId} @${p.delay}`), [
  "tool:Bash:echo->tool:Bash:/repo/x.ts @0",
  "tool:Bash:echo->tool:Bash:/repo/y.ts @0",
  "main->tool:Bash:echo @500",
]);

is("a shell command's program skips cd, VAR= and npx", [
  shellProgram("git status"),
  shellProgram("cd pkg && cat b.ts"),
  shellProgram("FOO=1 npx -y tsc -p ."),
  shellProgram("/usr/bin/git log"),
  shellProgram("(cd x && make)"),
  shellProgram("cd x"),
], ["git", "cat", "tsc", "git", "make", null]);
const twoPrograms = applyEvents(empty, [
  { type: "tool", from: "main", id: "p1", name: "Bash", detail: "git status", program: "git" },
  { type: "tool", from: "main", id: "p2", name: "Bash", detail: "npx tsc", program: "tsc" },
], 0);
is("each program gets its own card", columns(twoPrograms).tool.map((n) => n.title), ["tsc", "git"]);
const latest = applyEvents(twoPrograms, [{ type: "tool", from: "main", id: "o2", name: "TaskOutput", detail: "", resource: { id: "tool:Bash", title: "Bash" } }], 0);
is("TaskOutput reaches the shell card used last", latest.calls.o2.files, ["tool:TaskOutput->tool:Bash:tsc"]);

// --- files and folders a shell command names ---

const repo = mkdtempSync(join(tmpdir(), "shell-"));
mkdirSync(join(repo, "pkg", "src"), { recursive: true });
writeFileSync(join(repo, "a.ts"), "");
writeFileSync(join(repo, "pkg", "b.ts"), "");
is("cat, grep and ls name their file and folder", shellPaths("cat a.ts && grep -rn 'x|y' pkg/src | head -3 && ls pkg", repo), [
  join(repo, "a.ts"),
  join(repo, "pkg/src"),
  join(repo, "pkg"),
]);
is("cd moves later paths and is shown itself", shellPaths("cd pkg && cat b.ts", repo), [join(repo, "pkg"), join(repo, "pkg/b.ts")]);
is("paths that don't exist, flags, the cwd and 2>&1 are skipped", shellPaths("npx tsc -p . 2>&1 nope.ts", repo), []);
is("a written file is a write, not a read too", shellPaths("cat a.ts > pkg/b.ts", repo), [join(repo, "a.ts")]);
is("< reads its file", shellPaths("wc -l < a.ts", repo), [join(repo, "a.ts")]);

const readRec = { ...use("r1", "Bash", { command: "cd pkg && cat b.ts" }), cwd: repo };
const readEvents = transcriptEvents(readRec, "main") as TranscriptEvent[];
is("a Bash call that reads is a tool, then a shell read per path", readEvents.slice(1).map((e) => `${e.type}:${(e as { file: string }).file}`), [
  `read:${join(repo, "pkg")}`,
  `read:${join(repo, "pkg/b.ts")}`,
]);
const grepEvents = transcriptEvents({ ...use("g1", "Grep", { pattern: "x", path: "pkg" }), cwd: repo }, "main") as TranscriptEvent[];
is("a Grep is a tool, then a read of the folder it searched", grepEvents.map((e) => e.type), ["tool", "read"]);
is("Grep flies on to its folder", applyEvents(empty, grepEvents, 0).pulses.map((p) => p.edgeId), ["main->tool:Grep", `tool:Grep->tool:Grep:${join(repo, "pkg")}`]);
const globEvents = transcriptEvents({ ...use("g2", "Glob", { pattern: "*.ts" }), cwd: repo }, "main") as TranscriptEvent[];
is("a Glob with no path searches the cwd", (globEvents[1] as { file: string }).file, repo);
is("a missing search path flies nowhere", transcriptEvents({ ...use("g3", "Grep", { pattern: "x", path: "nope" }), cwd: repo }, "main").length, 1);
const reading = applyEvents(empty, readEvents, 0);
is("read paths hang off the Bash card", reading.edges.length, 3);
is("a plane leaves Bash for each read path", reading.pulses.map((p) => p.edgeId), [
  "main->tool:Bash:cat",
  `tool:Bash:cat->tool:Bash:${join(repo, "pkg")}`,
  `tool:Bash:cat->tool:Bash:${join(repo, "pkg/b.ts")}`,
]);
is("the second leaves Bash after the first", reading.pulses[2].delay > reading.pulses[1].delay, true);
const readDone = applyEvents(reading, [{ type: "result", from: "main", id: "r1" }], 0);
is("its result flies back from every path, then to the agent", readDone.pulses.slice(reading.pulses.length).map((p) => `${p.edgeId} ${p.reverse}`), [
  `tool:Bash:cat->tool:Bash:${join(repo, "pkg")} true`,
  `tool:Bash:cat->tool:Bash:${join(repo, "pkg/b.ts")} true`,
  "main->tool:Bash:cat true",
]);
is("its result frees the Bash card and its paths", busy(readDone).size, 0);

const wt = applyEvents(empty, [
  { type: "branch", from: "t1", cwd: "/r/.claude/worktrees/agent-a1", branch: "worktree-agent-a1" },
  { type: "branch", from: "t1", cwd: "/r/.claude/worktrees/agent-a1", branch: "fix-login" },
], 0);
is("a branch rides on its agent's card, renamed in place", wt.nodes.find((n) => n.id === "t1")?.branch, "fix-login");
is("a branch adds no card", columns(wt).file.length, 0);

// --- tailing the files ---

const dir = mkdtempSync(join(tmpdir(), "transcript-"));
const file = join(dir, "s.jsonl");
const sub = join(dir, "s", "subagents");
mkdirSync(sub, { recursive: true });
const session = join(dir, "session");
mkdirSync(join(session, ".git"), { recursive: true });
mkdirSync(join(session, "src"));
writeFileSync(join(session, ".git", "HEAD"), "ref: refs/heads/main\n");
writeFileSync(
  file,
  [
    { ...use("t1", "Agent", { description: "Scan", subagent_type: "Explore" }), cwd: join(session, "src"), gitBranch: "main" },
    { ...said("ok"), cwd: join(session, "src"), gitBranch: "fix" },
  ].map((r) => JSON.stringify(r) + "\n").join(""),
);
writeFileSync(join(sub, "agent-a1.meta.json"), JSON.stringify({ toolUseId: "t1" }));
writeFileSync(join(sub, "agent-a1.jsonl"), JSON.stringify({ ...use("u1", "Read", { file_path: "/r.ts" }), cwd: "/r/wt", gitBranch: "fix" }) + "\n");

const batches: { events: TranscriptEvent[]; replay: boolean }[] = [];
const stop = tailTranscript(file, (events: TranscriptEvent[], replay: boolean) => batches.push({ events, replay }));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await wait(200);
  writeFileSync(join(session, ".git", "HEAD"), "ref: refs/heads/feature\n");
  // Half a line first: nothing until the newline lands.
  const line = JSON.stringify(use("u2", "Write", { file_path: "/w.ts" }));
  appendFileSync(join(sub, "agent-a1.jsonl"), line.slice(0, 20));
  await wait(600);
  appendFileSync(join(sub, "agent-a1.jsonl"), line.slice(20) + "\n");
  await wait(600);
  stop();

  is("first batch is the replay", batches[0]?.replay, true);
  is("replay has the spawn then the subagent read", batches[0]?.events.map((e) => `${e.type}:${e.from}`), ["spawn:main", "say:main", "branch:main", "read:t1", "branch:t1"]);
  is("the session's branch is its HEAD, not a branch leaked into its records", batches[0]?.events.filter((e) => e.type === "branch").map((e) => e.type === "branch" && e.branch), ["main", "fix"]);
  is("a checkout in the session is a new branch", batches[1]?.events, [{ type: "branch", from: "main", cwd: join(session, "src"), branch: "feature" }]);
  is("a split line arrives once, whole", batches.slice(2).map((b) => b.events), [[{ type: "write", from: "t1", id: "u2", tool: "Write", file: "/w.ts" }]]);
  is("later batches are live", batches[1]?.replay, false);

  is("7 cards -> 2/3/2", diamondRows(7, 10, 3), [2, 3, 2]);
  is("8 cards -> 3/3/2", diamondRows(8, 10, 3), [3, 3, 2]);
  is("narrow row caps width", diamondRows(7, 2, 3), [2, 2, 2]);
  is("1 card", diamondRows(1, 10, 3), [1]);

  {
    const one = (call: string) =>
      applyEvents(empty, [
        { type: "spawn", from: "main", id: "t1", title: "Scan", kind: "Explore" },
        { type: "read", from: "t1", id: call, tool: "Read", file: "/shared.ts" },
      ], 0);
    const m = mergeTranscripts({ a: one("ra"), b: one("rb") }, { a: "backend", b: "web" });
    const ids = m.nodes.map((n) => n.id);
    is("merged ids are unique", new Set(ids).size, ids.length);
    is("each terminal is an agent card", m.nodes.filter((n) => n.kind === "claude").map((n) => `${n.id}:${n.title}`), ["a/main:backend", "b/main:web"]);
    is("agents are prefixed by terminal", ids.filter((id) => id.endsWith("/t1")), ["a/t1", "b/t1"]);
    is("a file both sessions read is one card", ids.filter((id) => id.endsWith("/shared.ts")).length, 1);
    is("calls follow the prefix", m.calls.ra?.edge, "a/t1->tool:Read");
    is("every edge end is a card", m.edges.every((e) => ids.includes(e.from) && ids.includes(e.to)), true);
  }

  {
    const result = (id: string, is_error?: boolean) =>
      transcriptEvents({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error }] } }, "main");
    const calls = ["c1", "c2", "c3", "c4"].flatMap((id) => transcriptEvents(use(id, "Read", { file_path: `/${id}.ts` }), "main"));
    const ok = applyEvents(empty, [...calls, ...result("c1"), ...result("c2"), ...result("c3"), ...result("nope")], 0);
    is("good results build the combo, unknown ids don't", ok.combo, 3);
    is("an error resets the combo", applyEvents(ok, result("c4", true), 0).combo, 0);
  }

  {
    const hook = { type: "attachment", attachment: { type: "hook_success", hookName: "PostToolUse:Edit" } };
    const pr = { type: "pr-link", prNumber: 803, prUrl: "https://github.com/o/r/pull/803", prRepository: "o/r" };
    const memory = { type: "attachment", attachment: { type: "instructions", files: [{ path: "/a/CLAUDE.md" }, { path: "/b/CLAUDE.md" }] } };
    const t = applyEvents(empty, [hook, hook, pr, memory].flatMap((r) => transcriptEvents(r, "main")), 0);
    is("chips are one per kind with a count", t.chips.map((c) => `${c.kind}:${c.title}:${c.count}`), ["hook:PostToolUse:Edit:2", "pr:#803:1", "memory:CLAUDE.md:2"]);
    is("a pr chip links to the pr", t.chips[1].url, "https://github.com/o/r/pull/803");
  }

  console.log(failed === 0 ? "PASS" : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
