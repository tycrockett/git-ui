import { ONTOLOGY_TYPES, type OntologyType } from "../ontology/types";

// Everything here arrives from a tool call, so nothing is trusted.

export const COLORS = {
  blue: { strokeColor: "#1971c2", backgroundColor: "#a5d8ff" },
  green: { strokeColor: "#2f9e44", backgroundColor: "#b2f2bb" },
  red: { strokeColor: "#e03131", backgroundColor: "#ffc9c9" },
  orange: { strokeColor: "#e8590c", backgroundColor: "#ffd8a8" },
  purple: { strokeColor: "#9c36b5", backgroundColor: "#eebefa" },
  yellow: { strokeColor: "#f08c00", backgroundColor: "#ffec99" },
  gray: { strokeColor: "#495057", backgroundColor: "#e9ecef" },
  none: { strokeColor: "#1e1e1e", backgroundColor: "transparent" },
} as const;
export type ColorName = keyof typeof COLORS;

export const SHAPE_TYPES = ["rectangle", "ellipse", "diamond", "text", "frame"] as const;
export type ShapeType = (typeof SHAPE_TYPES)[number];

export type ShapeSpec = {
  id: string;
  type: ShapeType;
  x: number;
  y: number;
  width?: number;
  height?: number;
  text?: string;
  kind?: OntologyType;
  color?: ColorName;
  dashed?: boolean;
  fontSize?: number;
};

export type ConnectSpec = { id: string; from: string; to: string; label?: string; dashed?: boolean };

export type Patch = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  text?: string;
  color?: ColorName;
  dashed?: boolean;
  kind?: OntologyType;
};

export type Op =
  | { op: "create"; shape: ShapeSpec }
  | { op: "connect"; connect: ConnectSpec }
  | { op: "update"; id: string; patch: Patch }
  | { op: "delete"; id: string }
  | { op: "group"; ids: string[] };

export type Proposal = {
  id: string;
  summary: string;
  ops: Op[];
  baseVersions: Record<string, number>;
  createdAt: number;
};

export type SceneElement = {
  id: string;
  type: string;
  version: number;
  isDeleted?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  groupIds: readonly string[];
  containerId?: string | null;
  text?: string;
  customData?: Record<string, any>;
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  boundElements?: readonly { id: string; type: string }[] | null;
  frameId?: string | null;
  link?: string | null;
};

export class OpError extends Error {}

const MAX_OPS = 200;
const ID_RE = /^[A-Za-z0-9_:.-]{1,64}$/;

const fail = (msg: string): never => {
  throw new OpError(msg);
};

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

function num(v: unknown, field: string, opts: { min?: number; max?: number; optional?: boolean } = {}): number | undefined {
  if (v === undefined && opts.optional) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v)) return fail(`${field} must be a finite number`);
  if (opts.min !== undefined && v < opts.min) fail(`${field} must be >= ${opts.min}`);
  if (opts.max !== undefined && v > opts.max) fail(`${field} must be <= ${opts.max}`);
  return v;
}

const coord = (v: unknown, field: string, optional = false) => num(v, field, { min: -1e6, max: 1e6, optional });
const size = (v: unknown, field: string) => num(v, field, { min: 1, max: 1e5, optional: true });

function id(v: unknown, field: string): string {
  if (typeof v !== "string" || !ID_RE.test(v)) fail(`${field} must match ${ID_RE}`);
  return v as string;
}

function str(v: unknown, field: string, max: number, optional = true): string | undefined {
  if (v === undefined && optional) return undefined;
  if (typeof v !== "string" || v.length > max) fail(`${field} must be a string of at most ${max} chars`);
  return v as string;
}

function enumOf<T extends string>(v: unknown, values: readonly T[], field: string): T | undefined {
  if (v === undefined) return undefined;
  if (!values.includes(v as T)) fail(`${field} must be one of ${values.join(", ")}`);
  return v as T;
}

const bool = (v: unknown, field: string) => {
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") fail(`${field} must be a boolean`);
  return v as boolean;
};

const COLOR_NAMES = Object.keys(COLORS) as ColorName[];

let seq = 0;
export const freshId = (prefix = "ai") => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function parseShape(raw: unknown, at: string): ShapeSpec {
  if (!isObj(raw)) return fail(`${at} must be an object`);
  const type = enumOf(raw.type ?? "rectangle", SHAPE_TYPES, `${at}.type`)!;
  const text = str(raw.text, `${at}.text`, 5000);
  if (type === "text" && !text) fail(`${at}.text is required for a text shape`);
  return {
    id: raw.id === undefined ? freshId() : id(raw.id, `${at}.id`),
    type,
    x: coord(raw.x, `${at}.x`)!,
    y: coord(raw.y, `${at}.y`)!,
    width: size(raw.width, `${at}.width`),
    height: size(raw.height, `${at}.height`),
    text,
    kind: enumOf(raw.kind, ONTOLOGY_TYPES, `${at}.kind`),
    color: enumOf(raw.color, COLOR_NAMES, `${at}.color`),
    dashed: bool(raw.dashed, `${at}.dashed`),
    fontSize: num(raw.fontSize, `${at}.fontSize`, { min: 8, max: 120, optional: true }),
  };
}

export function parseConnect(raw: unknown, at: string): ConnectSpec {
  if (!isObj(raw)) return fail(`${at} must be an object`);
  return {
    id: raw.id === undefined ? freshId("arrow") : id(raw.id, `${at}.id`),
    from: id(raw.from, `${at}.from`),
    to: id(raw.to, `${at}.to`),
    label: str(raw.label, `${at}.label`, 500),
    dashed: bool(raw.dashed, `${at}.dashed`),
  };
}

export function parsePatch(raw: unknown, at: string): Patch {
  if (!isObj(raw)) return fail(`${at} must be an object`);
  const allowed = new Set(["x", "y", "width", "height", "text", "color", "dashed", "kind"]);
  for (const k of Object.keys(raw)) if (!allowed.has(k)) fail(`${at}.${k} is not an editable field (${[...allowed].join(", ")})`);
  const patch: Patch = {
    x: coord(raw.x, `${at}.x`, true),
    y: coord(raw.y, `${at}.y`, true),
    width: size(raw.width, `${at}.width`),
    height: size(raw.height, `${at}.height`),
    text: str(raw.text, `${at}.text`, 5000),
    color: enumOf(raw.color, COLOR_NAMES, `${at}.color`),
    dashed: bool(raw.dashed, `${at}.dashed`),
    kind: enumOf(raw.kind, ONTOLOGY_TYPES, `${at}.kind`),
  };
  for (const k of Object.keys(patch) as (keyof Patch)[]) if (patch[k] === undefined) delete patch[k];
  if (!Object.keys(patch).length) fail(`${at} changes nothing`);
  return patch;
}

function list(v: unknown, field: string): unknown[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) return fail(`${field} must be an array`);
  return v;
}

// Accepts the proposeChanges body; the single-purpose tools are this with one list filled.
export function parseOps(raw: Record<string, any>): Op[] {
  const ops: Op[] = [
    ...list(raw.create, "create").map((s, i) => ({ op: "create" as const, shape: parseShape(s, `create[${i}]`) })),
    ...list(raw.connect, "connect").map((c, i) => ({ op: "connect" as const, connect: parseConnect(c, `connect[${i}]`) })),
    ...list(raw.update, "update").map((u, i) => {
      if (!isObj(u)) return fail(`update[${i}] must be an object`);
      const { id: target, ...rest } = u;
      return { op: "update" as const, id: id(target, `update[${i}].id`), patch: parsePatch(rest, `update[${i}]`) };
    }),
    ...list(raw.delete, "delete").map((d, i) => ({ op: "delete" as const, id: id(d, `delete[${i}]`) })),
    ...list(raw.group, "group").map((g, i) => {
      const ids = list(g, `group[${i}]`).map((x, j) => id(x, `group[${i}][${j}]`));
      if (ids.length < 2) fail(`group[${i}] needs at least two ids`);
      return { op: "group" as const, ids };
    }),
  ];
  if (!ops.length) fail("No changes given.");
  if (ops.length > MAX_OPS) fail(`At most ${MAX_OPS} changes per call.`);
  return ops;
}

const targets = (op: Op): string[] =>
  op.op === "update" || op.op === "delete" ? [op.id] : op.op === "group" ? op.ids : op.op === "connect" ? [op.connect.from, op.connect.to] : [];

// New ids must be new, targets must exist (or be created earlier in the same batch).
export function checkAgainstScene(ops: Op[], scene: readonly SceneElement[]) {
  const live = new Map(scene.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
  const created = new Set<string>();
  for (const op of ops) {
    const newId = op.op === "create" ? op.shape.id : op.op === "connect" ? op.connect.id : null;
    if (newId) {
      if (live.has(newId) || created.has(newId)) fail(`id "${newId}" is already taken`);
      created.add(newId);
    }
    for (const t of targets(op)) {
      if (!live.has(t) && !created.has(t)) fail(`No shape with id "${t}" on this board.`);
      const el = live.get(t);
      if (el?.containerId) fail(`"${t}" is the label of "${el.containerId}"; target the container instead.`);
    }
  }
}

// Additive means it can only add: agents apply these straight away; everything else waits for review.
export const isAdditive = (op: Op, scene: readonly SceneElement[]): boolean => {
  if (op.op === "create" || op.op === "connect") return true;
  if (op.op === "group") {
    const byId = new Map(scene.map((e) => [e.id, e]));
    return op.ids.every((i) => byId.get(i)?.customData?.by === "agent" || !byId.has(i));
  }
  return false;
};

export function buildProposal(summary: string, ops: Op[], scene: readonly SceneElement[]): Proposal {
  const byId = new Map(scene.map((e) => [e.id, e]));
  const baseVersions: Record<string, number> = {};
  for (const op of ops)
    if (op.op !== "connect") for (const t of targets(op)) if (byId.has(t)) baseVersions[t] = byId.get(t)!.version;
  return { id: freshId("proposal"), summary: summary.slice(0, 500) || "Agent changes", ops, baseVersions, createdAt: Date.now() };
}

// An op conflicts when a shape it would change has been edited (or removed) since the agent looked.
export function splitConflicts(p: Proposal, scene: readonly SceneElement[], chosen?: Set<number>) {
  const byId = new Map(scene.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
  const apply: Op[] = [];
  const conflicts: Array<{ op: Op; reason: string }> = [];
  p.ops.forEach((op, i) => {
    if (chosen && !chosen.has(i)) return;
    for (const t of op.op === "connect" ? [] : targets(op)) {
      const base = p.baseVersions[t];
      if (base === undefined) continue;
      const now = byId.get(t);
      if (!now) return conflicts.push({ op, reason: `"${t}" was deleted` });
      if (now.version !== base) return conflicts.push({ op, reason: `"${t}" was edited` });
    }
    apply.push(op);
  });
  return { apply, conflicts };
}

export type Box = { x: number; y: number; width: number; height: number };

export const overlaps = (a: Box, b: Box) =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

export function parseRegion(raw: unknown): Box | undefined {
  if (raw === undefined) return undefined;
  if (!isObj(raw)) return fail("region must be {x, y, width, height}");
  return {
    x: coord(raw.x, "region.x")!,
    y: coord(raw.y, "region.y")!,
    width: num(raw.width, "region.width", { min: 1, max: 1e6 })!,
    height: num(raw.height, "region.height", { min: 1, max: 1e6 })!,
  };
}

export type ShapeSummary = {
  id: string;
  type: string;
  text?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind?: string;
  by?: string;
  from?: string;
  to?: string;
  groupIds?: string[];
  frameId?: string;
  codeRef?: string;
};

// Bound labels fold into their container; arrows ride along when both ends are in view.
export function summarize(scene: readonly SceneElement[], keep: (e: SceneElement) => boolean): ShapeSummary[] {
  const live = scene.filter((e) => !e.isDeleted && !e.customData?.preview);
  const labels = new Map<string, string>();
  for (const e of live) if (e.containerId && e.text !== undefined) labels.set(e.containerId, e.text);
  const kept = new Set(live.filter((e) => !e.containerId && keep(e)).map((e) => e.id));
  for (const e of live)
    if (e.type === "arrow" && e.startBinding && e.endBinding && kept.has(e.startBinding.elementId) && kept.has(e.endBinding.elementId))
      kept.add(e.id);
  const r = Math.round;
  return live
    .filter((e) => kept.has(e.id))
    .map((e) => {
      const s: ShapeSummary = { id: e.id, type: e.type, x: r(e.x), y: r(e.y), width: r(e.width), height: r(e.height) };
      const text = e.type === "text" ? e.text : labels.get(e.id);
      if (text) s.text = text;
      if (e.customData?.kind) s.kind = e.customData.kind;
      if (e.customData?.by) s.by = e.customData.by;
      if (e.startBinding) s.from = e.startBinding.elementId;
      if (e.endBinding) s.to = e.endBinding.elementId;
      if (e.groupIds.length) s.groupIds = [...e.groupIds];
      if (e.frameId) s.frameId = e.frameId;
      if (e.link) s.codeRef = e.link;
      return s;
    });
}

export const isInside = (root: string, p: string): boolean => {
  const norm = (s: string) => {
    const out: string[] = [];
    for (const part of s.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") out.pop();
      else out.push(part);
    }
    return "/" + out.join("/");
  };
  const r = norm(root);
  const full = norm(p.startsWith("/") ? p : `${root}/${p}`);
  return full === r || full.startsWith(r + "/");
};
