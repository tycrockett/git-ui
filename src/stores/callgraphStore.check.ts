// The store reaches editorStore, which reads window.env at module scope, hence the banner:
// npx esbuild src/stores/callgraphStore.check.ts --bundle --platform=node --format=esm --banner:js='globalThis.window={env:{},store:{write:async()=>{}}};globalThis.document={documentElement:{toggleAttribute(){}}};' --outfile=/tmp/c.mjs && node /tmp/c.mjs
import assert from "node:assert/strict";
import { createStore } from "jotai";
import { settingsAtom } from "./directoryStore";
import {
  toRepoRelative,
  buildFlow,
  applyFlowAtom,
  callgraphByDirAtom,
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
  connectedSessionAtom,
  redrawingAtom,
  redrawFlowAtom,
  callgraphErrorAtom,
} from "./callgraphStore";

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

// Files are normalised and non-strings dropped; description is trimmed to undefined.
const withFiles = buildFlow(
  [{ label: "Step", description: "   ", files: [`${DIR}/src/a.ts`, "./src/b.ts", 7 as any, ""] }],
  DIR,
);
assert.deepEqual(withFiles.steps[0].files, ["src/a.ts", "src/b.ts"]);
assert.equal(withFiles.steps[0].description, undefined);

// A single step is a valid flow with no edges.
assert.deepEqual(pairs(buildFlow([{ label: "Only" }], DIR)), []);
assert.deepEqual(buildFlow([], DIR).steps, []);

// Flows are keyed by the directory they belong to, not the visible workspace.
const store = createStore();
assert.equal(store.set(applyFlowAtom, { directory: "/a", steps: [{ label: "One" }, { label: "Two" }] }), 2);
assert.equal(store.set(applyFlowAtom, { directory: "/b", steps: [{ label: "Only" }] }), 1);
const byDir = store.get(callgraphByDirAtom);
assert.deepEqual(Object.keys(byDir).sort(), ["/a", "/b"]);
assert.equal(byDir["/a"].flow?.steps.length, 2);
assert.equal(byDir["/b"].flow?.steps.length, 1);
assert.equal(byDir["/a"].session, null);

// A second call replaces that directory's flow and leaves the other alone.
store.set(applyFlowAtom, { directory: "/a", steps: [{ label: "Replaced" }] });
assert.equal(store.get(callgraphByDirAtom)["/a"].flow?.steps[0].label, "Replaced");
assert.equal(store.get(callgraphByDirAtom)["/b"].flow?.steps.length, 1);

// No directory means no write -- never let a flow land under "".
assert.equal(store.set(applyFlowAtom, { directory: "", steps: [{ label: "Nope" }] }), 0);
assert.deepEqual(Object.keys(store.get(callgraphByDirAtom)).sort(), ["/a", "/b"]);

// Every step unusable clears that directory's flow rather than saving an empty one.
store.set(applyFlowAtom, { directory: "/b", steps: [{ description: "no label" }] });
assert.equal(store.get(callgraphByDirAtom)["/b"].flow, null);

// Pan/zoom and dragged nodes survive a redraw of the same steps...
store.set(applyFlowAtom, { directory: "/c", steps: [{ id: "x", label: "X" }, { id: "y", label: "Y" }] });
store.set(callgraphByDirAtom, {
  ...store.get(callgraphByDirAtom),
  "/c": {
    ...store.get(callgraphByDirAtom)["/c"],
    viewport: { x: 10, y: 20, zoom: 1.5 },
    positions: { x: { x: 5, y: 6 } },
  },
});
store.set(applyFlowAtom, { directory: "/c", steps: [{ id: "x", label: "X renamed" }, { id: "y", label: "Y" }] });
assert.deepEqual(store.get(callgraphByDirAtom)["/c"].viewport, { x: 10, y: 20, zoom: 1.5 });
assert.deepEqual(store.get(callgraphByDirAtom)["/c"].positions, { x: { x: 5, y: 6 } });

// ...and are dropped when the shape changes, so nothing frames a stale layout.
store.set(applyFlowAtom, { directory: "/c", steps: [{ id: "z", label: "Z" }] });
assert.equal(store.get(callgraphByDirAtom)["/c"].viewport, null);
assert.equal(store.get(callgraphByDirAtom)["/c"].positions, null);

// Viewed marks outlive a reshape for steps that survive it, and only those.
store.set(applyFlowAtom, {
  directory: "/d",
  steps: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
});
store.set(callgraphByDirAtom, {
  ...store.get(callgraphByDirAtom),
  "/d": { ...store.get(callgraphByDirAtom)["/d"], viewed: ["a", "c"] },
});
store.set(applyFlowAtom, { directory: "/d", steps: [{ id: "a", label: "A" }, { id: "z", label: "Z" }] });
assert.deepEqual(store.get(callgraphByDirAtom)["/d"].viewed, ["a"]);

// A workspace with nothing drawn must never record a viewport -- that write is
// how one workspace's pan leaked into every other one.
const empty = createStore();
empty.set(viewportAtom, { x: 1, y: 2, zoom: 1 });
assert.deepEqual(empty.get(callgraphByDirAtom), {});

// A zoom that would park the canvas out of reach is ignored on read.
const bad = createStore();
bad.set(callgraphByDirAtom, {
  "": { session: null, flow: { steps: [{ id: "a", label: "A", files: [] }], edges: [] }, viewport: { x: 0, y: 0, zoom: 0 } },
});
assert.equal(bad.get(viewportAtom), null);
bad.set(callgraphByDirAtom, {
  "": { session: null, flow: { steps: [{ id: "a", label: "A", files: [] }], edges: [] }, viewport: { x: 5, y: 6, zoom: 1.4 } },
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

// writeRecord refuses to key a record on an empty directory, so a draft store
// needs a real one -- unlike applyFlowAtom, which is told its directory outright.
const draftStore = createStore();
void draftStore.set(settingsAtom, { directory: DIR, home: "/Users/me" });
draftStore.set(applyFlowAtom, {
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
// Prompt written, so the only thing left is the session -- never the draft itself.
assert.equal(draftStore.get(draftBlockedReasonAtom), "Connect a Claude session first");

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
const redrawn = createStore();
void redrawn.set(settingsAtom, { directory: DIR, home: "/Users/me" });
redrawn.set(applyFlowAtom, { directory: DIR, steps: [{ id: "a", label: "A" }] });
redrawn.set(addDraftStepAtom);
assert.equal(redrawn.get(isDraftingAtom), true);
redrawn.set(applyFlowAtom, { directory: DIR, steps: [{ id: "z", label: "Z" }] });
assert.equal(redrawn.get(draftAtom), null);

// ---- redrawFlowAtom ----

const redraw = createStore();
void redraw.set(settingsAtom, { directory: DIR, home: "/Users/me" });

// No session connected: nothing runs, and the spinner never starts.
// cli:run spawns with shell:true, which concatenates cmd and args -- so what the
// shell actually gets is the whole `cmd args...` line, and that is what to assert.
let ran: string[] = [];
(globalThis as any).window.cli = {
  run: async (cmd: string, args: string[]) => {
    ran.push([cmd, ...args].join(" "));
    return { stdout: "", stderr: "", code: 0 };
  },
};
assert.equal(await redraw.set(redrawFlowAtom), false);
assert.equal(ran.length, 0);

redraw.set(connectedSessionAtom, { pid: 1, sessionId: "sess-1", label: null, directory: DIR });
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
assert.equal(redraw.get(callgraphErrorAtom), "claude: command not found");
assert.equal(redraw.get(redrawingAtom), false);

// ---- wiring diff ----

const marks = (st: ReturnType<typeof createStore>) =>
  st.get(displayEdgesAtom).map((e) => `${e.source}->${e.target}:${e.mark}`);

const wires = createStore();
void wires.set(settingsAtom, { directory: DIR, home: "/Users/me" });
wires.set(applyFlowAtom, {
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
assert.equal(wires.get(draftBlockedReasonAtom), "Connect a Claude session first");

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
const fromWire = createStore();
void fromWire.set(settingsAtom, { directory: DIR, home: "/Users/me" });
fromWire.set(applyFlowAtom, { directory: DIR, steps: [{ id: "a", label: "A" }, { id: "b", label: "B" }] });
assert.equal(fromWire.get(isDraftingAtom), false);
fromWire.set(toggleDraftEdgeAtom, { source: "b", target: "a" });
assert.equal(fromWire.get(isDraftingAtom), true);
assert.deepEqual(fromWire.get(draftAtom)!.steps, []);

// Discarding clears every mark back to the flow as drawn.
fromWire.set(discardDraftAtom);
assert.deepEqual(marks(fromWire), ["a->b:null"]);

// ---- prompts on existing steps ----

const notes = createStore();
void notes.set(settingsAtom, { directory: DIR, home: "/Users/me" });
notes.set(applyFlowAtom, { directory: DIR, steps: [{ id: "a", label: "A" }, { id: "b", label: "B" }] });
assert.deepEqual(notes.get(stepPromptsAtom), {});

// Writing on a step claude drew is enough to start a draft, and is submittable on
// its own -- it says something the flow as drawn does not.
notes.set(setStepPromptAtom, { id: "a", prompt: "make it cache" });
assert.equal(notes.get(isDraftingAtom), true);
assert.deepEqual(notes.get(stepPromptsAtom), { a: "make it cache" });
assert.deepEqual(notes.get(draftAtom)!.steps, []);
assert.equal(notes.get(draftBlockedReasonAtom), "Connect a Claude session first");

// Clearing the box drops the key: an empty prompt must never read as a request.
notes.set(setStepPromptAtom, { id: "a", prompt: "   " });
assert.deepEqual(notes.get(stepPromptsAtom), {});
assert.equal(notes.get(draftBlockedReasonAtom), "Nothing changed yet");

console.log("callgraphStore checks passed");
