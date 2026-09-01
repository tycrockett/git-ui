import { atom, getDefaultStore } from "jotai";
import { settingsAtom } from "./directoryStore";

// A plan is what a claude session is holding in plan mode, cut into pieces. Each
// piece carries the decisions it has made and the ones it has not, and the scene
// derives everything it draws from those two lists -- nothing about colour or
// height ever crosses the wire.
export type PlanPiece = {
  id: string;
  label: string;
  summary?: string;
  settled: string[];
  open: string[];
};

export type PlanCamera = {
  position: [number, number, number];
  target: [number, number, number];
};

export type PlanRecord = {
  pieces: PlanPiece[];
  selected: string[];
  camera?: PlanCamera | null;
};

export const MIN_HEIGHT = 0.35;
export const MAX_HEIGHT = 2.6;
// A constant, never the plan's own tallest piece: normalising against the maximum
// would make one big new piece shrink every other cube on the next setPlan.
export const DECISION_DIVISOR = 8;

export const decisionCount = (p: PlanPiece) => p.settled.length + p.open.length;

export function hardnessOf(p: PlanPiece): number {
  const total = decisionCount(p);
  return total ? p.settled.length / total : 0;
}

export function cubeHeight(p: PlanPiece): number {
  const reach = Math.min(decisionCount(p) / DECISION_DIVISOR, 1);
  return MIN_HEIGHT + reach * (MAX_HEIGHT - MIN_HEIGHT);
}

const trimSlash = (p: unknown) =>
  typeof p === "string" ? p.trim().replace(/\/+$/, "") : "";

const strings = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((s): s is string => typeof s === "string" && !!s.trim()).map((s) => s.trim())
    : [];

const slug = (label: string) =>
  label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "piece";

export function normalizePieces(raw: unknown): PlanPiece[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PlanPiece[] = [];
  for (const r of raw as any[]) {
    const label = typeof r?.label === "string" ? r.label.trim() : "";
    if (!label) continue;
    let id = (typeof r?.id === "string" && r.id.trim()) || slug(label);
    while (seen.has(id)) id = `${id}-2`;
    seen.add(id);
    const summary = typeof r?.summary === "string" && r.summary.trim() ? r.summary.trim() : undefined;
    out.push({ id, label, summary, settled: strings(r?.settled), open: strings(r?.open) });
  }
  return out;
}

// A patch names pieces that already exist and resends their whole settled/open.
// Unnamed pieces are left exactly as they are.
export function patchPieces(pieces: PlanPiece[], raw: unknown): { pieces: PlanPiece[]; patched: number } {
  if (!Array.isArray(raw)) return { pieces, patched: 0 };
  const byId = new Map((raw as any[]).filter((r) => typeof r?.id === "string").map((r) => [r.id.trim(), r]));
  let patched = 0;
  const next = pieces.map((p) => {
    const r = byId.get(p.id);
    if (!r) return p;
    patched++;
    return {
      ...p,
      label: typeof r.label === "string" && r.label.trim() ? r.label.trim() : p.label,
      summary: typeof r.summary === "string" && r.summary.trim() ? r.summary.trim() : p.summary,
      settled: "settled" in r ? strings(r.settled) : p.settled,
      open: "open" in r ? strings(r.open) : p.open,
    };
  });
  return { pieces: next, patched };
}

export const pruneSelected = (selected: string[], pieces: PlanPiece[]) => {
  const ids = new Set(pieces.map((p) => p.id));
  return selected.filter((id) => ids.has(id));
};

export const planByDirectoryAtom = atom<Record<string, PlanRecord>>({});

export const planDirectoryAtom = atom((get) => trimSlash(get(settingsAtom).directory));

export const planAtom = atom<PlanRecord | null>((get) => {
  const dir = get(planDirectoryAtom);
  return dir ? get(planByDirectoryAtom)[dir] ?? null : null;
});

export const planPiecesAtom = atom((get) => get(planAtom)?.pieces ?? []);

export const selectedPieceIdsAtom = atom((get) => new Set(get(planAtom)?.selected ?? []));

export const selectedPiecesAtom = atom((get) => {
  const selected = get(selectedPieceIdsAtom);
  return get(planPiecesAtom).filter((p) => selected.has(p.id));
});

export const planErrorAtom = atom<string | null>(null);

function writeAt(directory: string, patch: (rec: PlanRecord) => PlanRecord) {
  const store = getDefaultStore();
  const all = store.get(planByDirectoryAtom);
  const current = all[directory] ?? { pieces: [], selected: [], camera: null };
  store.set(planByDirectoryAtom, { ...all, [directory]: patch(current) });
  debouncedSavePlan();
}

export const applyPlanAtom = atom(
  null,
  (_get, _set, payload: { directory: string; pieces: unknown }) => {
    const directory = trimSlash(payload.directory);
    if (!directory) return 0;
    const pieces = normalizePieces(payload.pieces);
    writeAt(directory, (rec) => ({ ...rec, pieces, selected: pruneSelected(rec.selected, pieces) }));
    return pieces.length;
  },
);

export type PatchResult = { error: string } | { patched: number };

export const patchPlanAtom = atom(
  null,
  (get, _set, payload: { directory: string; pieces: unknown }): PatchResult => {
    const directory = trimSlash(payload.directory);
    if (!directory) return { error: "cwd is required" };
    const current = get(planByDirectoryAtom)[directory];
    if (!current?.pieces.length) return { error: `No plan drawn for ${directory} yet.` };
    const { pieces, patched } = patchPieces(current.pieces, payload.pieces);
    if (!patched) return { error: "None of those ids are in the plan." };
    writeAt(directory, (rec) => ({ ...rec, pieces }));
    return { patched };
  },
);

export const selectPieceAtom = atom(
  null,
  (get, _set, payload: { id: string; additive?: boolean }) => {
    const directory = get(planDirectoryAtom);
    if (!directory) return;
    writeAt(directory, (rec) => {
      const has = rec.selected.includes(payload.id);
      const selected = payload.additive
        ? has
          ? rec.selected.filter((id) => id !== payload.id)
          : [...rec.selected, payload.id]
        : has && rec.selected.length === 1
          ? []
          : [payload.id];
      return { ...rec, selected };
    });
  },
);

export const clearPlanSelectionAtom = atom(null, (get) => {
  const directory = get(planDirectoryAtom);
  if (!directory) return;
  writeAt(directory, (rec) => (rec.selected.length ? { ...rec, selected: [] } : rec));
});

export const planCameraAtom = atom(
  (get) => get(planAtom)?.camera ?? null,
  (get, _set, camera: PlanCamera) => {
    const directory = get(planDirectoryAtom);
    // An empty scene's camera is not worth keeping, and saving it would hand the
    // next plan a viewpoint framing nothing.
    if (!directory || !get(planPiecesAtom).length) return;
    writeAt(directory, (rec) => ({ ...rec, camera }));
  },
);

// ---- Persistence (mirrors flowStore) ----

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let ready = false;

export function flushPlanSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!ready) return;
  window.store.write("plan.json", { records: getDefaultStore().get(planByDirectoryAtom) });
}

export function debouncedSavePlan() {
  if (!ready) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushPlanSave, 500);
}

export function initPlanListeners() {
  window.addEventListener("beforeunload", flushPlanSave);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPlanSave();
  });
}

export const loadPlanAtom = atom(null, async (_get, set) => {
  try {
    const saved = await window.store.read("plan.json");
    const records = saved?.records;
    if (records && typeof records === "object") {
      const kept: Record<string, PlanRecord> = {};
      for (const [dir, rec] of Object.entries(records as Record<string, any>)) {
        const pieces = normalizePieces(rec?.pieces);
        kept[dir] = {
          pieces,
          selected: pruneSelected(strings(rec?.selected), pieces),
          camera: rec?.camera ?? null,
        };
      }
      set(planByDirectoryAtom, kept);
    }
  } catch (error) {
    console.error("Failed to load plan.json:", error);
  } finally {
    ready = true;
  }
});
