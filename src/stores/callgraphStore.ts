import { atom } from "jotai";
import Fuse from "fuse.js";
import { settingsAtom } from "./directoryStore";

// A flow is what one Claude session reports it is working on: the steps of a
// system, in order, with the files behind each step as metadata.

export type FlowStep = {
  id: string;
  label: string;
  description?: string;
  files: string[];
};

export type FlowEdge = { source: string; target: string };

export type Flow = { steps: FlowStep[]; edges: FlowEdge[] };

export const flowAtom = atom<Flow | null>(null);
export const callgraphErrorAtom = atom<string | null>(null);

export const selectedNodeIdsAtom = atom<Set<string>>(new Set<string>());
export const callgraphSearchQueryAtom = atom("");

export const callgraphSidebarVisibleAtom = atom(true);
export const callgraphSidebarWidthAtom = atom(320);

// ---- Claude session drive ----
// The flow is a view onto one claude session. Picked once when the tab opens;
// re-picking means closing the tab and running /callgraph again.

// `directory` is where the connection was made -- the picker's listing is scoped
// to it, so the connection dies when Bolt moves elsewhere.
export type ClaudeSessionRef = {
  pid: number;
  sessionId: string;
  label: string | null;
  directory: string;
};
export const connectedSessionAtom = atom<ClaudeSessionRef | null>(null);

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

export type RawStep = {
  id?: string;
  label?: string;
  description?: string;
  files?: string[];
  next?: string[];
};

// Array order is the spine: each step flows into the one after it. A step that
// declares `next` replaces its spine edge, so a fork or a jump is explicit and a
// terminal branch gets no bogus edge to whatever happens to follow it.
export function buildFlow(raw: RawStep[], dir: string): Flow {
  const steps: FlowStep[] = [];
  const nextById = new Map<string, string[]>();

  for (let i = 0; i < raw.length; i++) {
    const r = raw[i] || {};
    const label = typeof r.label === "string" ? r.label.trim() : "";
    if (!label) continue;
    const id = typeof r.id === "string" && r.id.trim() ? r.id.trim() : `step-${i + 1}`;
    if (steps.some((s) => s.id === id)) continue;

    const description =
      typeof r.description === "string" && r.description.trim() ? r.description.trim() : undefined;
    const files = (Array.isArray(r.files) ? r.files : [])
      .filter((f): f is string => typeof f === "string")
      .map((f) => toRepoRelative(f, dir))
      .filter(Boolean);

    steps.push({ id, label, description, files });

    // An explicit empty `next` ends the branch; only an absent one falls through
    // to the spine, so presence of the key is what matters, not its length.
    if (Array.isArray(r.next)) {
      nextById.set(
        id,
        r.next.filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter(Boolean),
      );
    }
  }

  const ids = new Set(steps.map((s) => s.id));
  const edges: FlowEdge[] = [];
  const seen = new Set<string>();
  const add = (source: string, target: string) => {
    const key = source + " " + target;
    if (source === target || !ids.has(target) || seen.has(key)) return;
    seen.add(key);
    edges.push({ source, target });
  };

  for (let i = 0; i < steps.length; i++) {
    const declared = nextById.get(steps[i].id);
    if (declared) {
      for (const t of declared) add(steps[i].id, t);
      continue;
    }
    if (steps[i + 1]) add(steps[i].id, steps[i + 1].id);
  }

  return { steps, edges };
}

export const applyFlowAtom = atom(null, (get, set, raw: RawStep[]) => {
  const flow = buildFlow(raw, get(settingsAtom).directory);
  set(flowAtom, flow.steps.length > 0 ? flow : null);
  set(selectedNodeIdsAtom, new Set<string>());
});

export const disconnectCallgraphAtom = atom(null, (_get, set) => {
  set(connectedSessionAtom, null);
  set(callgraphErrorAtom, null);
  set(flowAtom, null);
  set(selectedNodeIdsAtom, new Set<string>());
  set(callgraphSearchQueryAtom, "");
});

// ---- Derived views ----

export const searchIndexAtom = atom((get) => {
  const flow = get(flowAtom);
  if (!flow) return null;
  const records = flow.steps.map((s) => ({
    id: s.id,
    label: s.label,
    description: s.description ?? "",
    files: s.files.join(" "),
  }));
  return new Fuse(records, {
    keys: [
      { name: "label", weight: 2 },
      { name: "description", weight: 1.5 },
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

  const query = get(callgraphSearchQueryAtom).trim();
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
    set(callgraphSidebarVisibleAtom, true);
  },
);

export const selectNodesAtom = atom(null, (_get, set, nodeIds: string[]) => {
  set(selectedNodeIdsAtom, new Set(nodeIds));
  if (nodeIds.length > 0) set(callgraphSidebarVisibleAtom, true);
});

export const clearSelectionAtom = atom(null, (_get, set) => {
  set(selectedNodeIdsAtom, new Set());
});
