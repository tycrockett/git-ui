import { atom, getDefaultStore } from "jotai";
import { settingsAtom } from "./directoryStore";
import { openWorkspaceTerminalAtom, terminalStatusAtom, terminalsByWorkspaceAtom } from "./editorStore";
import { byRecency, queueWrite } from "./terminalSendStore";
import { getWorktreeForBranch } from "../services/git/gitWorktreeOperations";
import { briefText, judgeTail, parseVerdict } from "../services/workflow/judge";
import { CUT_PROJECT } from "../services/workflow/defaults";
import {
  HUB,
  fill,
  laneAdvance,
  newLane,
  nextStep,
  type Alert,
  type Lane,
  type Run,
  type Step,
  type Workflow,
} from "../services/workflow/runner";

export const workflowsAtom = atom<Workflow[]>([]);
export const runsAtom = atom<Run[]>([]);

// The group the Agents panel opens on, set by whoever opened it.
export const agentsGroupAtom = atom<string>("");

export const liveRunAtom = atom((get) => get(runsAtom).find((r) => r.status !== "done") ?? null);

const findRun = (runs: Run[], id: string) => runs.find((r) => r.id === id);

const stepTo = (lane: Lane, to: string | null, now: number): Lane =>
  to
    ? { ...lane, cursor: to, phase: "enter", since: now, seenBusy: false, readyTicks: 0 }
    : { ...lane, state: "done", since: now };

const withRun = (runs: Run[], id: string, f: (r: Run) => Run): Run[] =>
  runs.map((r) => (r.id === id ? f(r) : r));

export const patchLaneAtom = atom(null, (get, set, p: { runId: string; lane: Lane }) => {
  set(runsAtom, withRun(get(runsAtom), p.runId, (r) => ({ ...r, lanes: { ...r.lanes, [p.lane.branch]: p.lane } })));
});

export const alertAtom = atom(null, (get, set, p: { runId: string; alert: Alert }) => {
  set(runsAtom, withRun(get(runsAtom), p.runId, (r) => ({ ...r, alerts: [...r.alerts, p.alert] })));
});

export const setVarsAtom = atom(null, (get, set, p: { runId: string; vars: Record<string, string | string[]> }) => {
  set(runsAtom, withRun(get(runsAtom), p.runId, (r) => ({ ...r, vars: { ...r.vars, ...p.vars } })));
});

// A fanout that lands no lanes still has to let its parent past, or the run stalls on a
// chain whose worktrees were never cut.
export const addLanesAtom = atom(
  null,
  (get, set, p: { runId: string; parent: string; from: string; lanes: Lane[] }) => {
    const run = findRun(get(runsAtom), p.runId);
    if (!run) return;
    const wf = get(workflowsAtom).find((w) => w.id === run.workflowId);
    const now = Date.now();
    const kept = Object.fromEntries(Object.entries(run.lanes).filter(([, l]) => l.from !== p.from));
    const parent = run.lanes[p.parent];
    const lanes: Record<string, Lane> = { ...kept };
    for (const lane of p.lanes) lanes[lane.branch] = lane;
    if (!p.lanes.length && parent && wf) lanes[p.parent] = stepTo(parent, nextStep(wf, parent.cursor, run.vars, parent.branch), now);
    set(runsAtom, withRun(get(runsAtom), p.runId, (r) => ({ ...r, lanes })));
  },
);

export const startRunAtom = atom(
  null,
  (get, set, p: { workflowId: string; repoPath: string; group: string }): string | null => {
    const wf = get(workflowsAtom).find((w) => w.id === p.workflowId);
    if (!wf?.steps.length) return null;
    const now = Date.now();
    const run: Run = {
      id: `${p.group}:${now}`,
      workflowId: wf.id,
      repoPath: p.repoPath,
      group: p.group,
      status: "running",
      vars: {},
      lanes: { [HUB]: newLane(HUB, p.repoPath, wf.steps[0].id, null, now) },
      alerts: [],
      hubSession: null,
      startedAt: now,
    };
    set(runsAtom, [...get(runsAtom).filter((r) => !(r.group === p.group && r.status !== "done")), run]);
    return run.id;
  },
);

export const setRunStatusAtom = atom(null, (get, set, p: { runId: string; status: Run["status"] }) => {
  set(runsAtom, withRun(get(runsAtom), p.runId, (r) => ({ ...r, status: p.status })));
});

// Clearing a block retries the step rather than skipping it: the dialog the user just
// answered is usually the step's own prompt.
export const resumeLaneAtom = atom(null, (get, set, p: { runId: string; branch: string; skip?: boolean }) => {
  const run = findRun(get(runsAtom), p.runId);
  const lane = run?.lanes[p.branch];
  if (!run || !lane) return;
  const wf = get(workflowsAtom).find((w) => w.id === run.workflowId);
  const now = Date.now();
  const back: Lane = p.skip && wf
    ? { ...stepTo(lane, nextStep(wf, lane.cursor, run.vars, lane.branch), now), state: "running" }
    : { ...lane, state: "running", phase: "wait", since: now, seenBusy: false, readyTicks: 0 };
  set(runsAtom, withRun(get(runsAtom), p.runId, (r) => ({
    ...r,
    lanes: { ...r.lanes, [p.branch]: back },
    alerts: r.alerts.filter((a) => a.branch !== p.branch),
  })));
});

export const judgeDoneAtom = atom(
  null,
  (get, set, p: { runId: string; branch: string; vars: Record<string, string | string[]> | null; error?: string | null }) => {
    const run = findRun(get(runsAtom), p.runId);
    const lane = run?.lanes[p.branch];
    if (!run || !lane) return;
    const now = Date.now();
    if (!p.vars) {
      set(runsAtom, withRun(get(runsAtom), p.runId, (r) => ({
        ...r,
        lanes: { ...r.lanes, [p.branch]: { ...lane, state: "blocked" } },
        alerts: [...r.alerts, { branch: p.branch, text: p.error || "The judge returned no verdict.", at: now }],
      })));
      return;
    }
    const wf = get(workflowsAtom).find((w) => w.id === run.workflowId);
    const scoped = Object.fromEntries(
      Object.entries(p.vars).map(([k, v]) => [p.branch === HUB ? k : `${p.branch}.${k}`, v]),
    );
    const vars = { ...run.vars, ...scoped };
    set(runsAtom, withRun(get(runsAtom), p.runId, (r) => ({
      ...r,
      vars,
      lanes: { ...r.lanes, [p.branch]: stepTo(lane, wf ? nextStep(wf, lane.cursor, vars, p.branch) : null, now) },
    })));
  },
);

export const setHubSessionAtom = atom(null, (get, set, p: { runId: string; sessionId: string }) => {
  set(runsAtom, withRun(get(runsAtom), p.runId, (r) => (r.hubSession ? r : { ...r, hubSession: p.sessionId })));
});

type Job = { runId: string; branch: string; returns: string[]; text: string };
const judgeJobs = new Map<string, Job>();

const textOf = (event: any): string =>
  (event?.message?.content || [])
    .filter((b: any) => b?.type === "text" && typeof b.text === "string")
    .map((b: any) => b.text)
    .join("\n");

async function startJudge(runId: string, lane: Lane, step: Step & { kind: "judge" }) {
  const store = getDefaultStore();
  const run = findRun(store.get(runsAtom), runId);
  if (!run) return;
  const status = store.get(terminalStatusAtom);
  const parts: string[] = [];
  for (const read of step.reads) {
    const targets = read === "hub" ? [run.lanes[HUB]] : Object.values(run.lanes).filter((l) => l.branch !== HUB);
    for (const t of targets) {
      const pid = t?.sessionId ? status[t.sessionId]?.claudePid : null;
      if (!t || !pid) continue;
      parts.push(briefText(t.branch, await window.claude.sessionBrief(pid)));
    }
  }
  const jobId = `${runId}:${lane.branch}:${lane.cursor}:${Date.now()}`;
  judgeJobs.set(jobId, { runId, branch: lane.branch, returns: step.returns, text: "" });
  const prompt = [step.prompt, parts.join("\n\n"), judgeTail(step.returns)].filter(Boolean).join("\n\n");
  const res = await window.agents.run(jobId, run.repoPath, prompt, run.hubSession);
  if (res?.error) {
    judgeJobs.delete(jobId);
    store.set(judgeDoneAtom, { runId, branch: lane.branch, vars: null, error: res.error });
  }
}

const inflight = new Set<string>();

async function openLane(set: (a: any, ...b: any[]) => any, runId: string, lane: Lane) {
  try {
    const sessionId = await set(openWorkspaceTerminalAtom, lane.path);
    const command = getDefaultStore().get(settingsAtom).agentCommand || "c";
    await queueWrite(sessionId, command + "\r");
    set(patchLaneAtom, { runId, lane: { ...lane, sessionId, spawned: true, since: Date.now() } });
  } catch {
    set(patchLaneAtom, { runId, lane: { ...lane, state: "gone" } });
  }
}

async function openFanout(set: (a: any, ...b: any[]) => any, runId: string, step: Step & { kind: "fanout" }, parent: Lane) {
  const run = findRun(getDefaultStore().get(runsAtom), runId);
  if (!run) return;
  const raw = run.vars[step.from];
  const branches = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const now = Date.now();
  const lanes: Lane[] = [];
  for (const branch of branches) {
    const path = await getWorktreeForBranch(branch, run.repoPath).catch(() => null);
    if (!path) {
      set(alertAtom, { runId, alert: { branch, text: `No worktree for ${branch} — run /bolt setup deps.`, at: now } });
      continue;
    }
    lanes.push(newLane(branch, path, step.body, step.id, now));
  }
  set(addLanesAtom, { runId, parent: parent.branch, from: step.id, lanes });
}

export const advanceRunsAtom = atom(null, (get, set) => {
  const runs = get(runsAtom);
  if (!runs.some((r) => r.status === "running")) return;
  const wfs = get(workflowsAtom);
  const status = get(terminalStatusAtom);
  const byWs = get(terminalsByWorkspaceAtom);
  const now = Date.now();
  let dirty = false;
  // A helper that writes state must not run inside the map: its set would land before
  // this tick's own commit and be overwritten by it.
  const after: Array<() => void> = [];

  const next = runs.map((run) => {
    if (run.status !== "running") return run;
    const wf = wfs.find((w) => w.id === run.workflowId);
    if (!wf) return run;

    const lanes: Record<string, Lane> = { ...run.lanes };
    const alerts = [...run.alerts];
    let touched = false;

    for (const lane of Object.values(run.lanes)) {
      if (lane.state !== "running") continue;
      const key = `${run.id}:${lane.branch}`;
      if (inflight.has(key)) continue;

      if (!lane.sessionId) {
        const live = byRecency(byWs[lane.path] || [], status);
        // The hub joins the session the user is already sitting in; a branch lane gets
        // its own, started the way startAgents starts one.
        if (lane.branch === HUB && live.length) {
          lanes[lane.branch] = { ...lane, sessionId: live[0].sessionId, since: now };
          touched = true;
          continue;
        }
        inflight.add(key);
        after.push(() => void openLane(set, run.id, lane).finally(() => inflight.delete(key)));
        continue;
      }

      const sessionId = lane.sessionId;
      const step = wf.steps.find((s) => s.id === lane.cursor);
      const ticked = laneAdvance(lane, step, status[sessionId], now);
      let cur = ticked.lane;

      if (ticked.act === "enter" && step) {
        if (step.kind === "send") {
          void queueWrite(sessionId, fill(step.text, run.vars, cur) + "\r");
        } else if (step.kind === "fanout") {
          inflight.add(key);
          const at = cur;
          after.push(() => void openFanout(set, run.id, step, at).finally(() => inflight.delete(key)));
        } else if (step.kind === "judge") {
          const at = cur;
          after.push(() => void startJudge(run.id, at, step));
        }
        cur = { ...cur, phase: "wait", since: now, seenBusy: false, readyTicks: 0 };
      } else if (ticked.act === "advance") {
        cur = stepTo(cur, nextStep(wf, cur.cursor, run.vars, cur.branch), now);
      } else if (ticked.act === "alert") {
        const text = `${cur.cursor} is waiting on you.`;
        alerts.push({ branch: cur.branch, text, at: now });
        void window.lifecycle.notify(`${cur.branch} stopped`, text);
      }

      if (cur !== lane) {
        lanes[cur.branch] = cur;
        touched = true;
      }
    }

    for (const lane of Object.values(lanes)) {
      if (lane.state !== "running" || lane.phase !== "wait") continue;
      const step = wf.steps.find((s) => s.id === lane.cursor);
      if (step?.kind !== "fanout") continue;
      const kids = Object.values(lanes).filter((l) => l.from === step.id);
      if (kids.length && kids.every((k) => k.state === "done" || k.state === "gone")) {
        lanes[lane.branch] = stepTo(lane, nextStep(wf, lane.cursor, run.vars, lane.branch), now);
        touched = true;
      }
    }

    // Not gated on `touched`: the last lane often finishes down an async path -- a
    // fanout join, a judge's verdict -- and nothing would notice the run had ended.
    const done = Object.values(lanes).every((l) => l.state === "done" || l.state === "gone");
    if (!touched && !done) return run;
    dirty = true;
    return { ...run, lanes, alerts, status: done ? ("done" as const) : run.status };
  });

  if (dirty) set(runsAtom, next);
  for (const f of after) f();
});

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let ready = false;

export function flushWorkflowSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!ready) return;
  const store = getDefaultStore();
  window.store.write("workflows.json", {
    workflows: store.get(workflowsAtom),
    runs: store.get(runsAtom).filter((r) => r.status !== "done"),
  });
}

export function debouncedSaveWorkflows() {
  if (!ready) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushWorkflowSave, 500);
}

export function initWorkflowListeners() {
  const store = getDefaultStore();
  window.agents.onEvent(({ jobId, event }) => {
    const job = judgeJobs.get(jobId);
    if (!job) return;
    if (event?.type === "system" && event?.session_id) {
      store.set(setHubSessionAtom, { runId: job.runId, sessionId: event.session_id });
    } else if (event?.type === "assistant") {
      job.text += textOf(event) + "\n";
    } else if (event?.type === "result" && typeof event.result === "string") {
      job.text += event.result;
    } else if (event?.type === "done") {
      judgeJobs.delete(jobId);
      const vars = parseVerdict(job.text, job.returns);
      store.set(judgeDoneAtom, { runId: job.runId, branch: job.branch, vars, error: event.error });
    }
  });
  window.addEventListener("beforeunload", flushWorkflowSave);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushWorkflowSave();
  });
}

export const loadWorkflowsAtom = atom(null, async (_get, set) => {
  try {
    const saved = await window.store.read("workflows.json");
    const library = Array.isArray(saved?.workflows) ? (saved.workflows as Workflow[]) : [];
    set(workflowsAtom, library.length ? library : [CUT_PROJECT]);
    // A run resumes at the step it was on, but never mid-write: every lane re-enters.
    if (Array.isArray(saved?.runs))
      set(
        runsAtom,
        (saved.runs as Run[]).map((r) => ({
          ...r,
          lanes: Object.fromEntries(
            Object.entries(r.lanes).map(([k, l]) => [k, { ...l, sessionId: null, seenBusy: false, readyTicks: 0 }]),
          ),
        })),
      );
  } catch {
    // No library yet.
  }
  ready = true;
});
