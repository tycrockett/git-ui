import { atom } from "jotai";
import { atomFamily } from "jotai/utils";
import type { GraphEdge } from "./termGraphStore";

// Files share the tools column: a Read or Edit is a tool call that names its file.
export type Column = "root" | "tool" | "agent" | "mcp";

export type CardNode = {
  id: string;
  column: Column;
  title: string;
  kind?: string;
  detail?: string;
  file?: string;
  parent?: string;
};

export type PulseKind = "spawn" | "read" | "write" | "message" | "mcp" | "tool";

export type Pulse = { id: number; edgeId: string; reverse: boolean; kind: PulseKind; color: string; at: number };

export type Transcript = {
  // In order of first appearance, which is the order each column stacks in.
  nodes: CardNode[];
  edges: GraphEdge[];
  done: string[];
  names: Record<string, string>;
  // Tool and MCP calls still waiting on their result: toolUseId → edge the reply pulses back along.
  calls: Record<string, string>;
  // Node id → seq of the last event that touched it; columns sort on it, newest first.
  touched: Record<string, number>;
  seq: number;
  pulses: Pulse[];
};

export const PULSE_MS = 900;

const ROOT: CardNode = { id: "main", column: "root", title: "claude" };
export const EMPTY_TRANSCRIPT: Transcript = {
  nodes: [ROOT],
  edges: [],
  done: [],
  names: {},
  calls: {},
  touched: {},
  seq: 0,
  pulses: [],
};

const COLORS: Record<PulseKind, string> = {
  spawn: "var(--theme-accent)",
  read: "var(--theme-fg-muted)",
  write: "var(--theme-accent)",
  message: "var(--theme-accent)",
  mcp: "var(--theme-accent)",
  tool: "var(--theme-fg-muted)",
};

const basename = (p: string) => p.split("/").pop() || p;
const dirname = (p: string) => p.split("/").slice(0, -1).join("/");

let pulseSeq = 0;

// Pure so the check can replay a session without React.
// quiet skips pulses, so replaying a long session on open doesn't fire hundreds at once.
export function applyEvents(t: Transcript, events: TranscriptEvent[], now: number, quiet = false): Transcript {
  const nodes = new Map(t.nodes.map((n) => [n.id, n]));
  let edges = [...t.edges];
  const done = new Set(t.done);
  const names = { ...t.names };
  const calls = { ...t.calls };
  const touched = { ...t.touched };
  let seq = t.seq;
  const touch = (id: string) => (touched[id] = ++seq);
  const pulses = t.pulses.filter((p) => now - p.at < PULSE_MS * 2);

  const upsert = (n: CardNode) => nodes.set(n.id, { ...nodes.get(n.id), ...n });
  const set = (id: string, patch: Partial<CardNode>) => nodes.set(id, { ...nodes.get(id)!, ...patch });
  const link = (from: string, to: string) => {
    const id = `${from}->${to}`;
    if (!edges.some((e) => e.id === id)) edges.push({ id, from, to });
    return id;
  };
  // A subagent's own events can arrive before the spawn that names it.
  const ensureAgent = (id: string) => {
    if (nodes.has(id)) return;
    upsert({ id, column: "agent", title: "agent", kind: "agent", parent: "main" });
    link("main", id);
  };
  const pulse = (edgeId: string, reverse: boolean, kind: PulseKind) =>
    !quiet && pulses.push({ id: ++pulseSeq, edgeId, reverse, kind, color: COLORS[kind], at: now });

  for (const e of events) {
    ensureAgent(e.from);
    if (e.type !== "done") done.delete(e.from);
    touch(e.from);
    switch (e.type) {
      case "spawn": {
        upsert({ id: e.id, column: "agent", title: e.title, kind: e.kind, parent: e.from });
        if (e.name) names[e.name] = e.id;
        if (e.from !== "main") edges = edges.filter((x) => x.id !== `main->${e.id}`);
        touch(e.id);
        pulse(link(e.from, e.id), false, "spawn");
        break;
      }
      case "read":
      case "write": {
        const id = `tool:${e.tool}:${e.file}`;
        upsert({ id, column: "tool", kind: e.tool, title: basename(e.file), detail: dirname(e.file), file: e.file });
        touch(id);
        pulse(link(e.from, id), e.type === "read", e.type);
        break;
      }
      case "message": {
        const to = names[e.to] ?? (nodes.has(e.to) ? e.to : null);
        if (!to) break;
        touch(to);
        pulse(link(e.from, to), false, "message");
        break;
      }
      case "tool": {
        set(e.from, { detail: e.name });
        const id = `tool:${e.name}`;
        upsert({ id, column: "tool", title: e.name, detail: e.detail || undefined });
        touch(id);
        calls[e.id] = link(e.from, id);
        pulse(calls[e.id], false, "tool");
        break;
      }
      case "mcp": {
        const id = `mcp:${e.server}`;
        upsert({ id, column: "mcp", title: e.server, detail: e.tool });
        touch(id);
        calls[e.id] = link(e.from, id);
        pulse(calls[e.id], false, "mcp");
        break;
      }
      case "result": {
        const edgeId = calls[e.id];
        if (!edgeId) break;
        delete calls[e.id];
        const to = edges.find((x) => x.id === edgeId)!.to;
        touch(to);
        pulse(edgeId, true, nodes.get(to)?.column === "mcp" ? "mcp" : "tool");
        break;
      }
      case "done": {
        done.add(e.from);
        set(e.from, { detail: undefined });
        const up = edges.find((x) => x.to === e.from);
        if (up) pulse(up.id, true, "spawn");
        break;
      }
    }
  }

  return { nodes: [...nodes.values()], edges, done: [...done], names, calls, touched, seq, pulses };
}

export type Columns = Record<Exclude<Column, "root">, CardNode[]> & { root: CardNode };

// Each column newest-touched first.
export function columns(t: Transcript): Columns {
  const by = (c: Column) =>
    t.nodes.filter((n) => n.column === c).sort((a, b) => (t.touched[b.id] ?? 0) - (t.touched[a.id] ?? 0));
  return { root: t.nodes.find((n) => n.column === "root")!, tool: by("tool"), agent: by("agent"), mcp: by("mcp") };
}

export const transcriptsAtom = atom<Record<string, Transcript>>({});

export const transcriptAtom = atomFamily((termId: string) => atom((get) => get(transcriptsAtom)[termId] ?? EMPTY_TRANSCRIPT));

export const applyTailEventsAtom = atom(
  null,
  (get, set, payload: { termId: string; events: TranscriptEvent[]; replay: boolean }) => {
    const all = get(transcriptsAtom);
    const next = applyEvents(all[payload.termId] ?? EMPTY_TRANSCRIPT, payload.events, Date.now(), payload.replay);
    set(transcriptsAtom, { ...all, [payload.termId]: next });
  },
);

export const resetTranscriptAtom = atom(null, (get, set, termId: string) => {
  const { [termId]: _, ...rest } = get(transcriptsAtom);
  set(transcriptsAtom, rest);
});
