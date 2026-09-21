import { readiness } from "../../stores/terminalSendStore";
import type { TermInfo } from "../../stores/editorStore";

export type Step =
  | { id: string; kind: "send"; target: "hub" | "lane"; text: string; settleMs?: number; timeoutMs?: number }
  | { id: string; kind: "judge"; prompt: string; reads: ("hub" | "lane")[]; returns: string[] }
  | { id: string; kind: "fanout"; from: string; body: string }
  | { id: string; kind: "pause"; say: string };

export type Edge = { from: string; to: string; when?: string };

export type Workflow = {
  id: string;
  name: string;
  steps: Step[];
  edges: Edge[];
  positions?: Record<string, { x: number; y: number }>;
};

export type LaneState = "running" | "blocked" | "done" | "gone";

export type Lane = {
  branch: string;
  path: string;
  sessionId: string | null;
  cursor: string;
  phase: "enter" | "wait";
  state: LaneState;
  since: number;
  seenBusy: boolean;
  readyTicks: number;
  from: string | null;
  spawned: boolean;
};

export type Alert = { branch: string; text: string; at: number };

export type Run = {
  id: string;
  workflowId: string;
  repoPath: string;
  group: string;
  status: "running" | "paused" | "done";
  vars: Record<string, string | string[]>;
  lanes: Record<string, Lane>;
  alerts: Alert[];
  hubSession: string | null;
  startedAt: number;
};

export const HUB = "hub";

// A step whose command outruns the 1.5s poll is never seen busy, so the settle has a
// floor as well as a tick count -- `echo one` and a booting claude both land here.
export const SETTLE_MS = 6000;
const READY_TICKS = 2;
const GONE_MS = 8000;

export type Act = "none" | "enter" | "advance" | "alert" | "drop";

export const truthy = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : !!v);

// A judge answers about one lane, so its verdict is stored as `<branch>.<key>` and read
// back here -- two lanes triaged at once would otherwise overwrite each other's answer.
export const lookup = (vars: Record<string, unknown>, key: string, branch?: string): unknown =>
  branch !== undefined && `${branch}.${key}` in vars ? vars[`${branch}.${key}`] : vars[key];

export function nextStep(
  wf: Workflow,
  from: string,
  vars: Record<string, unknown>,
  branch?: string,
): string | null {
  for (const e of wf.edges) {
    if (e.from !== from) continue;
    if (!e.when) return e.to;
    const negated = e.when.startsWith("!");
    const key = negated ? e.when.slice(1) : e.when;
    if (truthy(lookup(vars, key, branch)) !== negated) return e.to;
  }
  return null;
}

export function fill(text: string, vars: Record<string, unknown>, lane: Lane): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => {
    if (key === "branch") return lane.branch;
    if (key === "path") return lane.path;
    const v = lookup(vars, key, lane.branch);
    if (Array.isArray(v)) return v.join(", ");
    return v === undefined || v === null ? whole : String(v);
  });
}

// Only ever called for a lane that already has a terminal: a lane with no sessionId is
// waiting on its spawn, not on its step.
export function laneAdvance(
  lane: Lane,
  step: Step | undefined,
  info: TermInfo | undefined,
  now: number,
): { lane: Lane; act: Act } {
  if (lane.state !== "running") return { lane, act: "none" };
  if (!step) return { lane: { ...lane, state: "done" }, act: "none" };

  const r = readiness(info);
  if (r === "gone")
    return now - lane.since > GONE_MS ? { lane: { ...lane, state: "gone" }, act: "drop" } : { lane, act: "none" };
  if (r === "blocked") return { lane: { ...lane, state: "blocked" }, act: "alert" };

  if (lane.phase === "enter") return r === "ready" ? { lane, act: "enter" } : { lane, act: "none" };

  // pause waits on the user, judge on its verdict, fanout on its lanes.
  if (step.kind !== "send") return { lane, act: "none" };

  if (step.timeoutMs && now - lane.since > step.timeoutMs)
    return { lane: { ...lane, state: "blocked" }, act: "alert" };

  // Identity is the change signal the store persists on, so a tick that learns nothing
  // must hand the same lane back.
  if (r !== "ready")
    return lane.seenBusy && lane.readyTicks === 0
      ? { lane, act: "none" }
      : { lane: { ...lane, seenBusy: true, readyTicks: 0 }, act: "none" };

  const ticks = lane.readyTicks + 1;
  const settled = lane.seenBusy ? ticks >= READY_TICKS : now - lane.since > (step.settleMs ?? SETTLE_MS);
  return settled ? { lane, act: "advance" } : { lane: { ...lane, readyTicks: ticks }, act: "none" };
}

export const newLane = (branch: string, path: string, cursor: string, from: string | null, now: number): Lane => ({
  branch,
  path,
  sessionId: null,
  cursor,
  phase: "enter",
  state: "running",
  since: now,
  seenBusy: false,
  readyTicks: 0,
  from,
  spawned: false,
});
