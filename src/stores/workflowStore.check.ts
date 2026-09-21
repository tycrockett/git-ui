// npx esbuild src/stores/workflowStore.check.ts --bundle --platform=node --format=esm --inject:src/stores/workflowStore.stub.js --outfile=/tmp/wf.mjs && node /tmp/wf.mjs
import { getDefaultStore } from "jotai";
import { terminalStatusAtom, type TermInfo } from "./editorStore";
import { advanceRunsAtom, runsAtom, workflowsAtom } from "./workflowStore";
import { newLane, type Run, type Workflow } from "../services/workflow/runner";

const store = getDefaultStore();
const writes = (): Array<{ sessionId: string; data: string }> => (globalThis as any).__writes;
let failed = 0;
const is = (what: string, got: unknown, want: unknown) => {
  if (got !== want) {
    console.error(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    failed += 1;
  }
};

const info = (o: Partial<TermInfo>): TermInfo => ({ status: "idle", label: "", needsInput: false, claudePid: 7, lastOutputAt: 0, ...o });
const parked = info({ status: "working" });
const thinking = info({ status: "claude" });
// queueWrite defers to a microtask and the async steps resolve on the next turn.
const tick = async () => {
  store.set(advanceRunsAtom);
  await new Promise((r) => setTimeout(r, 0));
};
const run = () => store.get(runsAtom)[0];
const lane = (b: string) => run().lanes[b];

const wf: Workflow = {
  id: "w",
  name: "w",
  steps: [
    { id: "plan", kind: "send", target: "hub", text: "/cut plan" },
    { id: "work", kind: "fanout", from: "ready", body: "impl" },
    { id: "impl", kind: "send", target: "lane", text: "/implement all" },
  ],
  edges: [
    { from: "plan", to: "work" },
  ],
};

const seed = (lanes: Run["lanes"], vars: Run["vars"] = {}) => {
  store.set(workflowsAtom, [wf]);
  store.set(runsAtom, [
    { id: "r", workflowId: "w", repoPath: "/repo", group: "g", status: "running", vars, lanes, alerts: [], hubSession: null, startedAt: 0 },
  ]);
};

const hub = { ...newLane("hub", "/repo", "plan", null, 0), sessionId: "h" };

// A step is typed once, at the prompt, and not again while it runs.
seed({ hub });
store.set(terminalStatusAtom, { h: parked });
await tick();
is("the step is typed on entry", writes().length, 1);
is("what was typed", writes()[0]?.data, "/cut plan\r");
is("the lane is then waiting", lane("hub").phase, "wait");
store.set(terminalStatusAtom, { h: thinking });
await tick();
await tick();
is("nothing is typed while it runs", writes().length, 1);
is("the lane holds its step", lane("hub").cursor, "plan");

store.set(terminalStatusAtom, { h: parked });
await tick();
await tick();
is("the prompt coming back advances it", lane("hub").cursor, "work");

// A fanout over an empty list is not a stall: there is nothing to wait for.
await tick();
is("an empty fanout lets the hub past", lane("hub").state, "done");
await tick();
is("a run whose every lane is done is done", run().status, "done");

// One blocked lane never stops its siblings.
const a = { ...newLane("01-a", "/wt/a", "impl", "work", 0), sessionId: "a", phase: "wait" as const, seenBusy: true };
const b = { ...newLane("02-b", "/wt/b", "impl", "work", 0), sessionId: "b", phase: "wait" as const, seenBusy: true };
seed({ hub: { ...hub, cursor: "work", phase: "wait" }, "01-a": a, "02-b": b }, { ready: ["01-a", "02-b"] });
store.set(terminalStatusAtom, { h: parked, a: info({ status: "working", needsInput: true }), b: parked });
await tick();
is("the blocked lane stops", lane("01-a").state, "blocked");
is("it is reported once", run().alerts.length, 1);
is("the sibling keeps going", lane("02-b").state, "running");
await tick();
await tick();
is("the sibling finishes its last step", lane("02-b").state, "done");
is("the hub still waits on the blocked lane", lane("hub").cursor, "work");
is("a run with a blocked lane is not done", run().status, "running");

console.log(failed === 0 ? "workflowStore: ok" : `workflowStore: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
