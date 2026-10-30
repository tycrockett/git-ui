// npx esbuild src/stores/fleetStore.check.ts --bundle --platform=node --banner:js="globalThis.window={};" --outfile=/tmp/fleet.cjs && node /tmp/fleet.cjs
import { createStore } from "jotai";
import { settingsAtom } from "./directoryStore";
import { columnsStateAtom, workspacesAtom, type TermInfo } from "./editorStore";
import { expandBoardRefs, fleetBriefing, freshReplies, splitSteps, hubMembersAtom, hubTargetsAtom, memberForCwd, parsePost, shouldFork } from "./fleetStore";

const info = (o: Partial<TermInfo>): TermInfo => ({
  status: "idle",
  label: "",
  needsInput: false,
  claudePid: null,
  claudeSessionId: null,
  lastOutputAt: 0,
  ...o,
});

let failed = 0;
const is = (what: string, got: unknown, want: unknown) => {
  if (got !== want) {
    console.error(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    failed += 1;
  }
};

// --- who is addressable ---

const store = createStore();
store.set(settingsAtom, {
  directory: "/src/backend",
  home: "/home",
  groups: ["launch"],
  tabs: [
    { name: "backend", path: "/src/backend" },
    { name: "07-pending-and-resume", path: "/wt/07-pending-and-resume", group: "launch" },
    { name: "member-portal", path: "/src/member-portal", group: "launch" },
  ],
} as never);
const term = (id: string, cwd: string, sessionId: string) =>
  ({ id, mode: "terminal", filePath: cwd, terminalSessionId: sessionId, content: "", language: "", isDirty: false, diff: null });
const cols = (tabs: unknown[]) => ({ groups: [{ id: `g${tabs.length}`, activeIndex: 0, tabs }], activeGroupId: `g${tabs.length}` });

// Only the active directory's columns are live; every other workspace is a parked snapshot.
store.set(columnsStateAtom, cols([term("t1", "/src/backend", "be"), term("t3", "/src/backend", "be2")]) as never);
store.set(workspacesAtom, {
  "/wt/07-pending-and-resume": cols([term("t2", "/wt/07-pending-and-resume", "wt")]),
} as never);

const members = store.get(hubMembersAtom);
const targets = store.get(hubTargetsAtom);
const handle = (h: string) => members.find((m) => m.handle === h);
const target = (h: string) => targets.find((t) => t.handle === h);

// A worktree answers to its own name: getRepoName would call it "backend" like the main repo.
is("the worktree is its own member", handle("07-pending-and-resume")?.cwd, "/wt/07-pending-and-resume");
is("...but never a live session", handle("07-pending-and-resume")?.sessionId, null);
// A workspace with nothing running is still addressable -- it gets asked headlessly.
is("a workspace with no terminal still joins", handle("member-portal")?.sessionId, null);
// A tab, each of its terminals, and every group.
is("the tab itself is addressable", target("backend")?.kind, "workspace");
is("so is a terminal inside it", target("backend/1")?.members[0].sessionId, "be");
// Numbering is tab order, so a handle keeps pointing at the same session.
is("...numbered in tab order, not recency", target("backend/2")?.members[0].sessionId, "be2");
// Addressing the tab means a new terminal; an existing one is reached only by its own handle.
is("the tab never resolves to a live terminal", target("backend")?.members[0].sessionId, null);
is("a lone terminal still gets its own handle", target("07-pending-and-resume/1")?.members[0].sessionId, "wt");
is("the group is addressable", target("launch")?.kind, "group");
is("...and fans out to its tabs", target("launch")?.members.length, 2);

// --- addressee vs referent ---

const hs = members.map((m) => m.handle);
const post = parsePost("@07-pending-and-resume ask the @backend if it has a staging env", hs);

is("the leading @ addresses", post.to, "07-pending-and-resume");
// The hub consults this one itself rather than leaving a name the addressee cannot reach.
is("a later @ is a reference", post.refs.join(), "backend");
is("the address is stripped, the reference is not", post.body, "ask the @backend if it has a staging env");

is("no leading @ addresses nobody", parsePost("who has port 3001", hs).to, null);
is("an unknown handle is prose", parsePost("@nobody hello", hs).to, null);
is("...and stays in the body", parsePost("@nobody hello", hs).body, "@nobody hello");
is("the addressee is not also its own reference", parsePost("@backend fix @backend", hs).refs.length, 0);
const multi = parsePost("@backend @07-pending-and-resume c", hs);
is("every leading @ addresses", multi.tos.join(), "backend,07-pending-and-resume");
is("...and all are stripped", multi.body, "c");
is("...and none is a reference", multi.refs.length, 0);

// --- what comes back ---

const turn = (role: string, text: string) => ({ role, text });

// Asked just now, the window still holds turns from before the question.
const atAsk = freshReplies([turn("assistant", "old news"), turn("user", "what do you need?")], undefined);
is("being asked appends nothing", atAsk.replies.length, 0);
is("...it only anchors", atAsk.anchor, "what do you need?");

const answered = freshReplies(
  [turn("assistant", "old news"), turn("user", "what do you need?"), turn("assistant", "the mutation shape")],
  "what do you need?",
);
is("the answer after the anchor comes back", answered.replies.join(), "the mutation shape");

// The poll runs every 1.5s; the same window must not say it twice.
is(
  "polling again repeats nothing",
  freshReplies([turn("user", "q"), turn("assistant", "a")], "a").replies.length,
  0,
);
// Our own line is not an answer.
is("a user turn is not a reply", freshReplies([turn("assistant", "a"), turn("user", "b")], "a").replies.length, 0);
is("...but still moves the anchor", freshReplies([turn("assistant", "a"), turn("user", "b")], "a").anchor, "b");
// An anchor aged out of the 8-turn window falls back to the newest, never the backlog.
is("a lost anchor takes only the last", freshReplies([turn("assistant", "a"), turn("assistant", "b")], "gone").replies.join(), "b");

// --- the briefing ---

// Named references are reachable, so the addressee asks for itself, as often as it needs.
const brief = fleetBriefing("member-portal", ["backend"], "/src/member-portal");
is("the briefing names the tool", brief.includes("askFleet"), true);
is("...the caller's own handle", brief.includes("@member-portal"), true);
is("...who it can reach", brief.includes("@backend"), true);
is("...and the cwd the tool demands", brief.includes("/src/member-portal"), true);
// Typed into a pty and followed by Enter, so a newline would submit half of it.
is("the briefing is one line", brief.includes("\n"), false);
// No reference means no errand: a plain post goes as typed.
is("nothing to reach, nothing appended", fleetBriefing("backend", [], "/src/backend"), "");

// --- when a hop forks ---

// Forking replays a transcript and drags in whatever that session was arguing about.
is("the addressee forks, it was named", shouldFork(info({ claudePid: 1, status: "idle" }), "addressee"), true);
is("a consulted idle session answers fresh", shouldFork(info({ claudePid: 1, status: "idle" }), "consulted"), false);
// Mid-task, the question is probably about what it is doing right now.
is("a consulted working session forks", shouldFork(info({ claudePid: 1, status: "working" }), "consulted"), true);
is("a consulted streaming session forks", shouldFork(info({ claudePid: 1, status: "claude" }), "consulted"), true);
// A plain shell has no transcript to resume at all.
is("no claude means no fork", shouldFork(info({ claudePid: null, status: "working" }), "addressee"), false);
is("no terminal means no fork", shouldFork(undefined, "addressee"), false);

// --- who is calling ---

// An MCP connection carries no caller identity, so a child names its own cwd.
is("an exact cwd resolves", memberForCwd(targets, "/src/backend")?.handle, "backend");
// A claude started in a subdirectory is still that workspace's terminal.
is("a subdirectory resolves to its workspace", memberForCwd(targets, "/src/backend/api/v2")?.handle, "backend");
is("the worktree does not answer for the main repo", memberForCwd(targets, "/wt/07-pending-and-resume")?.handle, "07-pending-and-resume");
// A prefix that is not a path boundary is a different directory entirely.
is("a sibling with a shared prefix does not match", memberForCwd(targets, "/src/backend-old"), null);
// A terminal is never the answer: a directory cannot say which of its sessions is calling.
is("identity resolves to the workspace, not a terminal", memberForCwd(targets, "/src/backend")?.handle, "backend");
is("a trailing slash is the same directory", memberForCwd(targets, "/src/backend/")?.handle, "backend");
is("an unknown directory is nobody", memberForCwd(targets, "/tmp/scratch"), null);

// --- @board refs and && steps ---

const thread = [
  { id: "1", kind: "say", from: "be2", text: "backend note" },
  { id: "2", kind: "say", from: "wt", text: "@07-pending-and-resume: handoff" },
  { id: "3", kind: "say", from: "me", text: "@backend read @board:latest" },
] as never;
const note = (t: string) => `\n\n[board note]\n${t}\n[/board note]\n\n`;
is("latest skips my own post", expandBoardRefs("@board:latest", thread, targets), note("@07-pending-and-resume: handoff"));
is("a handle matches by session", expandBoardRefs("@board:backend", thread, targets), note("backend note"));
is("a handle matches by askFleet prefix", expandBoardRefs("@board:07-pending-and-resume", [thread[1]] as never, []), note("@07-pending-and-resume: handoff"));
is("an unknown ref stays literal", expandBoardRefs("@board:nobody", thread, targets), "@board:nobody");
is("&& splits and unquotes", JSON.stringify(splitSteps('"c" && "fix the bug"')), JSON.stringify(["c", "fix the bug"]));
is("no && is one step", splitSteps("just a prompt").length, 1);

// Two terminals sharing a name would share a handle, and @ would only ever reach the first.
const dup = createStore();
dup.set(settingsAtom, { directory: "/src/api", tabs: [{ name: "api", path: "/src/api" }] } as never);
dup.set(columnsStateAtom, cols([{ ...term("a", "/src/api", "s1"), terminalName: "claude" }, { ...term("b", "/src/api", "s2"), terminalName: "claude" }]) as never);
const dupHandles = dup.get(hubTargetsAtom).filter((t) => t.kind === "terminal").map((t) => t.handle);
is("same-named terminals get distinct handles", JSON.stringify(dupHandles), JSON.stringify(["api/claude", "api/2"]));

console.log(failed === 0 ? "PASS" : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
