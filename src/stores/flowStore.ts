import { atom, getDefaultStore, type Getter, type Setter } from "jotai";
import Fuse from "fuse.js";
import {
  terminalStatusAtom,
  focusedTerminalAtom,
  openTerminalAtom,
  openFileAtom,
  openFileAtLineAtom,
  openFlowAtom,
  moveTabToGroupAtom,
  columnsStateAtom,
} from "./editorStore";
import {
  buildStepPrompt,
  buildDraftPrompt,
  forkCommand,
  headlessRedrawCommand,
  bracketedPaste,
} from "../services/flowPrompt";
import { getChangedFiles, type FileChange } from "../services/git/gitStatusOperations";

// A flow is what one Claude session reports it is working on: the steps of a
// system, in order, with the files behind each step as metadata.

// A step is the smallest meaningful unit of system behaviour, and the card has to
// answer three things at a glance: what this is doing, the code fact that controls
// it, and why the flow leaves through the edges it does. Everything past that is detail -- kept, but
// never drawn on the card. The card caps live in FlowNode; nothing is dropped
// here, so a verbose step degrades to a compact card instead of losing text.
export type FlowStep = {
  id: string;
  label: string;
  // Two sentences at most. What the unit does in the system, not how it is built.
  summary?: string;
  // Scan anchors, not a taxonomy: "CRON · EVERY 6 MIN", "DB · ATOMIC CLAIM",
  // "GUARD". Drawn as chips, because buried in prose they stop being findable.
  tags?: string[];
  // The one or two things that are materially important and not obvious from the
  // summary -- "SKIP LOCKED prevents concurrent claims". Not a checklist of every
  // read and write; that is what `facts` is for.
  highlights?: string[];
  // Where an engineer enters this code: "claimCarrierLine()", "db.dart:613".
  // The way in, not every function touched.
  anchors?: string[];
  files: string[];
  // The detail layer: full reads and writes, guards, SQL conditions, exceptions,
  // emitted events. Shown in the sidebar and never on the card -- keeping it off
  // the card is what stops a node turning back into a code listing.
  facts?: string[];
};

export type FlowEdge = { source: string; target: string };

export type Flow = { steps: FlowStep[]; edges: FlowEdge[] };

// A draft is the other direction: steps the user sketched onto the canvas, each
// carrying the prompt for what it should become. `edges` is the COMPLETE edge set
// while drafting -- seeded from the flow so connecting, reconnecting and deleting
// are edits to one flat array rather than an override layer over claude's.
export type StepStatus = "working" | "done";

export type DraftStep = { id: string; label: string; prompt: string };
export type Draft = {
  steps: DraftStep[];
  edges: FlowEdge[];
  // Prompts written onto steps claude already drew, keyed by step id -- "change
  // this one to do X". Absent key means the step is being left alone.
  prompts?: Record<string, string>;
};

export const flowErrorAtom = atom<string | null>(null);

export const selectedNodeIdsAtom = atom<Set<string>>(new Set<string>());
export const flowSearchQueryAtom = atom("");

export const flowSidebarVisibleAtom = atom(true);
export const flowSidebarWidthAtom = atom(320);

// ---- Which session the flow belongs to ----
// A flow is a view onto one claude session, and the one on screen is the one you
// are working in: the claude running in the terminal you last focused. Nothing to
// connect and nothing to pick -- moving to another session moves the canvas with
// it, and a session that has drawn nothing shows nothing.

export type Viewport = { x: number; y: number; zoom: number };
export type XY = { x: number; y: number };

// One record per claude session, keyed by sessionId -- stable across a resume,
// unlike the pid. `directory` is the session's cwd, which is what files are shown
// relative to; `label` its last known name, so a record still says who drew it
// after that session is gone.
export type FlowRecord = {
  directory: string;
  label: string | null;
  flow: Flow | null;
  // Where the user left the canvas: pan/zoom, plus any node they dragged off the
  // computed layout. Both are keyed to the flow's shape and dropped when it changes.
  viewport?: Viewport | null;
  positions?: Record<string, XY> | null;
  // Step ids you have read. Kept by id across redraws, so a step that survives a
  // redraw stays marked; ids that no longer exist are pruned.
  viewed?: string[] | null;
  // Where claude says it is in the flow right now. Pruned on redraw like `viewed`.
  status?: Record<string, StepStatus> | null;
  // Steps the user sketched but claude has not drawn yet. Kept out of `flow`
  // because setFlow replaces that wholesale on every redraw.
  draft?: Draft | null;
  // When the flow was last drawn. Records written before it existed sort last.
  updatedAt?: number | null;
};

export const flowBySessionAtom = atom<Record<string, FlowRecord>>({});

// Filled by the tab's poll; every session-facing atom below reads it.
export const liveSessionsAtom = atom<ClaudeSession[]>([]);

// A session picked by hand. Only claudes running outside Bolt need it -- they have
// no terminal, so focus can never land on them. Consulted only when focus finds
// nothing, so picking one and then clicking into a terminal does the obvious thing.
export const pinnedSessionAtom = atom<string | null>(null);

export const activeSessionAtom = atom<ClaudeSession | null>((get) => {
  const live = get(liveSessionsAtom);
  const terminal = get(focusedTerminalAtom);
  const pid = terminal ? get(terminalStatusAtom)[terminal]?.claudePid : null;
  const focused = pid ? live.find((s) => s.pid === pid) : null;
  if (focused) return focused;
  const pinned = get(pinnedSessionAtom);
  return (pinned ? live.find((s) => s.sessionId === pinned) : null) ?? null;
});

// A record opened from the gallery. Its session may be gone, so it wins over
// whatever is focused -- you asked to look at this one.
export const browsedSessionAtom = atom<string | null>(null);

export const displayedSessionIdAtom = atom(
  (get) => get(browsedSessionAtom) ?? get(activeSessionAtom)?.sessionId ?? null,
);

// Browsing means the canvas is not the focused session's, so anything that talks
// to a session would be aimed at the wrong one.
export const isBrowsingAtom = atom((get) => {
  const browsed = get(browsedSessionAtom);
  return !!browsed && browsed !== get(activeSessionAtom)?.sessionId;
});

export const activeRecordAtom = atom((get) => {
  const id = get(displayedSessionIdAtom);
  return id ? get(flowBySessionAtom)[id] ?? null : null;
});

// What the flow on screen is about -- the session's cwd, which is not always the
// workspace Bolt happens to be showing.
export const flowDirectoryAtom = atom(
  (get) => get(activeRecordAtom)?.directory || get(activeSessionAtom)?.cwd || "",
);

// ---- Claude's pointer ----
// A highlight is not a selection. The selection is the user's -- it feeds the
// sidebar, the ask box and getSelectedFlow -- so claude saying "look here" must
// leave it alone. Transient by design: a pointer is about this moment, so it never
// reaches flow.json.
export type Highlight = { sessionId: string; ids: string[]; note: string | null };

export const highlightAtom = atom<Highlight | null>(null);

// Scoped to the session on screen, or a claude working in the background would
// point at a canvas showing somebody else's flow.
const activeHighlightAtom = atom((get) => {
  const h = get(highlightAtom);
  return h && h.sessionId === get(displayedSessionIdAtom) ? h : null;
});

export const highlightedIdsAtom = atom((get) => new Set(get(activeHighlightAtom)?.ids ?? []));

export const highlightNoteAtom = atom((get) => get(activeHighlightAtom)?.note ?? null);

export const stepStatusAtom = atom((get) => get(activeRecordAtom)?.status ?? null);

// Targets a session explicitly, the way applyFlowAtom does: progress belongs to
// whoever is doing the work, watched or not, and shows up when you switch to it.
export const setStepStatusAtom = atom(
  null,
  (
    get,
    set,
    payload: { sessionId: string; steps: { id: string; status: StepStatus | "none" }[] },
  ) => {
    const all = get(flowBySessionAtom);
    const current = all[payload.sessionId];
    if (!current) return false;
    const status = { ...(current.status ?? {}) };
    for (const s of payload.steps) {
      if (s.status === "none") delete status[s.id];
      else status[s.id] = s.status;
    }
    set(flowBySessionAtom, {
      ...all,
      [payload.sessionId]: {
        ...current,
        status: Object.keys(status).length ? status : null,
      },
    });
    debouncedSaveFlow();
    return true;
  },
);

function writeRecord(get: Getter, set: Setter, patch: Partial<FlowRecord>) {
  const id = get(displayedSessionIdAtom);
  if (!id) return;
  const all = get(flowBySessionAtom);
  const session = get(activeSessionAtom);
  const live = session && session.sessionId === id ? session : null;
  // A browsed record already exists; only a live session can start a new one.
  const current: FlowRecord | null =
    all[id] ?? (live ? { directory: live.cwd, label: live.label, flow: null } : null);
  if (!current) return;
  set(flowBySessionAtom, {
    ...all,
    [id]: { ...current, label: live?.label ?? current.label, ...patch },
  });
  debouncedSaveFlow();
}

// The Bolt terminal running the active session, if Bolt is hosting it at all. A
// session pinned from outside Bolt has none. pid comes from the live listing, never
// one captured earlier: a resumed claude keeps its sessionId and gets a new process.
export const hostTerminalAtom = atom((get) => {
  const active = get(activeSessionAtom);
  if (!active) return null;
  const hit = Object.entries(get(terminalStatusAtom)).find(
    ([, info]) => info.claudePid === active.pid,
  );
  return hit ? { sessionId: hit[0], busy: hit[1].status === "claude" } : null;
});

export const flowAtom = atom(
  (get) => get(activeRecordAtom)?.flow ?? null,
  (get, set, flow: Flow | null) => writeRecord(get, set, { flow }),
);

export type Phase = "done" | "working" | "next" | "ahead";

export const stepPhaseAtom = atom((get) => {
  const flow = get(flowAtom);
  const phases: Record<string, Phase> = {};
  if (!flow) return phases;

  const status = get(stepStatusAtom);
  // Nothing marked is the normal case -- setFlowStepStatus is opt-in. Without this
  // every non-root card would dim itself on a flow nobody has started.
  const cold = !status || !Object.keys(status).length;

  const upstream = new Map<string, string[]>();
  for (const e of flow.edges) {
    const seen = upstream.get(e.target);
    if (seen) seen.push(e.source);
    else upstream.set(e.target, [e.source]);
  }

  for (const s of flow.steps) {
    const mark = status?.[s.id];
    if (mark) phases[s.id] = mark;
    else if (cold) phases[s.id] = "next";
    else
      phases[s.id] = (upstream.get(s.id) ?? []).every((from) => status?.[from] === "done")
        ? "next"
        : "ahead";
  }
  return phases;
});

export const viewportAtom = atom(
  (get) => {
    const vp = get(activeRecordAtom)?.viewport;
    // A viewport is only meaningful against the layout it was saved for. Zero or
    // non-finite zoom would park the canvas somewhere unreachable.
    return vp && Number.isFinite(vp.zoom) && vp.zoom > 0 ? vp : null;
  },
  (get, set, viewport: Viewport) => {
    // Never record a viewport for a session with nothing on the canvas: those
    // writes are how one session's pan leaked into every other one. A draft
    // counts -- without it every commit on a blank canvas re-fits the view.
    const rec = get(activeRecordAtom);
    if (!rec?.flow?.steps.length && !rec?.draft?.steps.length) return;
    writeRecord(get, set, { viewport });
  },
);

export const viewedStepsAtom = atom((get) => new Set(get(activeRecordAtom)?.viewed ?? []));

export const toggleViewedAtom = atom(null, (get, set, stepId: string) => {
  const current = new Set(get(activeRecordAtom)?.viewed ?? []);
  if (current.has(stepId)) current.delete(stepId);
  else current.add(stepId);
  writeRecord(get, set, { viewed: [...current] });
});

export const nodePositionsAtom = atom(
  (get) => get(activeRecordAtom)?.positions ?? null,
  (get, set, moved: Record<string, XY>) => {
    const current = get(activeRecordAtom)?.positions ?? {};
    writeRecord(get, set, { positions: { ...current, ...moved } });
  },
);

// Drops every hand-placed node so the flow falls back to the computed layout. The
// only way back once you have dragged something.
export const clearPositionsAtom = atom(null, (get, set) => {
  writeRecord(get, set, { positions: null });
});

// ---- Draft mode ----

export const draftAtom = atom((get) => get(activeRecordAtom)?.draft ?? null);

export const isDraftingAtom = atom((get) => get(draftAtom) !== null);

export const pairKey = (e: FlowEdge) => `${e.source}->${e.target}`;

// Entering a draft snapshots the flow's edges, so every wire on the canvas becomes
// something the user can mark. Whichever gesture comes first does the seeding.
function seedDraft(get: Getter): Draft {
  const flow = get(flowAtom);
  return get(draftAtom) ?? { steps: [], edges: [...(flow?.edges ?? [])] };
}

// Claude names its step ids freely, so a draft id has to be checked against them
// rather than just counted -- a collision would merge two nodes into one.
function nextDraftId(draft: Draft, flow: Flow | null): string {
  const taken = new Set([
    ...(flow?.steps ?? []).map((s) => s.id),
    ...draft.steps.map((s) => s.id),
  ]);
  let n = draft.steps.length + 1;
  while (taken.has(`draft-${n}`)) n++;
  return `draft-${n}`;
}

export const addDraftStepAtom = atom(null, (get, set) => {
  const draft = seedDraft(get);
  const id = nextDraftId(draft, get(flowAtom));
  writeRecord(get, set, {
    draft: { ...draft, steps: [...draft.steps, { id, label: "", prompt: "" }] },
  });
  return id;
});

export const patchDraftStepAtom = atom(
  null,
  (get, set, payload: { id: string; patch: Partial<DraftStep> }) => {
    const draft = get(draftAtom);
    if (!draft) return;
    writeRecord(get, set, {
      draft: {
        ...draft,
        steps: draft.steps.map((s) => (s.id === payload.id ? { ...s, ...payload.patch } : s)),
      },
    });
  },
);

export const removeDraftStepAtom = atom(null, (get, set, id: string) => {
  const draft = get(draftAtom);
  if (!draft) return;
  writeRecord(get, set, {
    draft: {
      steps: draft.steps.filter((s) => s.id !== id),
      // Edges to a step that no longer exists would render as arrows to nowhere
      // and reach the prompt as dangling wiring.
      edges: draft.edges.filter((e) => e.source !== id && e.target !== id),
    },
  });
});

// Every wire gesture is this one toggle, and the diff mark follows from it:
// unchanged -> out -> "removed" (red, still drawn); "removed" -> in -> unchanged;
// "added" -> out -> gone, since there is nothing left to diff it against.
export const toggleDraftEdgeAtom = atom(null, (get, set, pair: FlowEdge) => {
  if (pair.source === pair.target) return;
  const draft = seedDraft(get);
  const key = pairKey(pair);
  const has = draft.edges.some((e) => pairKey(e) === key);
  writeRecord(get, set, {
    draft: {
      ...draft,
      edges: has
        ? draft.edges.filter((e) => pairKey(e) !== key)
        : [...draft.edges, { source: pair.source, target: pair.target }],
    },
  });
});

// Reconnect still hands over the whole set: it is two toggles at once.
export const setDraftEdgesAtom = atom(null, (get, set, edges: FlowEdge[]) => {
  const draft = get(draftAtom);
  if (!draft) return;
  const seen = new Set<string>();
  const clean = edges.filter((e) => {
    const key = pairKey(e);
    if (e.source === e.target || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  writeRecord(get, set, { draft: { ...draft, edges: clean } });
});

// A prompt on a step claude already drew. Writing one is enough to start a draft;
// clearing it drops the key so an empty box never reads as a requested change.
export const setStepPromptAtom = atom(
  null,
  (get, set, payload: { id: string; prompt: string }) => {
    const draft = seedDraft(get);
    const prompts = { ...(draft.prompts ?? {}) };
    if (payload.prompt.trim()) prompts[payload.id] = payload.prompt;
    else delete prompts[payload.id];
    writeRecord(get, set, { draft: { ...draft, prompts } });
  },
);

export const stepPromptsAtom = atom((get) => get(draftAtom)?.prompts ?? {});

export const discardDraftAtom = atom(null, (get, set) => {
  writeRecord(get, set, { draft: null });
});

// The wiring the canvas draws, and how each wire differs from what claude drew.
// A cut wire stays on screen marked "removed" -- that IS the edit, and a wire that
// simply vanished would tell neither the user nor claude that anything was cut.
export type EdgeMark = "added" | "removed" | null;
export type DisplayEdge = FlowEdge & { mark: EdgeMark };

export const displayEdgesAtom = atom<DisplayEdge[]>((get) => {
  const flow = get(flowAtom);
  const draft = get(draftAtom);
  const drawn = flow?.edges ?? [];
  if (!draft) return drawn.map((e) => ({ ...e, mark: null }));

  const kept = new Set(draft.edges.map(pairKey));
  const wasDrawn = new Set(drawn.map(pairKey));
  return [
    // Claude's order first, so marking a wire never makes the others jump.
    ...drawn.map((e) => ({ ...e, mark: (kept.has(pairKey(e)) ? null : "removed") as EdgeMark })),
    ...draft.edges
      .filter((e) => !wasDrawn.has(pairKey(e)))
      .map((e) => ({ ...e, mark: "added" as EdgeMark })),
  ];
});

export const hasWiringChangesAtom = atom((get) =>
  get(displayEdgesAtom).some((e) => e.mark !== null),
);

// One place for why Submit is off, so the button and its tooltip cannot disagree.
export const draftBlockedReasonAtom = atom((get) => {
  const draft = get(draftAtom);
  // Rewiring alone, or a note on one existing step, is a legitimate submission --
  // each says something about the shape that the flow as drawn does not.
  const hasAnything =
    !!draft &&
    (draft.steps.length > 0 ||
      Object.keys(draft.prompts ?? {}).length > 0 ||
      get(hasWiringChangesAtom));
  if (!hasAnything) return "Nothing changed yet";
  if (draft!.steps.some((s) => !s.prompt.trim())) return "Every new step needs a prompt";
  if (!get(activeSessionAtom)) return "Focus a Claude session first";
  const host = get(hostTerminalAtom);
  if (!host) return "That Claude is running outside Bolt, so there is no terminal to ask";
  if (host.busy) return "Claude is mid-turn";
  return null;
});

// Goes to the session that drew the flow rather than a fork: the plan belongs in
// the conversation that already has the context. Plan mode is asked for in the
// prompt -- a session already running has no flag left to switch it with.
export const submitDraftAtom = atom(null, (get) => {
  const draft = get(draftAtom);
  const host = get(hostTerminalAtom);
  if (!draft || get(draftBlockedReasonAtom) || !host) return false;
  window.pty.write(
    host.sessionId,
    bracketedPaste(buildDraftPrompt(get(flowAtom), draft)) + "\r",
  );
  return true;
});

// ---- What the branch changes ----
// Not persisted: it is a read of the working tree, stale the moment it is saved.

export const changedFilesAtom = atom<Record<string, FileChange>>({});

export const refreshChangedFilesAtom = atom(null, async (get, set) => {
  set(changedFilesAtom, await getChangedFiles(get(flowDirectoryAtom)));
});

export type StepChange = FileChange | null;

// A step made entirely of files this branch adds is new work; one that touches a
// file that already existed is a change to something. Files the branch leaves
// alone say nothing either way, so they do not count against it.
export function stepChange(files: string[], changed: Record<string, FileChange>): StepChange {
  let sawNew = false;
  for (const f of files) {
    const c = changed[f];
    if (c === "changed") return "changed";
    if (c === "new") sawNew = true;
  }
  return sawNew ? "new" : null;
}

// ---- Collection: the running "prompt basket" of files ----

export const collectedAtom = atom<Set<string>>(new Set<string>());

export const toggleCollectedAtom = atom(null, (get, set, token: string) => {
  const next = new Set(get(collectedAtom));
  if (next.has(token)) next.delete(token);
  else next.add(token);
  set(collectedAtom, next);
});

export const collectManyAtom = atom(null, (get, set, tokens: string[]) => {
  const next = new Set(get(collectedAtom));
  for (const t of tokens) next.add(t);
  set(collectedAtom, next);
});

export const removeCollectedAtom = atom(null, (get, set, token: string) => {
  const next = new Set(get(collectedAtom));
  next.delete(token);
  set(collectedAtom, next);
});

export const clearCollectedAtom = atom(null, (_get, set) => {
  set(collectedAtom, new Set());
});

export const collectedPromptAtom = atom((get) => [...get(collectedAtom)].join(", "));

// ---- Applying a flow ----

// Files are shown repo-relative; claude sends absolute paths.
export function toRepoRelative(raw: string, dir: string): string {
  let p = raw.trim();
  if (p.startsWith("file://")) p = p.slice("file://".length);
  const prefix = dir.endsWith("/") ? dir : dir + "/";
  if (dir && p.startsWith(prefix)) p = p.slice(prefix.length);
  if (p.startsWith("./")) p = p.slice(2);
  return p;
}

// The inverse of toRepoRelative, and the only way a step's file should be opened:
// they are stored relative for display, and main.js resolves a relative path
// against wherever Electron was launched, which is rarely the repo.
export const openStepFileAtom = atom(
  null,
  (get, set, payload: { file: string; line?: number; background?: boolean }) => {
    const dir = get(flowDirectoryAtom).replace(/\/+$/, "");
    const file = payload.file;
    const filePath = !dir || file.startsWith("/") ? file : `${dir}/${file}`;
    // A code anchor names the line to land on, which is the only thing that makes
    // it an anchor rather than another file name.
    if (payload.line) return set(openFileAtLineAtom, { filePath, line: payload.line, column: 1 });
    return set(openFileAtom, { filePath, background: !!payload.background });
  },
);

export type RawStep = {
  id?: string;
  label?: string;
  summary?: string;
  tags?: string[];
  highlights?: string[];
  anchors?: string[];
  facts?: string[];
  files?: string[];
  next?: string[];
};

// Array order is the spine: each step flows into the one after it. A step that
// declares `next` replaces its spine edge, so a fork or a jump is explicit and a
// terminal branch gets no bogus edge to whatever happens to follow it.
// Every list claude sends arrives unvalidated, so one cleaner for all of them.
const strings = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [])
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim())
    .filter(Boolean);

const text = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

// An absent list and an empty one mean the same thing to a reader, so neither is
// stored -- it keeps flow.json from filling with empty arrays.
const list = (v: unknown): string[] | undefined => {
  const out = strings(v);
  return out.length ? out : undefined;
};

const stepFiles = (files: unknown, dir: string): string[] =>
  strings(files)
    .map((f) => toRepoRelative(f, dir))
    .filter(Boolean);

// Self-edges, edges to a step that is not there, and duplicates all go. Shared by
// the full redraw and the surgical edit so the two cannot disagree about wiring.
export function cleanEdges(edges: FlowEdge[], ids: Set<string>): FlowEdge[] {
  const out: FlowEdge[] = [];
  const seen = new Set<string>();
  for (const { source, target } of edges) {
    const key = source + " " + target;
    if (source === target || !ids.has(source) || !ids.has(target) || seen.has(key)) continue;
    seen.add(key);
    out.push({ source, target });
  }
  return out;
}

const prunePositions = (
  positions: Record<string, XY> | null | undefined,
  ids: Set<string>,
): Record<string, XY> | null => {
  const kept = Object.entries(positions ?? {}).filter(([id]) => ids.has(id));
  return kept.length ? Object.fromEntries(kept) : null;
};

export function buildFlow(raw: RawStep[], dir: string): Flow {
  const steps: FlowStep[] = [];
  const nextById = new Map<string, string[]>();

  for (let i = 0; i < raw.length; i++) {
    const r = raw[i] || {};
    const label = typeof r.label === "string" ? r.label.trim() : "";
    if (!label) continue;
    const id = typeof r.id === "string" && r.id.trim() ? r.id.trim() : `step-${i + 1}`;
    if (steps.some((s) => s.id === id)) continue;

    steps.push({
      id,
      label,
      summary: text(r.summary),
      tags: list(r.tags),
      highlights: list(r.highlights),
      anchors: list(r.anchors),
      files: stepFiles(r.files, dir),
      facts: list(r.facts),
    });

    // An explicit empty `next` ends the branch; only an absent one falls through
    // to the spine, so presence of the key is what matters, not its length.
    if (Array.isArray(r.next)) nextById.set(id, strings(r.next));
  }

  const wanted: FlowEdge[] = [];
  for (let i = 0; i < steps.length; i++) {
    const declared = nextById.get(steps[i].id);
    if (declared) {
      for (const t of declared) wanted.push({ source: steps[i].id, target: t });
      continue;
    }
    if (steps[i + 1]) wanted.push({ source: steps[i].id, target: steps[i + 1].id });
  }

  return { steps, edges: cleanEdges(wanted, new Set(steps.map((s) => s.id))) };
}

// Targets a session explicitly: the call can land while another session is on
// screen, and the flow belongs to whoever drew it, not to whoever is being watched.
export const applyFlowAtom = atom(
  null,
  (
    get,
    set,
    payload: { sessionId: string; directory: string; label?: string | null; steps: RawStep[] },
  ) => {
    const { sessionId, directory, steps } = payload;
    if (!sessionId) return 0;
    const flow = buildFlow(steps, directory);
    const all = get(flowBySessionAtom);
    const current = all[sessionId] ?? { directory, label: payload.label ?? null, flow: null };
    // Viewed marks outlive a reshape -- a step you read is still read. Only ids
    // that vanished from the flow are dropped.
    const ids = new Set(flow.steps.map((s) => s.id));
    // Hand-placed nodes and the pan outlive a reshape too: a redraw that adds one
    // step used to throw away every position the user had set. Only a redraw with
    // no survivors leaves the saved viewport framing nothing.
    const survives = (current.flow?.steps ?? []).some((s) => ids.has(s.id));
    const viewed = (current.viewed ?? []).filter((id) => ids.has(id));
    const kept = Object.entries(current.status ?? {}).filter(([id]) => ids.has(id));
    // The pointer described the flow being replaced, so it points at nothing now.
    if (get(highlightAtom)?.sessionId === sessionId) set(highlightAtom, null);
    set(flowBySessionAtom, {
      ...all,
      [sessionId]: {
        ...current,
        directory,
        label: payload.label ?? current.label,
        flow: flow.steps.length > 0 ? flow : null,
        // The redraw is the answer to whatever was drafted, and its edges point at
        // step ids this flow may no longer have. Keeping it would wire to nothing.
        draft: null,
        viewport: survives ? current.viewport : null,
        positions: prunePositions(current.positions, ids),
        viewed,
        status: kept.length ? Object.fromEntries(kept) : null,
        updatedAt: Date.now(),
      },
    });
    debouncedSaveFlow();
    if (sessionId === get(displayedSessionIdAtom)) set(selectedNodeIdsAtom, new Set<string>());
    return flow.steps.length;
  },
);

// ---- Editing a flow in place ----

// The surgical counterpart to setFlow. An entry naming a step patches it, one
// naming an id the flow does not have inserts it after `after`, and `remove`
// deletes it. Everything the user owns -- pan, dragged nodes, viewed marks, a
// draft in progress -- is left alone, which is the whole point of not redrawing.
export type EditStep = {
  id?: string;
  label?: string;
  summary?: string;
  tags?: string[];
  highlights?: string[];
  anchors?: string[];
  facts?: string[];
  files?: string[];
  next?: string[];
  after?: string;
  remove?: boolean;
};

export type EditResult =
  | { error: string }
  | { patched: number; inserted: number; removed: number };

export const patchFlowAtom = atom(
  null,
  (get, set, payload: { sessionId: string; steps: EditStep[] }): EditResult => {
    const all = get(flowBySessionAtom);
    const current = all[payload.sessionId];
    const flow = current?.flow;
    if (!current || !flow) return { error: "You have not drawn a flow yet -- call setFlow first." };

    const dir = current.directory;
    const steps = flow.steps.map((s) => ({ ...s }));
    let edges = flow.edges.map((e) => ({ ...e }));
    const at = (id: string) => steps.findIndex((s) => s.id === id);
    const known = () => steps.map((s) => s.id).join(", ");
    const counts = { patched: 0, inserted: 0, removed: 0 };

    for (const raw of payload.steps) {
      const id = typeof raw?.id === "string" ? raw.id.trim() : "";
      if (!id) return { error: "Every entry needs an id." };
      const i = at(id);

      if (raw.remove) {
        if (i < 0) return { error: `No step "${id}" in the flow. Its ids are: ${known()}` };
        // Dropping a step mid-flow would cut it in two, so its neighbours are wired
        // to each other on the way out.
        const before = edges.filter((e) => e.target === id).map((e) => e.source);
        const after = edges.filter((e) => e.source === id).map((e) => e.target);
        edges = edges.filter((e) => e.source !== id && e.target !== id);
        for (const source of before) for (const target of after) edges.push({ source, target });
        steps.splice(i, 1);
        counts.removed++;
        continue;
      }

      if (i >= 0) {
        // Only the keys that came through change; an absent one is not "clear it".
        const step = steps[i];
        if (typeof raw.label === "string" && raw.label.trim()) step.label = raw.label.trim();
        // Sending a key is what changes it, so an empty string or array is how a
        // step's tags or highlights get cleared; an absent key is "leave it alone".
        if (typeof raw.summary === "string") step.summary = text(raw.summary);
        if (Array.isArray(raw.tags)) step.tags = list(raw.tags);
        if (Array.isArray(raw.highlights)) step.highlights = list(raw.highlights);
        if (Array.isArray(raw.anchors)) step.anchors = list(raw.anchors);
        if (Array.isArray(raw.facts)) step.facts = list(raw.facts);
        if (Array.isArray(raw.files)) step.files = stepFiles(raw.files, dir);
        if (Array.isArray(raw.next)) {
          edges = edges.filter((e) => e.source !== id);
          for (const target of strings(raw.next)) edges.push({ source: id, target });
        }
        counts.patched++;
        continue;
      }

      // An id the flow does not have is an insert, and it needs an anchor: array
      // order is what the canvas lays out along, so there is nowhere else to put it.
      const anchorId = typeof raw.after === "string" ? raw.after.trim() : "";
      const a = anchorId ? at(anchorId) : -1;
      if (a < 0)
        return {
          error: anchorId
            ? `No step "${anchorId}" to insert after. The flow's ids are: ${known()}`
            : `New step "${id}" needs 'after' naming the step it follows.`,
        };
      const label = typeof raw.label === "string" ? raw.label.trim() : "";
      if (!label) return { error: `New step "${id}" needs a label.` };

      steps.splice(a + 1, 0, {
        id,
        label,
        summary: text(raw.summary),
        tags: list(raw.tags),
        highlights: list(raw.highlights),
        anchors: list(raw.anchors),
        files: stepFiles(raw.files, dir),
        facts: list(raw.facts),
      });
      counts.inserted++;

      if (Array.isArray(raw.next)) {
        // An explicit next is the branch: the anchor keeps everything it already
        // pointed at, and the new step goes where it was told (nowhere, if empty).
        edges.push({ source: anchorId, target: id });
        for (const target of strings(raw.next)) edges.push({ source: id, target });
      } else {
        // In series: the new step takes over the anchor's outgoing edges.
        const onward = edges.filter((e) => e.source === anchorId).map((e) => e.target);
        edges = edges.filter((e) => e.source !== anchorId);
        edges.push({ source: anchorId, target: id });
        for (const target of onward) edges.push({ source: id, target });
      }
    }

    if (!steps.length) return { error: "That would empty the flow -- use setFlow to redraw it." };

    const ids = new Set(steps.map((s) => s.id));
    const kept = Object.entries(current.status ?? {}).filter(([id]) => ids.has(id));
    set(flowBySessionAtom, {
      ...all,
      [payload.sessionId]: {
        ...current,
        flow: { steps, edges: cleanEdges(edges, ids) },
        positions: prunePositions(current.positions, ids),
        viewed: (current.viewed ?? []).filter((id) => ids.has(id)),
        status: kept.length ? Object.fromEntries(kept) : null,
        updatedAt: Date.now(),
      },
    });
    debouncedSaveFlow();
    return counts;
  },
);

// ---- Redraw ----

export const redrawingAtom = atom(false);

// cli:run never times out, so a wedged fork would pin the spinner for the rest of
// the session.
const REDRAW_TIMEOUT_MS = 120_000;

// The fork draws through setFlow, so there is nothing to read out of stdout here
// -- this only reports that the run itself failed.
export const redrawFlowAtom = atom(null, async (get, set) => {
  const active = get(activeSessionAtom);
  const directory = get(flowDirectoryAtom);
  if (!active || !directory || get(redrawingAtom) || get(isBrowsingAtom)) return false;

  set(redrawingAtom, true);
  set(flowErrorAtom, null);
  // Losing the race does not cancel the timer, and an uncleared one holds the
  // event loop open for two minutes after every redraw.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      // The whole line is the command. cli:run spawns with shell:true, which just
      // concatenates cmd and args -- naming "claude" here put a second one in front
      // of the `env -u` prefix the line already starts with, so the fork never ran.
      window.cli.run(headlessRedrawCommand(active.sessionId, directory), [], directory),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Redraw timed out")), REDRAW_TIMEOUT_MS);
      }),
    ]);
    return true;
  } catch (err: any) {
    set(flowErrorAtom, err?.message || "Redraw failed");
    return false;
  } finally {
    clearTimeout(timer);
    set(redrawingAtom, false);
  }
});

// ---- Derived views ----

export const searchIndexAtom = atom((get) => {
  const flow = get(flowAtom);
  if (!flow) return null;
  const records = flow.steps.map((s) => ({
    id: s.id,
    label: s.label,
    // A tag is how you find a step you remember by its mechanism rather than its
    // name -- "the cron one" -- so it is weighted alongside the summary.
    summary: [s.summary ?? "", ...(s.tags ?? []), ...(s.highlights ?? [])].join(" "),
    files: [...s.files, ...(s.anchors ?? []), ...(s.facts ?? [])].join(" "),
  }));
  return new Fuse(records, {
    keys: [
      { name: "label", weight: 2 },
      { name: "summary", weight: 1.5 },
      { name: "files", weight: 1 },
    ],
    threshold: 0.4,
    distance: 200,
    ignoreLocation: true,
  });
});

export const filteredNodeIdsAtom = atom((get) => {
  const flow = get(flowAtom);
  if (!flow) return new Set<string>();

  const query = get(flowSearchQueryAtom).trim();
  if (!query) return new Set(flow.steps.map((s) => s.id));

  const fuse = get(searchIndexAtom);
  if (!fuse) return new Set(flow.steps.map((s) => s.id));
  return new Set(fuse.search(query).map((r) => r.item.id));
});

export const selectedStepsAtom = atom((get) => {
  const flow = get(flowAtom);
  const ids = get(selectedNodeIdsAtom);
  if (!flow) return [] as FlowStep[];
  return flow.steps.filter((s) => ids.has(s.id));
});

export const selectNodeAtom = atom(
  null,
  (get, set, payload: { nodeId: string; additive: boolean }) => {
    const current = get(selectedNodeIdsAtom);
    if (payload.additive) {
      const next = new Set(current);
      if (next.has(payload.nodeId)) next.delete(payload.nodeId);
      else next.add(payload.nodeId);
      set(selectedNodeIdsAtom, next);
    } else {
      set(selectedNodeIdsAtom, new Set([payload.nodeId]));
    }
  },
);

export const selectNodesAtom = atom(null, (_get, set, nodeIds: string[]) => {
  set(selectedNodeIdsAtom, new Set(nodeIds));
});

export const clearSelectionAtom = atom(null, (_get, set) => {
  set(selectedNodeIdsAtom, new Set());
});

function findTerminalTab(
  state: { groups: { id: string; tabs: { terminalSessionId?: string }[] }[] },
  sessionId: string,
): { groupId: string; index: number } | null {
  for (const group of state.groups) {
    const index = group.tabs.findIndex((t) => t.terminalSessionId === sessionId);
    if (index !== -1) return { groupId: group.id, index };
  }
  return null;
}

// Ask about the selected steps in a session forked from the connected one: it
// inherits the flow it just drew, but answers in its own terminal so the session
// doing the work is never blocked or derailed.
export type AskMode = "same" | "fork";
// Not persisted: the choice is per-question, and "same" is the right default to
// come back to. Kept in an atom only so the toggle survives a re-render.
export const askModeAtom = atom<AskMode>("same");

export const askAboutStepsAtom = atom(
  null,
  async (get, set, payload: { steps: FlowStep[]; question: string; mode: AskMode }) => {
    const active = get(activeSessionAtom);
    const host = get(hostTerminalAtom);
    const directory = get(flowDirectoryAtom);
    if (!active || !host || !directory || !payload.question.trim()) return false;
    if (get(isBrowsingAtom)) return false;

    // Position in the flow is part of naming the step, so read it here rather than
    // making every caller work it out.
    const all = get(flowAtom)?.steps ?? [];
    const numbers = payload.steps.map((s) => all.findIndex((x) => x.id === s.id) + 1);
    const prompt = buildStepPrompt(payload.steps, payload.question, numbers, all.length);

    // Same session: type it into the terminal already running it. No new tab, no
    // snapshot -- the answer lands in the conversation that drew the flow.
    if (payload.mode === "same") {
      window.pty.write(host.sessionId, bracketedPaste(prompt) + "\r");
      return true;
    }

    const sessionId = await set(openTerminalAtom, directory);

    // Land it beside the terminal running the parent session rather than wherever
    // the active group happens to be. Two ptys cannot share one tab.
    const state = get(columnsStateAtom);
    const from = findTerminalTab(state, sessionId);
    const to = findTerminalTab(state, host.sessionId);
    if (from && to && from.groupId !== to.groupId) {
      set(moveTabToGroupAtom, {
        fromGroupId: from.groupId,
        tabIndex: from.index,
        toGroupId: to.groupId,
        insertIndex: to.index + 1,
      });
    }

    window.pty.write(sessionId, forkCommand(active.sessionId, prompt) + "\r");
    return true;
  },
);

// ---- Every flow ever drawn ----

export type StoredFlow = {
  sessionId: string;
  label: string | null;
  directory: string;
  steps: number;
  hasDraft: boolean;
  updatedAt: number | null;
  live: boolean;
};

export const storedFlowsAtom = atom<StoredFlow[]>((get) => {
  const live = new Set(get(liveSessionsAtom).map((s) => s.sessionId));
  return Object.entries(get(flowBySessionAtom))
    .map(([sessionId, rec]) => ({
      sessionId,
      label: rec.label ?? null,
      directory: rec.directory,
      steps: rec.flow?.steps.length ?? 0,
      hasDraft: !!rec.draft,
      updatedAt: rec.updatedAt ?? null,
      live: live.has(sessionId),
    }))
    .sort((a, b) => Number(b.live) - Number(a.live) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
});

export const openStoredFlowAtom = atom(null, (_get, set, sessionId: string) => {
  set(browsedSessionAtom, sessionId);
  set(selectedNodeIdsAtom, new Set<string>());
  set(openFlowAtom);
});

export const deleteFlowRecordAtom = atom(null, (get, set, sessionId: string) => {
  const all = get(flowBySessionAtom);
  if (!all[sessionId]) return false;
  const { [sessionId]: _gone, ...rest } = all;
  set(flowBySessionAtom, rest);
  if (get(browsedSessionAtom) === sessionId) set(browsedSessionAtom, null);
  if (get(pinnedSessionAtom) === sessionId) set(pinnedSessionAtom, null);
  debouncedSaveFlow();
  return true;
});

// ---- Persistence (mirrors fileTreeStore) ----

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let ready = false;

export function flushFlowSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!ready) return;
  const store = getDefaultStore();
  window.store.write("flow.json", {
    records: store.get(flowBySessionAtom),
    // The canvas comes back showing what it showed, even though the session that
    // drew it is gone by the next launch.
    browsed: store.get(browsedSessionAtom),
  });
}

export function debouncedSaveFlow() {
  if (!ready) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushFlowSave, 500);
}

export function initFlowListeners() {
  window.addEventListener("beforeunload", flushFlowSave);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushFlowSave();
  });
}

// Steps used to carry a `description` and a single `tag`. Both were renamed once
// the card grew its own budget, and a saved flow would otherwise come back with
// its prose gone -- the one thing nobody would think to look for.
function migrateFlow(flow: any): Flow | null {
  if (!flow?.steps?.length) return null;
  return {
    ...flow,
    steps: flow.steps.map((s: any) => {
      const { description, tag, ...rest } = s ?? {};
      return {
        ...rest,
        summary: s?.summary ?? description ?? undefined,
        tags: s?.tags ?? (tag ? [tag] : undefined),
      };
    }),
  };
}

export const loadFlowAtom = atom(null, async (_get, set) => {
  try {
    // Named callgraph.json before the feature was. Fall back to it once so an
    // upgrade keeps every saved flow; the next debounced save writes the new name.
    const saved =
      (await window.store.read("flow.json")) ??
      (await window.store.read("callgraph.json"));
    const records = saved?.records;
    if (records && typeof records === "object") {
      const kept: Record<string, FlowRecord> = {};
      for (const [key, rec] of Object.entries(records as Record<string, any>)) {
        if (!rec) continue;
        // Records used to be keyed by directory and name their session inside. The
        // session is the key now, so re-key by the id the old record already carried;
        // one with no session was only ever reachable through a picker that is gone.
        const legacy = "session" in rec;
        const id = legacy ? rec.session?.sessionId : key;
        if (!id || (!rec.flow && !rec.draft)) continue;
        // Repair records written before viewports were gated on having a flow.
        const framed = rec.flow?.steps?.length;
        kept[id] = {
          directory: (legacy ? key : rec.directory) ?? "",
          label: (legacy ? rec.session?.label : rec.label) ?? null,
          flow: migrateFlow(rec.flow),
          viewport: framed ? rec.viewport ?? null : null,
          positions: framed ? rec.positions ?? null : null,
          viewed: rec.viewed ?? null,
          status: rec.status ?? null,
          draft: rec.draft ?? null,
          updatedAt: rec.updatedAt ?? null,
        };
      }
      set(flowBySessionAtom, kept);
      const browsed = saved?.browsed;
      if (typeof browsed === "string" && kept[browsed]) set(browsedSessionAtom, browsed);
    }
  } catch {
    // A corrupt or missing file just means no saved flows.
  }
  ready = true;
});
