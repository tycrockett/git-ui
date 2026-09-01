// The store reaches editorStore, which reads window.env at module scope, hence the banner:
// npx esbuild src/stores/flowStore.check.ts --bundle --platform=node --format=esm --banner:js='globalThis.window={env:{},store:{write:async()=>{}}};globalThis.document={documentElement:{toggleAttribute(){}}};' --outfile=/tmp/c.mjs && node /tmp/c.mjs
import assert from "node:assert/strict";
import { createStore, getDefaultStore } from "jotai";
import { columnsStateAtom, focusedTerminalAtom, terminalStatusAtom } from "./editorStore";
import {
  toRepoRelative,
  buildFlow,
  applyFlowAtom,
  patchFlowAtom,
  flowBySessionAtom,
  activeSessionAtom,
  liveSessionsAtom,
  pinnedSessionAtom,
  hostTerminalAtom,
  viewportAtom,
  stepChange,
  draftAtom,
  isDraftingAtom,
  addDraftStepAtom,
  patchDraftStepAtom,
  removeDraftStepAtom,
  setDraftEdgesAtom,
  toggleDraftEdgeAtom,
  displayEdgesAtom,
  hasWiringChangesAtom,
  setStepPromptAtom,
  stepPromptsAtom,
  discardDraftAtom,
  draftBlockedReasonAtom,
  openStepFileAtom,
  redrawingAtom,
  redrawFlowAtom,
  flowErrorAtom,
  loadFlowAtom,
  highlightAtom,
  highlightedIdsAtom,
  highlightNoteAtom,
  stepStatusAtom,
  setStepStatusAtom,
  stepPhaseAtom,
  selectNodesAtom,
  selectedNodeIdsAtom,
  flowAtom,
  flowDirectoryAtom,
  browsedSessionAtom,
  isBrowsingAtom,
  displayedSessionIdAtom,
  storedFlowsAtom,
  openStoredFlowAtom,
  deleteFlowRecordAtom,
  askAboutStepsAtom,
  viewedStepsAtom,
  toggleViewedAtom,
  flushFlowSave,
} from "./flowStore";

const DIR = "/Users/me/repo";

assert.equal(toRepoRelative(`${DIR}/src/a.ts`, DIR), "src/a.ts");
assert.equal(toRepoRelative(`file://${DIR}/src/a.ts`, DIR), "src/a.ts");
assert.equal(toRepoRelative("./src/a.ts", DIR), "src/a.ts");
assert.equal(toRepoRelative("src/a.ts", DIR), "src/a.ts");
assert.equal(toRepoRelative("  src/a.ts  ", DIR), "src/a.ts");
assert.equal(toRepoRelative("/elsewhere/x.ts", DIR), "/elsewhere/x.ts");
assert.equal(toRepoRelative(`${DIR}-other/x.ts`, DIR), `${DIR}-other/x.ts`);

const pairs = (f: ReturnType<typeof buildFlow>) =>
  f.edges.map((e) => `${e.source}>${e.target}`).sort();

// Array order is the spine.
const linear = buildFlow(
  [{ label: "One" }, { label: "Two" }, { label: "Three" }],
  DIR,
);
assert.deepEqual(linear.steps.map((s) => s.id), ["step-1", "step-2", "step-3"]);
assert.deepEqual(pairs(linear), ["step-1>step-2", "step-2>step-3"]);

// `next` replaces the spine edge, so a fork does not also fall through.
const forked = buildFlow(
  [
    { id: "check", label: "Check cache", next: ["hit", "miss"] },
    { id: "hit", label: "Serve cached", next: [] },
    { id: "miss", label: "Fetch" },
    { id: "done", label: "Respond" },
  ],
  DIR,
);
assert.deepEqual(pairs(forked), ["check>hit", "check>miss", "miss>done"]);

// Edges to unknown ids are dropped; self-edges and duplicates never appear.
const bogus = buildFlow(
  [
    { id: "a", label: "A", next: ["nope", "a", "b", "b"] },
    { id: "b", label: "B", next: [] },
  ],
  DIR,
);
assert.deepEqual(pairs(bogus), ["a>b"]);

// Unlabelled and duplicate-id steps are dropped, and the spine closes over the gap.
const messy = buildFlow(
  [{ id: "a", label: "A" }, { label: "  " }, { id: "a", label: "Dupe" }, { id: "b", label: "B" }],
  DIR,
);
assert.deepEqual(messy.steps.map((s) => s.id), ["a", "b"]);
assert.deepEqual(pairs(messy), ["a>b"]);

// Files are normalised and non-strings dropped; summary is trimmed to undefined.
const withFiles = buildFlow(
  [{ label: "Step", summary: "   ", files: [`${DIR}/src/a.ts`, "./src/b.ts", 7 as any, ""] }],
  DIR,
);
assert.deepEqual(withFiles.steps[0].files, ["src/a.ts", "src/b.ts"]);
assert.equal(withFiles.steps[0].summary, undefined);

// Everything a card and its sidebar draw, all trimmed, with blanks and
// non-strings dropped. An empty list stores as absent so flow.json never fills
// with empty arrays. Nothing is capped here -- the card does that, so a verbose
// step keeps every word for the sidebar.
const rich = buildFlow(
  [
    {
      label: "Submit pending ports",
      tags: ["  CRON \u00b7 EVERY 6 MIN  ", "", 7 as any, "API \u00b7 T-MOBILE"],
      summary: "  Sends every port that is ready.  ",
      highlights: ["  Existing carrier orders are reused.  "],
      anchors: ["submitTMobilePorts()", "  port_submitter.dart:182"],
      facts: ["  Loads: pending ports  ", "", 7 as any, "Writes: port.status"],
    },
    { label: "Bare", tags: ["   "], highlights: [], facts: [], anchors: ["", "  "] },
  ],
  DIR,
);
assert.deepEqual(rich.steps[0].tags, ["CRON \u00b7 EVERY 6 MIN", "API \u00b7 T-MOBILE"]);
assert.equal(rich.steps[0].summary, "Sends every port that is ready.");
assert.deepEqual(rich.steps[0].highlights, ["Existing carrier orders are reused."]);
assert.deepEqual(rich.steps[0].anchors, ["submitTMobilePorts()", "port_submitter.dart:182"]);
assert.deepEqual(rich.steps[0].facts, ["Loads: pending ports", "Writes: port.status"]);
assert.equal(rich.steps[1].tags, undefined);
assert.equal(rich.steps[1].highlights, undefined);
assert.equal(rich.steps[1].facts, undefined);
assert.equal(rich.steps[1].anchors, undefined);

// A single step is a valid flow with no edges.
assert.deepEqual(pairs(buildFlow([{ label: "Only" }], DIR)), []);
assert.deepEqual(buildFlow([], DIR).steps, []);

// ---- the session on screen ----

const SESSION: ClaudeSession = {
  pid: 7,
  sessionId: "sess-1",
  cwd: DIR,
  status: "idle",
  label: "Drawing the flow",
  mtimeMs: 0,
};
const OTHER: ClaudeSession = { ...SESSION, pid: 8, sessionId: "sess-2", label: "Elsewhere" };

// A store with SESSION running in a focused Bolt terminal, which is the only way
// a session ends up on screen.
function focused(session: ClaudeSession = SESSION) {
  const st = createStore();
  st.set(liveSessionsAtom, [session, OTHER]);
  st.set(focusedTerminalAtom, "term-1");
  st.set(terminalStatusAtom, {
    "term-1": { status: "idle", label: "", needsInput: false, claudePid: session.pid },
  });
  return st;
}

const active = focused();
assert.equal(active.get(activeSessionAtom)?.sessionId, "sess-1");
assert.deepEqual(active.get(hostTerminalAtom), { sessionId: "term-1", busy: false });

// Focus wins over a hand-picked session: clicking into a terminal is the louder
// gesture, and the pin only exists for claudes Bolt is not hosting.
active.set(pinnedSessionAtom, "sess-2");
assert.equal(active.get(activeSessionAtom)?.sessionId, "sess-1");

// With no terminal focused the pin is what is left, and it has no host terminal.
const pinned = createStore();
pinned.set(liveSessionsAtom, [SESSION, OTHER]);
pinned.set(pinnedSessionAtom, "sess-2");
assert.equal(pinned.get(activeSessionAtom)?.sessionId, "sess-2");
assert.equal(pinned.get(hostTerminalAtom), null);

// A terminal running no claude, and a pin naming a session that has since died,
// both leave nothing on screen.
const quiet = createStore();
quiet.set(liveSessionsAtom, [SESSION]);
quiet.set(focusedTerminalAtom, "term-1");
quiet.set(terminalStatusAtom, {
  "term-1": { status: "idle", label: "", needsInput: false, claudePid: null },
});
quiet.set(pinnedSessionAtom, "sess-gone");
assert.equal(quiet.get(activeSessionAtom), null);

// ---- applyFlowAtom ----

// Flows are keyed by the session that drew them, not by the one being watched.
const store = createStore();
assert.equal(
  store.set(applyFlowAtom, { sessionId: "s-a", directory: "/a", steps: [{ label: "One" }, { label: "Two" }] }),
  2,
);
assert.equal(store.set(applyFlowAtom, { sessionId: "s-b", directory: "/b", steps: [{ label: "Only" }] }), 1);
const bySession = store.get(flowBySessionAtom);
assert.deepEqual(Object.keys(bySession).sort(), ["s-a", "s-b"]);
assert.equal(bySession["s-a"].flow?.steps.length, 2);
assert.equal(bySession["s-a"].directory, "/a");
assert.equal(bySession["s-b"].flow?.steps.length, 1);

// A second call replaces that session's flow and leaves the other alone.
store.set(applyFlowAtom, { sessionId: "s-a", directory: "/a", steps: [{ label: "Replaced" }] });
assert.equal(store.get(flowBySessionAtom)["s-a"].flow?.steps[0].label, "Replaced");
assert.equal(store.get(flowBySessionAtom)["s-b"].flow?.steps.length, 1);

// No session means no write -- never let a flow land under "".
assert.equal(store.set(applyFlowAtom, { sessionId: "", directory: "/a", steps: [{ label: "Nope" }] }), 0);
assert.deepEqual(Object.keys(store.get(flowBySessionAtom)).sort(), ["s-a", "s-b"]);

// Every step unusable clears that session's flow rather than saving an empty one.
store.set(applyFlowAtom, { sessionId: "s-b", directory: "/b", steps: [{ summary: "no label" }] });
assert.equal(store.get(flowBySessionAtom)["s-b"].flow, null);

// Pan/zoom and dragged nodes survive a redraw of the same steps...
store.set(applyFlowAtom, {
  sessionId: "s-c",
  directory: "/c",
  steps: [{ id: "x", label: "X" }, { id: "y", label: "Y" }],
});
store.set(flowBySessionAtom, {
  ...store.get(flowBySessionAtom),
  "s-c": {
    ...store.get(flowBySessionAtom)["s-c"],
    viewport: { x: 10, y: 20, zoom: 1.5 },
    positions: { x: { x: 5, y: 6 } },
  },
});
store.set(applyFlowAtom, {
  sessionId: "s-c",
  directory: "/c",
  steps: [{ id: "x", label: "X renamed" }, { id: "y", label: "Y" }],
});
assert.deepEqual(store.get(flowBySessionAtom)["s-c"].viewport, { x: 10, y: 20, zoom: 1.5 });
assert.deepEqual(store.get(flowBySessionAtom)["s-c"].positions, { x: { x: 5, y: 6 } });

// ...and across a reshape, for the steps that survive it: a redraw that adds one
// step used to throw away every position the user had set.
store.set(applyFlowAtom, {
  sessionId: "s-c",
  directory: "/c",
  steps: [{ id: "x", label: "X" }, { id: "y", label: "Y" }, { id: "w", label: "W" }],
});
assert.deepEqual(store.get(flowBySessionAtom)["s-c"].viewport, { x: 10, y: 20, zoom: 1.5 });
assert.deepEqual(store.get(flowBySessionAtom)["s-c"].positions, { x: { x: 5, y: 6 } });

// Only a redraw with no survivors drops them, since nothing frames a stale layout.
store.set(applyFlowAtom, { sessionId: "s-c", directory: "/c", steps: [{ id: "z", label: "Z" }] });
assert.equal(store.get(flowBySessionAtom)["s-c"].viewport, null);
assert.equal(store.get(flowBySessionAtom)["s-c"].positions, null);

// Viewed marks outlive a reshape for steps that survive it, and only those.
store.set(applyFlowAtom, {
  sessionId: "s-d",
  directory: "/d",
  steps: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
});
store.set(flowBySessionAtom, {
  ...store.get(flowBySessionAtom),
  "s-d": { ...store.get(flowBySessionAtom)["s-d"], viewed: ["a", "c"] },
});
store.set(applyFlowAtom, {
  sessionId: "s-d",
  directory: "/d",
  steps: [{ id: "a", label: "A" }, { id: "z", label: "Z" }],
});
assert.deepEqual(store.get(flowBySessionAtom)["s-d"].viewed, ["a"]);

// ---- patchFlowAtom: the surgical edit ----

const edit = createStore();
const editWires = (id: string) =>
  (edit.get(flowBySessionAtom)[id]?.flow?.edges ?? []).map((e) => `${e.source}->${e.target}`);
const stepIds = (id: string) =>
  (edit.get(flowBySessionAtom)[id]?.flow?.steps ?? []).map((s) => s.id);

// Nothing drawn yet: an edit has nothing to be surgical about.
assert.deepEqual(edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "a" }] }), {
  error: "You have not drawn a flow yet -- call setFlow first.",
});

edit.set(applyFlowAtom, {
  sessionId: "e",
  directory: DIR,
  steps: [
    { id: "a", label: "A", summary: "does a", files: [`${DIR}/a.ts`] },
    { id: "b", label: "B" },
    { id: "c", label: "C" },
  ],
});
edit.set(flowBySessionAtom, {
  ...edit.get(flowBySessionAtom),
  e: {
    ...edit.get(flowBySessionAtom).e,
    positions: { a: { x: 1, y: 2 }, c: { x: 3, y: 4 } },
    viewport: { x: 9, y: 9, zoom: 1 },
    viewed: ["a", "c"],
    draft: { steps: [{ id: "d1", label: "sketch", prompt: "do it" }], edges: [] },
  },
});

// A patch touches only the keys it carries.
assert.deepEqual(edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "a", label: "A!" }] }), {
  patched: 1,
  inserted: 0,
  removed: 0,
});
const a = () => edit.get(flowBySessionAtom).e.flow!.steps[0];
assert.equal(a().label, "A!");
assert.equal(a().summary, "does a");
assert.deepEqual(a().files, ["a.ts"]);

// Absolute paths still land relative, the way a full redraw stores them.
edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "a", files: [`${DIR}/src/z.ts`] }] });
assert.deepEqual(a().files, ["src/z.ts"]);

// Sending a key is what changes it: the tags, highlights and anchors land, and
// the keys left out are not read as "clear it".
edit.set(patchFlowAtom, {
  sessionId: "e",
  steps: [
    { id: "a", tags: ["GUARD"], highlights: ["Nothing is claimed yet."], anchors: ["a.ts:1"] },
  ],
});
assert.deepEqual(a().tags, ["GUARD"]);
assert.deepEqual(a().highlights, ["Nothing is claimed yet."]);
assert.deepEqual(a().anchors, ["a.ts:1"]);
assert.deepEqual(a().files, ["src/z.ts"]);

// An empty string or array is the only way to take one back off a step.
edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "a", tags: [], highlights: [] }] });
assert.equal(a().tags, undefined);
assert.equal(a().highlights, undefined);
assert.deepEqual(a().anchors, ["a.ts:1"]);

// Everything the user owns is left alone -- that is the point of not redrawing.
assert.deepEqual(edit.get(flowBySessionAtom).e.positions, { a: { x: 1, y: 2 }, c: { x: 3, y: 4 } });
assert.deepEqual(edit.get(flowBySessionAtom).e.viewport, { x: 9, y: 9, zoom: 1 });
assert.deepEqual(edit.get(flowBySessionAtom).e.viewed, ["a", "c"]);
assert.equal(edit.get(flowBySessionAtom).e.draft?.steps.length, 1);

// An insert with no `next` goes in series: it takes over the anchor's edge.
assert.deepEqual(
  edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "a2", label: "A2", after: "a" }] }),
  { patched: 0, inserted: 1, removed: 0 },
);
assert.deepEqual(stepIds("e"), ["a", "a2", "b", "c"]);
assert.deepEqual(editWires("e").sort(), ["a->a2", "a2->b", "b->c"]);

// An insert WITH `next` branches: the anchor keeps what it already pointed at.
edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "side", label: "Side", after: "a", next: [] }] });
assert.deepEqual(stepIds("e"), ["a", "side", "a2", "b", "c"]);
assert.deepEqual(editWires("e").sort(), ["a->a2", "a->side", "a2->b", "b->c"]);

// `next` on a patch rewires that step and only that step.
edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "side", next: ["c"] }] });
assert.deepEqual(editWires("e").sort(), ["a->a2", "a->side", "a2->b", "b->c", "side->c"]);

// Removing a step wires its neighbours together, or the flow is cut in two.
assert.deepEqual(edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "a2", remove: true }] }), {
  patched: 0,
  inserted: 0,
  removed: 1,
});
assert.deepEqual(stepIds("e"), ["a", "side", "b", "c"]);
assert.deepEqual(editWires("e").sort(), ["a->b", "a->side", "b->c", "side->c"]);

// Ids that match nothing are rejected rather than silently doing nothing, since a
// guessed slug is the common failure.
assert.ok("error" in edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "nope", remove: true }] }));
assert.ok(
  "error" in edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "new", label: "N", after: "ghost" }] }),
);
// A new id with nowhere to go has no place in the array the canvas lays out along.
assert.ok("error" in edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "new", label: "N" }] }));
assert.ok("error" in edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "new", after: "a" }] }));
// The rejected edits changed nothing.
assert.deepEqual(stepIds("e"), ["a", "side", "b", "c"]);

// Emptying the flow is a redraw, not an edit.
assert.ok(
  "error" in
    edit.set(patchFlowAtom, {
      sessionId: "e",
      steps: ["a", "side", "b", "c"].map((id) => ({ id, remove: true })),
    }),
);

// A removed step takes its position and viewed mark with it.
edit.set(patchFlowAtom, { sessionId: "e", steps: [{ id: "c", remove: true }] });
assert.deepEqual(edit.get(flowBySessionAtom).e.positions, { a: { x: 1, y: 2 } });
assert.deepEqual(edit.get(flowBySessionAtom).e.viewed, ["a"]);

// A session with nothing drawn must never record a viewport -- that write is how
// one session's pan leaked into every other one.
const empty = focused();
empty.set(viewportAtom, { x: 1, y: 2, zoom: 1 });
assert.deepEqual(empty.get(flowBySessionAtom), {});

// A zoom that would park the canvas out of reach is ignored on read.
const bad = focused();
const framed = { steps: [{ id: "a", label: "A", files: [] }], edges: [] };
bad.set(flowBySessionAtom, {
  "sess-1": { directory: DIR, label: null, flow: framed, viewport: { x: 0, y: 0, zoom: 0 } },
});
assert.equal(bad.get(viewportAtom), null);
bad.set(flowBySessionAtom, {
  "sess-1": { directory: DIR, label: null, flow: framed, viewport: { x: 5, y: 6, zoom: 1.4 } },
});
assert.deepEqual(bad.get(viewportAtom), { x: 5, y: 6, zoom: 1.4 });

// A step is only "new" when nothing it touches predates the branch; one modified
// pre-existing file outranks any number of new ones.
const changed = { "src/new.ts": "new", "src/old.ts": "changed" } as const;
assert.equal(stepChange(["src/new.ts"], changed), "new");
assert.equal(stepChange(["src/old.ts"], changed), "changed");
assert.equal(stepChange(["src/new.ts", "src/old.ts"], changed), "changed");
assert.equal(stepChange(["src/new.ts", "src/untouched.ts"], changed), "new");
assert.equal(stepChange(["src/untouched.ts"], changed), null);
assert.equal(stepChange([], changed), null);

// ---- draft mode ----

// Every draft edit is a write to the active session's record, so with nothing on
// screen there is nowhere to put one and the gesture is dropped whole.
const noSession = createStore();
noSession.set(applyFlowAtom, { sessionId: "sess-1", directory: DIR, steps: [{ id: "a", label: "A" }] });
noSession.set(addDraftStepAtom);
assert.equal(noSession.get(draftAtom), null);
assert.equal(noSession.get(draftBlockedReasonAtom), "Nothing changed yet");

const draftStore = focused();
draftStore.set(applyFlowAtom, {
  sessionId: SESSION.sessionId,
  directory: DIR,
  steps: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
});
assert.equal(draftStore.get(isDraftingAtom), false);
assert.equal(draftStore.get(draftBlockedReasonAtom), "Nothing changed yet");

// Entering the draft snapshots the flow's edges, so claude's arrows become editable.
const first = draftStore.set(addDraftStepAtom);
assert.equal(first, "draft-1");
assert.equal(draftStore.get(isDraftingAtom), true);
assert.deepEqual(draftStore.get(draftAtom)!.edges, [{ source: "a", target: "b" }]);
// A step with no prompt yet is exactly what holds Submit back.
assert.equal(draftStore.get(draftBlockedReasonAtom), "Every new step needs a prompt");

draftStore.set(patchDraftStepAtom, { id: first, patch: { label: "Cache it", prompt: "keyed by sessionId" } });
assert.deepEqual(draftStore.get(draftAtom)!.steps, [
  { id: "draft-1", label: "Cache it", prompt: "keyed by sessionId" },
]);
// Prompt written and the session is right here in a Bolt terminal: nothing left.
assert.equal(draftStore.get(draftBlockedReasonAtom), null);

// Mid-turn is the last thing that holds it back -- a paste would land in the middle
// of claude's own output.
draftStore.set(terminalStatusAtom, {
  "term-1": { status: "claude", label: "", needsInput: false, claudePid: SESSION.pid },
});
assert.equal(draftStore.get(draftBlockedReasonAtom), "Claude is mid-turn");
draftStore.set(terminalStatusAtom, {
  "term-1": { status: "idle", label: "", needsInput: false, claudePid: SESSION.pid },
});

const second = draftStore.set(addDraftStepAtom);
assert.equal(second, "draft-2");
assert.equal(draftStore.get(draftAtom)!.steps.length, 2);

// Self-edges and repeats never reach the graph.
draftStore.set(setDraftEdgesAtom, [
  { source: "a", target: "draft-1" },
  { source: "a", target: "draft-1" },
  { source: "draft-1", target: "draft-1" },
  { source: "draft-1", target: "b" },
]);
assert.deepEqual(draftStore.get(draftAtom)!.edges, [
  { source: "a", target: "draft-1" },
  { source: "draft-1", target: "b" },
]);

// Removing a step takes its wiring with it -- a dangling edge would render as an
// arrow to nowhere and reach the prompt as real.
draftStore.set(removeDraftStepAtom, "draft-1");
assert.deepEqual(draftStore.get(draftAtom)!.steps.map((s) => s.id), ["draft-2"]);
assert.deepEqual(draftStore.get(draftAtom)!.edges, []);

// An id freed by a delete is not handed out again while its neighbour still holds one.
assert.equal(draftStore.set(addDraftStepAtom), "draft-3");

draftStore.set(discardDraftAtom);
assert.equal(draftStore.get(draftAtom), null);

// A redraw answers the draft, and its edges may point at ids this flow dropped.
const redrawn = focused();
redrawn.set(applyFlowAtom, { sessionId: SESSION.sessionId, directory: DIR, steps: [{ id: "a", label: "A" }] });
redrawn.set(addDraftStepAtom);
assert.equal(redrawn.get(isDraftingAtom), true);
redrawn.set(applyFlowAtom, { sessionId: SESSION.sessionId, directory: DIR, steps: [{ id: "z", label: "Z" }] });
assert.equal(redrawn.get(draftAtom), null);

// Another session redrawing does not touch the draft on screen.
const bystander = focused();
bystander.set(applyFlowAtom, { sessionId: SESSION.sessionId, directory: DIR, steps: [{ id: "a", label: "A" }] });
bystander.set(addDraftStepAtom);
bystander.set(applyFlowAtom, { sessionId: "sess-2", directory: DIR, steps: [{ id: "q", label: "Q" }] });
assert.equal(bystander.get(isDraftingAtom), true);

// ---- redrawFlowAtom ----

// Nothing on screen: nothing runs, and the spinner never starts.
// cli:run spawns with shell:true, which concatenates cmd and args -- so what the
// shell actually gets is the whole `cmd args...` line, and that is what to assert.
let ran: string[] = [];
(globalThis as any).window.cli = {
  run: async (cmd: string, args: string[]) => {
    ran.push([cmd, ...args].join(" "));
    return { stdout: "", stderr: "", code: 0 };
  },
};
const noOne = createStore();
assert.equal(await noOne.set(redrawFlowAtom), false);
assert.equal(ran.length, 0);

const redraw = focused();
assert.equal(await redraw.set(redrawFlowAtom), true);
assert.equal(ran.length, 1);
assert.ok(ran[0].includes("--resume 'sess-1' --fork-session"));
// The line has to START with the env prefix. Naming "claude" as the command put a
// second one in front of it, and the fork never ran -- two seconds, no setFlow.
assert.ok(ran[0].startsWith("env -u CLAUDE_CODE_SSE_PORT claude "));
assert.ok(!ran[0].startsWith("claude env"));
// The spinner always comes back down, success or not.
assert.equal(redraw.get(redrawingAtom), false);

// A failed run says why on the canvas rather than only to the caller.
(globalThis as any).window.cli.run = async () => {
  throw new Error("claude: command not found");
};
assert.equal(await redraw.set(redrawFlowAtom), false);
assert.equal(redraw.get(flowErrorAtom), "claude: command not found");
assert.equal(redraw.get(redrawingAtom), false);

// ---- wiring diff ----

const marks = (st: ReturnType<typeof createStore>) =>
  st.get(displayEdgesAtom).map((e) => `${e.source}->${e.target}:${e.mark}`);

const wires = focused();
wires.set(applyFlowAtom, {
  sessionId: SESSION.sessionId,
  directory: DIR,
  steps: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
});
// No draft: the canvas is just what claude drew.
assert.deepEqual(marks(wires), ["a->b:null", "b->c:null"]);
assert.equal(wires.get(hasWiringChangesAtom), false);

// Cutting a wire marks it, it does NOT disappear -- the mark is the edit.
wires.set(toggleDraftEdgeAtom, { source: "a", target: "b" });
assert.deepEqual(marks(wires), ["a->b:removed", "b->c:null"]);
assert.equal(wires.get(isDraftingAtom), true);
assert.equal(wires.get(hasWiringChangesAtom), true);
// Rewiring alone is submittable: it says what actually connects to what.
assert.equal(wires.get(draftBlockedReasonAtom), null);

// Toggling back restores it, and nothing is left marked.
wires.set(toggleDraftEdgeAtom, { source: "a", target: "b" });
assert.deepEqual(marks(wires), ["a->b:null", "b->c:null"]);
assert.equal(wires.get(hasWiringChangesAtom), false);
assert.equal(wires.get(draftBlockedReasonAtom), "Nothing changed yet");

// A hand-drawn wire is "added"; claude's order is untouched so nothing jumps.
wires.set(toggleDraftEdgeAtom, { source: "a", target: "c" });
assert.deepEqual(marks(wires), ["a->b:null", "b->c:null", "a->c:added"]);

// An added wire toggled off vanishes outright -- there is nothing to diff it against.
wires.set(toggleDraftEdgeAtom, { source: "a", target: "c" });
assert.deepEqual(marks(wires), ["a->b:null", "b->c:null"]);

// A wire to itself is not a connection.
wires.set(toggleDraftEdgeAtom, { source: "a", target: "a" });
assert.deepEqual(marks(wires), ["a->b:null", "b->c:null"]);

// Drawing a wire is enough to start a draft on its own -- no step needed first.
const fromWire = focused();
fromWire.set(applyFlowAtom, {
  sessionId: SESSION.sessionId,
  directory: DIR,
  steps: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
});
assert.equal(fromWire.get(isDraftingAtom), false);
fromWire.set(toggleDraftEdgeAtom, { source: "b", target: "a" });
assert.equal(fromWire.get(isDraftingAtom), true);
assert.deepEqual(fromWire.get(draftAtom)!.steps, []);

// Discarding clears every mark back to the flow as drawn.
fromWire.set(discardDraftAtom);
assert.deepEqual(marks(fromWire), ["a->b:null"]);

// ---- prompts on existing steps ----

const notes = focused();
notes.set(applyFlowAtom, {
  sessionId: SESSION.sessionId,
  directory: DIR,
  steps: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
});
assert.deepEqual(notes.get(stepPromptsAtom), {});

// Writing on a step claude drew is enough to start a draft, and is submittable on
// its own -- it says something the flow as drawn does not.
notes.set(setStepPromptAtom, { id: "a", prompt: "make it cache" });
assert.equal(notes.get(isDraftingAtom), true);
assert.deepEqual(notes.get(stepPromptsAtom), { a: "make it cache" });
assert.deepEqual(notes.get(draftAtom)!.steps, []);
assert.equal(notes.get(draftBlockedReasonAtom), null);

// Clearing the box drops the key: an empty prompt must never read as a request.
notes.set(setStepPromptAtom, { id: "a", prompt: "   " });
assert.deepEqual(notes.get(stepPromptsAtom), {});
assert.equal(notes.get(draftBlockedReasonAtom), "Nothing changed yet");

// ---- opening a step's files ----

// Step files are stored repo-relative for display, and main.js resolves a relative
// path against wherever Electron was launched -- so they have to go back to
// absolute on the way to disk, against the session's directory and not Bolt's.
const opener = focused();
opener.set(applyFlowAtom, { sessionId: SESSION.sessionId, directory: DIR, steps: [{ id: "a", label: "A" }] });
(globalThis as any).window.file = { read: async () => "contents" };
await opener.set(openStepFileAtom, { file: "src/a.ts" });
const openTabs = () => opener.get(columnsStateAtom).groups.flatMap((g) => g.tabs);
assert.deepEqual(openTabs().map((t) => t.filePath), [`${DIR}/src/a.ts`]);

// An absolute path is already where it needs to be.
await opener.set(openStepFileAtom, { file: "/elsewhere/b.ts" });
assert.deepEqual(openTabs().map((t) => t.filePath), [`${DIR}/src/a.ts`, "/elsewhere/b.ts"]);

// A background open lands the tab without taking the screen away from whatever
// you were reading -- that is the whole point of the modifier.
const group = () => opener.get(columnsStateAtom).groups[0];
const wasActive = group().activeIndex;
await opener.set(openStepFileAtom, { file: "src/c.ts", background: true });
assert.equal(group().tabs.length, 3);
assert.equal(group().activeIndex, wasActive);

// ---- loading a saved file ----
// Last: loadFlowAtom flips the module's `ready` flag, after which every write
// schedules a save.

const legacy = createStore();
(globalThis as any).window.store.read = async (name: string) =>
  name === "flow.json"
    ? {
        records: {
          [DIR]: {
            session: { pid: 3, sessionId: "sess-old", label: "Old run", directory: DIR },
            flow: { steps: [{ id: "a", label: "A", files: [] }], edges: [] },
            viewport: { x: 1, y: 2, zoom: 1 },
            viewed: ["a"],
          },
          "/gone": { session: null, flow: { steps: [{ id: "b", label: "B", files: [] }], edges: [] } },
          "/nothing": { session: { pid: 4, sessionId: "sess-blank", label: null, directory: "/nothing" }, flow: null },
        },
      }
    : null;
await legacy.set(loadFlowAtom);
const loaded = legacy.get(flowBySessionAtom);
// Records were keyed by directory and named their session inside; the session is
// the key now, and the old directory key becomes the record's own directory.
assert.deepEqual(Object.keys(loaded), ["sess-old"]);
assert.equal(loaded["sess-old"].directory, DIR);
assert.equal(loaded["sess-old"].label, "Old run");
assert.deepEqual(loaded["sess-old"].viewed, ["a"]);
assert.deepEqual(loaded["sess-old"].viewport, { x: 1, y: 2, zoom: 1 });

// Already-migrated records load as they are.
const current = createStore();
(globalThis as any).window.store.read = async (name: string) =>
  name === "flow.json"
    ? {
        records: {
          "sess-1": {
            directory: DIR,
            label: "Live",
            flow: { steps: [{ id: "a", label: "A", files: [] }], edges: [] },
          },
        },
      }
    : null;
await current.set(loadFlowAtom);
assert.deepEqual(Object.keys(current.get(flowBySessionAtom)), ["sess-1"]);
assert.equal(current.get(flowBySessionAtom)["sess-1"].directory, DIR);

// Steps once carried a `description` and one `tag`. Both were renamed when the
// card grew its own budget, and a flow saved before that would otherwise come
// back with its prose silently gone -- the one loss nobody would think to check.
const renamed = createStore();
(globalThis as any).window.store.read = async (name: string) =>
  name === "flow.json"
    ? {
        records: {
          "sess-1": {
            directory: DIR,
            flow: {
              steps: [
                { id: "a", label: "A", files: [], description: "does a", tag: "CRON" },
                { id: "b", label: "B", files: [], summary: "does b", tags: ["GUARD"] },
              ],
              edges: [],
            },
          },
        },
      }
    : null;
await renamed.set(loadFlowAtom);
const migrated = renamed.get(flowBySessionAtom)["sess-1"].flow!.steps;
assert.equal(migrated[0].summary, "does a");
assert.deepEqual(migrated[0].tags, ["CRON"]);
assert.equal((migrated[0] as any).description, undefined);
assert.equal((migrated[0] as any).tag, undefined);
// A record already written in the new shape is left exactly as it is.
assert.equal(migrated[1].summary, "does b");
assert.deepEqual(migrated[1].tags, ["GUARD"]);

// ---- Highlight: claude's pointer, kept apart from the user's selection ----

const point = focused();
const twoSteps = [{ id: "a", label: "A" }, { id: "b", label: "B" }];
point.set(applyFlowAtom, { sessionId: "sess-1", directory: DIR, steps: twoSteps });

point.set(selectNodesAtom, ["a"]);
point.set(highlightAtom, { sessionId: "sess-1", ids: ["b"], note: "look here" });
// The whole point of two channels: pointing at b leaves a selected.
assert.deepEqual([...point.get(selectedNodeIdsAtom)], ["a"]);
assert.deepEqual([...point.get(highlightedIdsAtom)], ["b"]);
assert.equal(point.get(highlightNoteAtom), "look here");

// A background session's pointer never paints over the flow on screen.
point.set(highlightAtom, { sessionId: "sess-2", ids: ["b"], note: "elsewhere" });
assert.deepEqual([...point.get(highlightedIdsAtom)], []);
assert.equal(point.get(highlightNoteAtom), null);

// A redraw replaces the steps the pointer described, so it points at nothing.
point.set(highlightAtom, { sessionId: "sess-1", ids: ["b"], note: "look here" });
point.set(applyFlowAtom, { sessionId: "sess-1", directory: DIR, steps: [{ id: "a", label: "A" }] });
assert.equal(point.get(highlightAtom), null);

// ---- Step status ----

const prog = focused();
prog.set(applyFlowAtom, { sessionId: "sess-1", directory: DIR, steps: twoSteps });

// A session that has drawn nothing has no record to mark.
assert.equal(
  prog.set(setStepStatusAtom, { sessionId: "nobody", steps: [{ id: "a", status: "done" }] }),
  false,
);

prog.set(setStepStatusAtom, {
  sessionId: "sess-1",
  steps: [{ id: "a", status: "done" }, { id: "b", status: "working" }],
});
assert.deepEqual(prog.get(stepStatusAtom), { a: "done", b: "working" });

// Only the named steps move; "none" clears one, and clearing the last leaves null
// rather than an empty object nobody can tell from "never marked".
prog.set(setStepStatusAtom, { sessionId: "sess-1", steps: [{ id: "b", status: "none" }] });
assert.deepEqual(prog.get(stepStatusAtom), { a: "done" });
prog.set(setStepStatusAtom, { sessionId: "sess-1", steps: [{ id: "a", status: "none" }] });
assert.equal(prog.get(stepStatusAtom), null);

// A mark survives a reshape, but only for steps the new flow still has.
prog.set(setStepStatusAtom, {
  sessionId: "sess-1",
  steps: [{ id: "a", status: "done" }, { id: "b", status: "working" }],
});
prog.set(applyFlowAtom, { sessionId: "sess-1", directory: DIR, steps: [{ id: "a", label: "A" }] });
assert.deepEqual(prog.get(stepStatusAtom), { a: "done" });

// ---- Step phase ----

const phase = focused();
phase.set(applyFlowAtom, {
  sessionId: "sess-1",
  directory: DIR,
  steps: [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
    { id: "c", label: "C" },
  ],
});

// Nothing marked: the whole flow is neutral rather than dimming everything past
// the first step.
assert.deepEqual(phase.get(stepPhaseAtom), { a: "next", b: "next", c: "next" });

phase.set(setStepStatusAtom, { sessionId: "sess-1", steps: [{ id: "a", status: "done" }] });
assert.deepEqual(phase.get(stepPhaseAtom), { a: "done", b: "next", c: "ahead" });

// A step in flight does not open the one behind it.
phase.set(setStepStatusAtom, { sessionId: "sess-1", steps: [{ id: "b", status: "working" }] });
assert.deepEqual(phase.get(stepPhaseAtom), { a: "done", b: "working", c: "ahead" });

// Every upstream has to be done, not just one of them.
const fork = focused();
fork.set(applyFlowAtom, {
  sessionId: "sess-1",
  directory: DIR,
  steps: [
    { id: "a", label: "A", next: ["join"] },
    { id: "b", label: "B", next: ["join"] },
    { id: "join", label: "Join", next: [] },
  ],
});
fork.set(setStepStatusAtom, { sessionId: "sess-1", steps: [{ id: "a", status: "done" }] });
assert.equal(fork.get(stepPhaseAtom).join, "ahead");
fork.set(setStepStatusAtom, { sessionId: "sess-1", steps: [{ id: "b", status: "done" }] });
assert.equal(fork.get(stepPhaseAtom).join, "next");

// ---- Browsing a stored flow ----

const gallery = focused();
gallery.set(applyFlowAtom, { sessionId: "sess-1", directory: DIR, steps: twoSteps });
gallery.set(applyFlowAtom, {
  sessionId: "gone-1",
  directory: "/other/repo",
  label: "Old work",
  steps: [{ id: "x", label: "X" }],
});

// The focused session is on screen until a stored one is asked for by name.
assert.equal(gallery.get(displayedSessionIdAtom), "sess-1");
assert.equal(gallery.get(isBrowsingAtom), false);

gallery.set(browsedSessionAtom, "gone-1");
assert.equal(gallery.get(isBrowsingAtom), true);
assert.deepEqual(gallery.get(flowAtom)?.steps.map((s) => s.id), ["x"]);
// Files are shown against the stored cwd, not the focused session's.
assert.equal(gallery.get(flowDirectoryAtom), "/other/repo");

// Pan/zoom and viewed marks land on the record being looked at.
gallery.set(viewportAtom, { x: 4, y: 5, zoom: 2 });
gallery.set(toggleViewedAtom, "x");
assert.deepEqual(gallery.get(flowBySessionAtom)["gone-1"].viewport, { x: 4, y: 5, zoom: 2 });
assert.deepEqual([...gallery.get(viewedStepsAtom)], ["x"]);
assert.equal(gallery.get(flowBySessionAtom)["sess-1"].viewport ?? null, null);

// Nothing may talk to the focused session about a flow it did not draw.
assert.equal(await gallery.set(redrawFlowAtom), false);
assert.equal(
  await gallery.set(askAboutStepsAtom, { steps: [], question: "why", mode: "same" }),
  false,
);

// Clearing hands the canvas back to whoever is focused.
gallery.set(browsedSessionAtom, null);
assert.equal(gallery.get(isBrowsingAtom), false);
assert.deepEqual(gallery.get(flowAtom)?.steps.map((s) => s.id), ["a", "b"]);

// Browsing the session already on screen is not browsing.
gallery.set(browsedSessionAtom, "sess-1");
assert.equal(gallery.get(isBrowsingAtom), false);

// Opening from the gallery browses it and puts the flow tab up.
gallery.set(openStoredFlowAtom, "gone-1");
assert.equal(gallery.get(browsedSessionAtom), "gone-1");
assert.ok(
  gallery.get(columnsStateAtom).groups.some((g) => g.tabs.some((t) => t.id === "flow:panel")),
);

// Forgetting a record drops it and stops browsing it.
assert.equal(gallery.set(deleteFlowRecordAtom, "gone-1"), true);
assert.equal(gallery.get(browsedSessionAtom), null);
assert.deepEqual(Object.keys(gallery.get(flowBySessionAtom)), ["sess-1"]);
assert.equal(gallery.set(deleteFlowRecordAtom, "gone-1"), false);

// ---- The gallery listing ----

const listing = createStore();
listing.set(liveSessionsAtom, [SESSION]);
listing.set(flowBySessionAtom, {
  "sess-1": { directory: DIR, label: "Running", flow: null, draft: null, updatedAt: 1 },
  "old-1": {
    directory: "/a",
    label: "Older",
    flow: { steps: [{ id: "a", label: "A", files: [] }], edges: [] },
    updatedAt: 10,
  },
  "old-2": { directory: "/b", label: null, flow: null, draft: { steps: [], edges: [] }, updatedAt: 20 },
});
const rows = listing.get(storedFlowsAtom);
// Live first, then most recently drawn.
assert.deepEqual(rows.map((r) => r.sessionId), ["sess-1", "old-2", "old-1"]);
assert.deepEqual(rows.map((r) => r.live), [true, false, false]);
assert.equal(rows[2].steps, 1);
assert.equal(rows[1].hasDraft, true);
assert.equal(rows[1].label, null);

// ---- The browsed record survives a restart ----

const saved: any = { records: {}, browsed: null };
(globalThis as any).window.store.write = async (_name: string, payload: any) => {
  saved.records = payload.records;
  saved.browsed = payload.browsed;
};

// flushFlowSave writes from the default store, the way the app runs it.
const before = getDefaultStore();
before.set(applyFlowAtom, {
  sessionId: "gone-2",
  directory: "/other/repo",
  steps: [{ id: "x", label: "X" }],
});
before.set(browsedSessionAtom, "gone-2");
flushFlowSave();
assert.equal(saved.browsed, "gone-2");

(globalThis as any).window.store.read = async () => saved;
const after = createStore();
await after.set(loadFlowAtom);
assert.equal(after.get(browsedSessionAtom), "gone-2");
assert.deepEqual(after.get(flowAtom)?.steps.map((s) => s.id), ["x"]);

// A pointer at a record that did not survive is dropped rather than blanking the canvas.
saved.browsed = "never-existed";
const stale = createStore();
await stale.set(loadFlowAtom);
assert.equal(stale.get(browsedSessionAtom), null);

console.log("flowStore checks passed");
