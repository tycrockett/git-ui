import { atom } from "jotai";
import { atomFamily } from "jotai/utils";
import type { GraphEdge } from "./termGraphStore";

// Agents call tools (built-in or MCP, whose ids start with "mcp:"), and file tools reach their files.
export type Column = "root" | "agent" | "tool" | "file";

export type CardNode = {
  id: string;
  column: Column;
  title: string;
  kind?: string;
  detail?: string;
  file?: string;
  parent?: string;
  // The tail of what this agent last wrote.
  said?: string;
  // The worktree branch this agent is on, when it isn't the session's own.
  branch?: string;
};

// A background shell or Monitor, drawn as a square in its owner's dot cluster until it ends.
export type Task = { owner: string; kind: string; title: string; detail?: string; said?: string; done?: boolean };

export type PulseKind = "spawn" | "read" | "write" | "message" | "mcp" | "tool";

// delay staggers the hops of one call, so agent → Read → file plays as a chain.
export type Pulse = { id: number; edgeId: string; reverse: boolean; kind: PulseKind; color: string; at: number; delay: number };

// A call waiting on its result: the agent → tool edge, plus the tool → file edges for a read or write.
export type Call = { edge: string; files?: string[]; kind: "read" | "write" | "tool" | "mcp" | "message" };

// One per kind, shown in a row under the agents: the latest one seen, and how many.
export type Chip = { kind: Extract<TranscriptEvent, { type: "chip" }>["kind"]; title: string; detail?: string; url?: string; count: number; at: number };

export type Transcript = {
  // In order of first appearance, which is the order each column stacks in.
  nodes: CardNode[];
  edges: GraphEdge[];
  done: string[];
  names: Record<string, string>;
  // toolUseId → the call still waiting on its result.
  calls: Record<string, Call>;
  // toolUseId → the background task it started.
  tasks: Record<string, Task>;
  // Node id → seq of the last event that touched it; columns sort on it, newest first.
  touched: Record<string, number>;
  // Node id → when (ms) the last event that touched it happened, for the card's "2m ago".
  seenAt: Record<string, number>;
  seq: number;
  pulses: Pulse[];
  // Prompts sent to main while live; replays don't count, so the panel only animates new ones.
  turns: number;
  // Tool calls in a row that came back without an error.
  combo: number;
  chips: Chip[];
};

export const PULSE_MS = 500;

const ROOT: CardNode = { id: "main", column: "root", title: "claude" };
export const EMPTY_TRANSCRIPT: Transcript = {
  nodes: [ROOT],
  edges: [],
  done: [],
  names: {},
  calls: {},
  tasks: {},
  touched: {},
  seenAt: {},
  seq: 0,
  pulses: [],
  turns: 0,
  combo: 0,
  chips: [],
};

export const COLORS: Record<PulseKind, string> = {
  spawn: "var(--theme-info)",
  read: "var(--theme-warning)",
  write: "var(--theme-success)",
  message: "var(--theme-accent)",
  mcp: "var(--theme-error)",
  tool: "var(--theme-fg)",
};

const basename = (p: string) => p.split("/").pop() || p;
// The last two folders above the file; the full path is on the card's hover.
export const shortDir = (p: string) => p.split("/").slice(0, -1).filter(Boolean).slice(-2).join("/");

let pulseSeq = 0;

// Pure so the check can replay a session without React.
// quiet skips pulses, so replaying a long session on open doesn't fire hundreds at once.
export function applyEvents(t: Transcript, events: TranscriptEvent[], now: number, quiet = false): Transcript {
  const nodes = new Map(t.nodes.map((n) => [n.id, n]));
  let edges = [...t.edges];
  const done = new Set(t.done);
  const names = { ...t.names };
  const calls = { ...t.calls };
  const tasks = { ...t.tasks };
  const touched = { ...t.touched };
  let seq = t.seq;
  let turns = t.turns;
  let combo = t.combo;
  const chips = [...t.chips];
  const seenAt = { ...t.seenAt };
  let when = now;
  const touch = (id: string) => {
    touched[id] = ++seq;
    seenAt[id] = when;
  };
  const pulses = t.pulses.filter((p) => now - p.at < PULSE_MS * 4);
  // A call and its result can land in the same batch; the result's dots wait for the call's to finish.
  const late = new Map<string, number>();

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
    pulse(link("main", id), false, "spawn");
  };
  // An interrupted call never gets its result, so a new turn or a finished agent clears what it left pending.
  const dropCalls = (from: string) => {
    for (const [id, call] of Object.entries(calls)) if (call.edge.startsWith(`${from}->`)) delete calls[id];
  };
  // Planes leaving one card at once would fly in lockstep, so each extra one trails the last by a random gap.
  const launched = new Map<string, number>();
  const pulse = (edgeId: string, reverse: boolean, kind: PulseKind, delay = 0) => {
    if (quiet) return;
    const edge = edges.find((x) => x.id === edgeId);
    const key = `${edge ? (reverse ? edge.to : edge.from) : edgeId} ${delay}`;
    const prev = launched.get(key);
    const offset = prev === undefined ? 0 : prev + PULSE_MS * (0.15 + Math.random() * 0.35);
    launched.set(key, offset);
    pulses.push({ id: ++pulseSeq, edgeId, reverse, kind, color: COLORS[kind], at: now, delay: delay + offset });
  };
  const callTool = (from: string, callId: string, card: CardNode, kind: Call["kind"]) => {
    upsert(card);
    touch(card.id);
    calls[callId] = { edge: link(from, card.id), kind };
    pulse(calls[callId].edge, false, kind);
    late.set(callId, PULSE_MS);
  };
  // A call that carries on past its tool card to a resource, whose result comes back the same way.
  const reach = (callId: string, toolId: string, card: Omit<CardNode, "column">) => {
    // Reaching another tool's card (TaskOutput → Bash) leaves that card as it is.
    if (nodes.get(card.id)?.column !== "tool") upsert({ ...card, column: "file" });
    touch(card.id);
    calls[callId].files = [link(toolId, card.id)];
    pulse(calls[callId].files![0], false, calls[callId].kind, PULSE_MS);
    late.set(callId, PULSE_MS * 2);
  };

  for (const e of events) {
    when = e.at ?? now;
    // A background shell's finish names its own call, which is a task, not an agent.
    if (e.type === "done" && tasks[e.from]) {
      tasks[e.from] = { ...tasks[e.from], done: true };
      continue;
    }
    ensureAgent(e.from);
    if (e.type !== "done") done.delete(e.from);
    touch(e.from);
    switch (e.type) {
      case "spawn": {
        upsert({ id: e.id, column: "agent", title: e.title, kind: e.kind, parent: e.from, detail: e.detail });
        if (e.name) names[e.name] = e.id;
        if (e.from !== "main") edges = edges.filter((x) => x.id !== `main->${e.id}`);
        touch(e.id);
        pulse(link(e.from, e.id), false, "spawn");
        break;
      }
      case "task": {
        // ponytail: a Monitor that times out or exits on its own sends no record, so its square stays until TaskStop; expire on timeoutMs if that bites.
        tasks[e.id] = { owner: e.from, kind: e.kind, title: e.title, detail: e.detail };
        break;
      }
      case "note":
      case "stop": {
        const id = names[e.task];
        if (!tasks[id]) break;
        tasks[id] = e.type === "note" ? { ...tasks[id], said: e.text } : { ...tasks[id], done: true };
        break;
      }
      case "read":
      case "write": {
        const fileId = `tool:${e.tool}:${e.file}`;
        // A shell path rides on its Bash call: the program's card already got its plane, so only program → path flies.
        if (e.shell) {
          const callEdge = calls[e.id] && edges.find((x) => x.id === calls[e.id].edge);
          const toolId = callEdge ? callEdge.to : `tool:${e.tool}`;
          upsert({ id: fileId, column: "file", kind: e.tool, title: basename(e.file), detail: shortDir(e.file), file: e.file });
          touch(fileId);
          const edge = link(toolId, fileId);
          const call = calls[e.id];
          if (call) calls[e.id] = { ...call, files: [...(call.files ?? []), edge], kind: call.kind === "write" || e.type === "write" ? "write" : "read" };
          pulse(edge, false, e.type, PULSE_MS);
          late.set(e.id, PULSE_MS * 2);
          break;
        }
        const toolId = `tool:${e.tool}`;
        callTool(e.from, e.id, { id: toolId, column: "tool", kind: e.tool, title: e.tool, detail: basename(e.file) }, e.type);
        upsert({ id: fileId, column: "file", kind: e.tool, title: basename(e.file), detail: shortDir(e.file), file: e.file });
        touch(fileId);
        calls[e.id].files = [link(toolId, fileId)];
        // A write carries on to its file now; a read's content comes back from the file with the result.
        if (e.type === "write") {
          pulse(calls[e.id].files![0], false, "write", PULSE_MS);
          late.set(e.id, PULSE_MS * 2);
        }
        break;
      }
      case "message": {
        const to = names[e.to] ?? (nodes.has(e.to) ? e.to : null);
        if (!to) break;
        touch(to);
        const edge = link(e.from, to);
        pulse(edge, false, "message");
        // SendMessage's own result is the plane back, so the sender's dot doesn't wait on the agent to talk.
        if (e.id) {
          calls[e.id] = { edge, kind: "message" };
          late.set(e.id, PULSE_MS);
        }
        break;
      }
      case "tool": {
        set(e.from, { detail: e.name });
        // Each shell program gets its own card, so git, tsc and sed don't all pile onto one Bash.
        const toolId = e.program ? `tool:${e.name}:${e.program}` : `tool:${e.name}`;
        callTool(e.from, e.id, { id: toolId, column: "tool", kind: e.name, title: e.program ?? e.name, detail: e.detail || undefined }, "tool");
        // TaskOutput and friends reach the shell card used last, since the program that's running isn't named.
        const shell =
          e.resource?.id === "tool:Bash"
            ? [...nodes.values()].filter((n) => n.column === "tool" && n.kind === "Bash").sort((a, b) => (touched[b.id] ?? 0) - (touched[a.id] ?? 0))[0]
            : undefined;
        const resource = shell ? { id: shell.id, title: shell.title } : e.resource;
        if (resource) reach(e.id, toolId, { ...resource, kind: e.name });
        break;
      }
      case "mcp": {
        const serverId = `mcp:${e.server}`;
        callTool(e.from, e.id, { id: serverId, column: "tool", kind: "mcp", title: e.server, detail: e.tool }, "mcp");
        reach(e.id, serverId, { id: `mcp:${e.server}:${e.tool}`, kind: "mcp", title: e.tool, detail: e.server });
        break;
      }
      case "result": {
        // A background shell's later TaskOutput and KillShell name it by its task id.
        if (e.task) names[e.task] = e.id;
        const call = calls[e.id];
        if (!call) break;
        combo = e.error ? 0 : combo + 1;
        // A Bash call that outlived its timeout (or was sent to the background) becomes a task.
        if (e.task && !tasks[e.id]) {
          const card = nodes.get(edges.find((x) => x.id === call.edge)!.to);
          tasks[e.id] = { owner: e.from, kind: "shell", title: card?.title ?? "shell", detail: card?.detail };
        }
        delete calls[e.id];
        const wait = late.get(e.id) ?? 0;
        const to = (edgeId: string) => edges.find((x) => x.id === edgeId)!.to;
        touch(to(call.edge));
        if (call.files?.length) {
          for (const f of call.files) {
            touch(to(f));
            pulse(f, true, call.kind, wait);
          }
          pulse(call.edge, true, call.kind, wait + PULSE_MS);
        } else pulse(call.edge, true, call.kind, wait);
        break;
      }
      case "turn":
        dropCalls(e.from);
        if (e.from === "main" && !quiet) turns++;
        break;
      case "say": {
        set(e.from, { said: e.text });
        const parent = nodes.get(e.from)?.parent;
        if (parent) pulse(link(parent, e.from), true, "message");
        break;
      }
      case "done": {
        // A background agent finishes in its own transcript and again in the notification to main.
        if (done.has(e.from)) break;
        dropCalls(e.from);
        done.add(e.from);
        set(e.from, { detail: undefined });
        const up = edges.find((x) => x.to === e.from);
        if (up) pulse(up.id, true, "spawn");
        break;
      }
      case "branch": {
        set(e.from, { branch: e.branch });
        break;
      }
      case "chip": {
        const i = chips.findIndex((c) => c.kind === e.kind);
        const chip = { kind: e.kind, title: e.title, detail: e.detail, url: e.url, count: (chips[i]?.count ?? 0) + 1, at: when };
        if (i < 0) chips.push(chip);
        else chips[i] = chip;
        break;
      }
    }
  }

  return { nodes: [...nodes.values()], edges, done: [...done], names, calls, tasks, touched, seenAt, seq, pulses, turns, combo, chips };
}

// Tools and files with a call still waiting on its result, plus agents that haven't finished.
export function busy(t: Transcript): Set<string> {
  const to = new Map(t.edges.map((e) => [e.id, e.to]));
  const out = new Set<string>();
  for (const call of Object.values(t.calls)) {
    out.add(to.get(call.edge)!);
    for (const f of call.files ?? []) out.add(to.get(f)!);
  }
  const done = new Set(t.done);
  for (const n of t.nodes) if (n.column === "agent" && !done.has(n.id)) out.add(n.id);
  return out;
}

export type Columns = Record<Exclude<Column, "root">, CardNode[]> & { root: CardNode };

// Each column newest-touched first.
export function columns(t: Transcript): Columns {
  const by = (c: Column) =>
    t.nodes.filter((n) => n.column === c).sort((a, b) => (t.touched[b.id] ?? 0) - (t.touched[a.id] ?? 0));
  return { root: t.nodes.find((n) => n.column === "root")!, agent: by("agent"), tool: by("tool"), file: by("file") };
}

export function diamondRows(n: number, across: number, maxRows: number): number[] {
  const rows = Math.min(maxRows, Math.max(1, Math.ceil(n / 3), Math.ceil(n / across)));
  const count = Math.min(n, rows * across);
  const out = Array<number>(rows).fill(Math.floor(count / rows));
  const center = (rows - 1) / 2;
  const byCenter = out.map((_, i) => i).sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
  for (const i of byCenter.slice(0, count % rows)) out[i] += 1;
  return out;
}

// Cards on screen hold their spot when touched; a touched card off screen jumps to the front.
// shown is the last order rendered, as id → touched seq; list is newest-touched first.
export function settle(shown: Map<string, number>, list: CardNode[], touched: Transcript["touched"], fit: number) {
  const visible = new Set([...shown.keys()].slice(0, fit));
  const jump = list.filter((n) => !visible.has(n.id) && shown.get(n.id) !== touched[n.id]);
  const moved = new Set(jump.map((n) => n.id));
  const byId = new Map(list.map((n) => [n.id, n]));
  const stay = [...shown.keys()].filter((id) => byId.has(id) && !moved.has(id)).map((id) => byId.get(id)!);
  return [...jump, ...stay];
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

// Every session on one canvas: each terminal's main becomes an agent card under one root, its agents
// are prefixed by terminal, and tools and files stay shared so a file two sessions touch is one card.
export function mergeTranscripts(byTerm: Record<string, Transcript>, labels: Record<string, string>): Transcript {
  const nodes = new Map<string, CardNode>([["main", { id: "main", column: "root", title: "All sessions" }]]);
  const edges = new Map<string, GraphEdge>();
  const done: string[] = [];
  const calls: Record<string, Call> = {};
  const tasks: Record<string, Task> = {};
  const touched: Record<string, number> = {};
  const seenAt: Record<string, number> = {};
  const pulses: Pulse[] = [];
  for (const [termId, t] of Object.entries(byTerm)) {
    const agents = new Set(t.nodes.filter((n) => n.column !== "tool" && n.column !== "file").map((n) => n.id));
    const id = (x: string) => (agents.has(x) ? `${termId}/${x}` : x);
    const edge = (e: string) => {
      const i = e.indexOf("->");
      return `${id(e.slice(0, i))}->${id(e.slice(i + 2))}`;
    };
    for (const n of t.nodes) {
      const to = id(n.id);
      const at = t.seenAt[n.id] ?? 0;
      // Seqs aren't comparable across sessions, so cards order by when they were touched, seq breaking ties.
      const key = at * 1000 + ((t.touched[n.id] ?? 0) % 1000);
      if ((seenAt[to] ?? -1) > at) continue;
      seenAt[to] = at;
      if (t.touched[n.id] !== undefined) touched[to] = key;
      nodes.set(
        to,
        n.column === "root"
          ? { ...n, id: to, column: "agent", kind: "claude", title: labels[termId] || "claude", parent: "main" }
          : { ...n, id: to, parent: n.parent && id(n.parent) },
      );
    }
    const root = `${termId}/main`;
    edges.set(`main->${root}`, { id: `main->${root}`, from: "main", to: root });
    for (const e of t.edges) {
      const to = edge(e.id);
      edges.set(to, { id: to, from: id(e.from), to: id(e.to) });
    }
    done.push(...t.done.map(id));
    for (const [k, c] of Object.entries(t.calls)) calls[k] = { ...c, edge: edge(c.edge), files: c.files?.map(edge) };
    for (const [k, task] of Object.entries(t.tasks)) tasks[k] = { ...task, owner: id(task.owner) };
    pulses.push(...t.pulses.map((p) => ({ ...p, edgeId: edge(p.edgeId) })));
  }
  // ponytail: turns stays 0, so the shared root never plays a prompt bump; per-session prompts would need their own.
  return { ...EMPTY_TRANSCRIPT, nodes: [...nodes.values()], edges: [...edges.values()], done, calls, tasks, touched, seenAt, pulses };
}
