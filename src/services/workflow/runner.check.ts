// npx esbuild src/services/workflow/runner.check.ts --bundle --platform=node --banner:js="globalThis.window={};" --outfile=/tmp/runner.cjs && node /tmp/runner.cjs
import { laneAdvance, newLane, nextStep, fill, SETTLE_MS, type Lane, type Step, type Workflow } from "./runner";
import { parseVerdict } from "./judge";
import type { TermInfo } from "../../stores/editorStore";

const info = (o: Partial<TermInfo>): TermInfo => ({
  status: "idle",
  label: "",
  needsInput: false,
  claudePid: null,
  lastOutputAt: 0,
  ...o,
});

const parked = info({ status: "working", claudePid: 7 });
const thinking = info({ status: "claude", claudePid: 7 });

let failed = 0;
const is = (what: string, got: unknown, want: unknown) => {
  if (got !== want) {
    console.error(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    failed += 1;
  }
};

const send: Step = { id: "impl", kind: "send", target: "lane", text: "/implement all" };
const waiting = (o: Partial<Lane> = {}): Lane => ({ ...newLane("01-foo", "/wt/01-foo", "impl", "work", 0), phase: "wait", ...o });

is("a lane at a ready terminal enters", laneAdvance(newLane("01-foo", "/p", "impl", null, 0), send, parked, 0).act, "enter");
is("a lane at a busy terminal waits to enter", laneAdvance(newLane("01-foo", "/p", "impl", null, 0), send, thinking, 0).act, "none");

// The settle: a step is not done because the prompt is back, it is done because the
// prompt came back after the work. One tick of `ready` is the turn not having started.
let lane = waiting();
let out = laneAdvance(lane, send, thinking, 1500);
is("streaming is not done", out.act, "none");
is("streaming is remembered", out.lane.seenBusy, true);
out = laneAdvance(out.lane, send, parked, 3000);
is("one ready tick is not enough", out.act, "none");
out = laneAdvance(out.lane, send, parked, 4500);
is("two ready ticks after busy advances", out.act, "advance");

// A command that finishes inside one poll is never seen busy; without the floor it
// would sit at `ready` forever.
out = laneAdvance(waiting(), send, parked, 1500);
is("never busy, still early", out.act, "none");
out = laneAdvance(waiting(), send, parked, SETTLE_MS + 1);
is("never busy, past the floor", out.act, "advance");

// needsInput is claude's own dialog: it halts this lane and is never answered for them.
out = laneAdvance(waiting(), send, info({ status: "working", claudePid: 7, needsInput: true }), 3000);
is("a dialog blocks the lane", out.act, "alert");
is("a blocked lane stops running", out.lane.state, "blocked");
is("a blocked lane does not advance again", laneAdvance(out.lane, send, parked, 9000).act, "none");

// A terminal missing from one poll is a terminal still spawning, not a dead one.
out = laneAdvance(waiting(), send, undefined, 3000);
is("a missing terminal gets a grace", out.act, "none");
out = laneAdvance(waiting(), send, undefined, 20000);
is("a missing terminal eventually drops", out.act, "drop");
is("a dropped lane is gone", out.lane.state, "gone");

const pause: Step = { id: "merge", kind: "pause", say: "merge it" };
is("pause never advances itself", laneAdvance(waiting({ cursor: "merge" }), pause, parked, 999999).act, "none");

is("a timeout alerts rather than advancing", laneAdvance(waiting(), { ...send, timeoutMs: 1000 }, thinking, 5000).act, "alert");

is("a lane past its last step is done", laneAdvance(waiting(), undefined, parked, 0).lane.state, "done");

const wf: Workflow = {
  id: "w",
  name: "w",
  steps: [send],
  edges: [
    { from: "chain", to: "work", when: "ready" },
    { from: "chain", to: "ff", when: "!ready" },
    { from: "work", to: "pr" },
  ],
};
is("a guarded edge takes the true branch", nextStep(wf, "chain", { ready: ["01-foo"] }), "work");
is("an empty list is not ready", nextStep(wf, "chain", { ready: [] }), "ff");
is("a negated guard passes when unset", nextStep(wf, "chain", {}), "ff");
is("an unguarded edge always passes", nextStep(wf, "work", {}), "pr");
is("the last step has no successor", nextStep(wf, "pr", {}), null);

is(
  "text carries the lane and the run's vars",
  fill("gh pr create --base {base} --head {branch}", { base: "main" }, waiting()),
  "gh pr create --base main --head 01-foo",
);
is("an unknown key is left alone", fill("{nope}", {}, waiting()), "{nope}");

// Two lanes triaged at once each get their own answer.
const scoped = { "01-foo.blocker": "yes", blocker: "" };
is("a lane reads its own verdict", nextStep({ ...wf, edges: [{ from: "impl", to: "hold", when: "blocker" }, { from: "impl", to: "pr" }] }, "impl", scoped, "01-foo"), "hold");
is("a sibling lane reads its own", nextStep({ ...wf, edges: [{ from: "impl", to: "hold", when: "blocker" }, { from: "impl", to: "pr" }] }, "impl", scoped, "02-bar"), "pr");

is("the last json object wins", JSON.stringify(parseVerdict('maybe {"ready": []} then {"ready": ["01-foo"]}', ["ready"])), '{"ready":["01-foo"]}');
is("prose with no json has no verdict", parseVerdict("I could not tell.", ["ready"]), null);
is("a key the judge skipped is not invented", JSON.stringify(parseVerdict('{"ready": ["a"]}', ["ready", "base"])), '{"ready":["a"]}');

console.log(failed === 0 ? "runner: ok" : `runner: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
