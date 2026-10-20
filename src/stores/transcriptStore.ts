import { atom } from "jotai";
import { atomFamily } from "jotai/utils";
import { place, type GraphEdge, type GraphNode } from "./termGraphStore";

export type Pulse = { id: number; edgeId: string; reverse: boolean; color: string; at: number };

export type Transcript = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  done: string[];
  names: Record<string, string>;
  // MCP calls still waiting on their result: toolUseId → edge the reply pulses back along.
  calls: Record<string, string>;
  pulses: Pulse[];
};

export const PULSE_MS = 900;

const ROOT: GraphNode = { id: "main", title: "claude", kind: "session", x: 0, y: 0 };
const EMPTY: Transcript = { nodes: [ROOT], edges: [], done: [], names: {}, calls: {}, pulses: [] };

const COLORS = {
  spawn: "var(--theme-accent)",
  read: "var(--theme-fg-muted)",
  write: "var(--theme-accent)",
  message: "var(--theme-accent)",
  mcp: "var(--theme-accent)",
};

const basename = (p: string) => p.split("/").pop() || p;

let pulseSeq = 0;

// Pure so the check can replay a session without React.
// quiet skips pulses, so replaying a long session on open doesn't fire hundreds at once.
export function applyEvents(t: Transcript, events: TranscriptEvent[], now: number, quiet = false): Transcript {
  const nodes = new Map(t.nodes.map((n) => [n.id, n]));
  let edges = [...t.edges];
  const done = new Set(t.done);
  const names = { ...t.names };
  const calls = { ...t.calls };
  const pulses = t.pulses.filter((p) => now - p.at < PULSE_MS * 2);
  const unplaced = new Set<string>();

  const addNode = (n: Omit<GraphNode, "x" | "y">) => {
    const prev = nodes.get(n.id);
    nodes.set(n.id, { ...prev, ...n, x: prev?.x ?? 0, y: prev?.y ?? 0 });
    if (!prev) unplaced.add(n.id);
  };
  // A subagent's own events can arrive before the spawn that names it.
  const ensureAgent = (id: string) => {
    if (!nodes.has(id)) {
      addNode({ id, title: "agent", kind: "agent" });
      link("main", id);
    }
  };
  const link = (from: string, to: string) => {
    const id = `${from}->${to}`;
    if (!edges.some((e) => e.id === id)) edges.push({ id, from, to });
    return id;
  };
  const pulse = (edgeId: string, reverse: boolean, color: string) =>
    !quiet && pulses.push({ id: ++pulseSeq, edgeId, reverse, color, at: now });

  for (const e of events) {
    ensureAgent(e.from);
    if (e.type !== "done") done.delete(e.from);
    switch (e.type) {
      case "spawn": {
        addNode({ id: e.id, title: e.title, kind: e.kind });
        if (e.name) names[e.name] = e.id;
        if (e.from !== "main") edges = edges.filter((x) => x.id !== `main->${e.id}`);
        pulse(link(e.from, e.id), false, COLORS.spawn);
        break;
      }
      case "read":
      case "write": {
        const id = `file:${e.file}`;
        addNode({ id, title: basename(e.file), kind: "file", file: e.file });
        pulse(link(e.from, id), e.type === "read", COLORS[e.type]);
        break;
      }
      case "message": {
        const to = names[e.to] ?? (nodes.has(e.to) ? e.to : null);
        if (to) pulse(link(e.from, to), false, COLORS.message);
        break;
      }
      case "tool": {
        const n = nodes.get(e.from)!;
        nodes.set(e.from, { ...n, description: e.name });
        break;
      }
      case "mcp": {
        const id = `mcp:${e.server}`;
        addNode({ id, title: e.server, kind: "mcp", description: e.tool });
        calls[e.id] = link(e.from, id);
        pulse(calls[e.id], false, COLORS.mcp);
        break;
      }
      case "result": {
        const edgeId = calls[e.id];
        if (!edgeId) break;
        delete calls[e.id];
        pulse(edgeId, true, COLORS.mcp);
        break;
      }
      case "done": {
        done.add(e.from);
        const n = nodes.get(e.from)!;
        nodes.set(e.from, { ...n, description: undefined });
        const up = edges.find((x) => x.to === e.from);
        if (up) pulse(up.id, true, COLORS.spawn);
        break;
      }
    }
  }

  const all = [...nodes.values()];
  return { nodes: place(all, edges, unplaced), edges, done: [...done], names, calls, pulses };
}

export const transcriptsAtom = atom<Record<string, Transcript>>({});

export const transcriptAtom = atomFamily((termId: string) => atom((get) => get(transcriptsAtom)[termId] ?? EMPTY));

export const applyTailEventsAtom = atom(
  null,
  (get, set, payload: { termId: string; events: TranscriptEvent[]; replay: boolean }) => {
    const all = get(transcriptsAtom);
    const next = applyEvents(all[payload.termId] ?? EMPTY, payload.events, Date.now(), payload.replay);
    set(transcriptsAtom, { ...all, [payload.termId]: next });
  },
);

export const resetTranscriptAtom = atom(null, (get, set, termId: string) => {
  const { [termId]: _, ...rest } = get(transcriptsAtom);
  set(transcriptsAtom, rest);
});
