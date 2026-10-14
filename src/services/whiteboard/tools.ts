import { getDefaultStore } from "jotai";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { settingsAtom } from "../../stores/directoryStore";
import { openWhiteboardAtom } from "../../stores/editorStore";
import {
  boardsByDirAtom,
  findLiveBoard,
  loadBoardsAtom,
  openRecentBoardAtom,
  propose,
  proposalsAtom,
  saveSemantics,
  type LiveBoard,
} from "../../stores/whiteboardStore";
import { toRepoRelative, trimSlash } from "../ontology/normalize";
import type { CodeReference } from "../ontology/types";
import { applyOps, snapshot } from "./apply";
import { codeLink, parseCodeLink, type Decision, type ShapeSemantics } from "./doc";
import {
  OpError,
  checkAgainstScene,
  isAdditive,
  isInside,
  overlaps,
  parseOps,
  parseRegion,
  summarize,
  type Box,
  type Op,
  type SceneElement,
} from "./ops";

type McpContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
type Result = { content: McpContent[]; isError?: boolean };

const text = (t: string): Result => ({ content: [{ type: "text", text: t }] });
const json = (v: unknown, image?: string): Result => ({
  content: [
    { type: "text", text: JSON.stringify(v, null, 1) },
    ...(image ? [{ type: "image" as const, data: image.replace(/^data:image\/\w+;base64,/, ""), mimeType: "image/png" }] : []),
  ],
});
const error = (t: string): Result => ({ content: [{ type: "text", text: t }], isError: true });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// A board must be mounted to be edited, so a call for the repo on screen opens its latest board.
async function ensureBoard(args: any): Promise<LiveBoard> {
  const dir = trimSlash(args?.cwd);
  if (!dir) throw new OpError("cwd is required: your working directory, absolute.");
  const boardId = typeof args.boardId === "string" ? args.boardId : undefined;
  let live = findLiveBoard(dir, boardId);
  if (!live) {
    const store = getDefaultStore();
    const onScreen = trimSlash(store.get(settingsAtom).directory) === dir;
    if (!onScreen) throw new OpError(`No whiteboard is open for ${dir}, and that repo isn't the one on screen.`);
    if (boardId) {
      const meta = (await store.set(loadBoardsAtom, dir)).find((b) => b.id === boardId);
      if (!meta) throw new OpError(`No whiteboard "${boardId}" in ${dir}.`);
      store.set(openWhiteboardAtom, { dir, id: meta.id, name: meta.name });
    } else {
      await store.set(openRecentBoardAtom, dir);
    }
    for (let i = 0; i < 40 && !live; i++) {
      await sleep(100);
      live = findLiveBoard(dir, boardId);
    }
    if (!live) throw new OpError("Opened the whiteboard but it didn't finish loading; try again.");
  }
  for (let i = 0; i < 40 && live.savedVersion < 0; i++) await sleep(100);
  return live;
}

const containerOf = (e: object) => (e as { containerId?: string | null }).containerId;

const sceneOf = (b: LiveBoard) => b.api.getSceneElements() as unknown as readonly SceneElement[];

function viewportBox(b: LiveBoard): Box | null {
  const a = b.api.getAppState();
  const zoom = a.zoom.value;
  if (!a.width || !a.height) return null;
  return { x: -a.scrollX, y: -a.scrollY, width: a.width / zoom, height: a.height / zoom };
}

const selectedIds = (b: LiveBoard) => {
  const sel = b.api.getAppState().selectedElementIds;
  return Object.keys(sel).filter((k) => sel[k]);
};

function boardName(b: LiveBoard) {
  return getDefaultStore().get(boardsByDirAtom)[b.dir]?.find((m) => m.id === b.id)?.name ?? b.id;
}

async function context(b: LiveBoard, args: any, defaultImage: boolean) {
  const region = parseRegion(args.region);
  const selection = selectedIds(b);
  const viewport = viewportBox(b);
  const scope: string = region ? "region" : args.scope ?? (selection.length ? "selection" : "viewport");
  const sel = new Set(selection);
  const keep = (e: SceneElement) =>
    scope === "full" ? true
    : scope === "region" ? overlaps(region!, e)
    : scope === "selection" ? sel.has(e.id)
    : !viewport || overlaps(viewport, e);
  const shapes = summarize(sceneOf(b), keep);
  const ids = new Set(shapes.map((s) => s.id));
  const semantics = Object.fromEntries(Object.entries(b.semantics.shapes).filter(([id]) => ids.has(id)));
  const wantImage = args.image ?? defaultImage;
  const image =
    wantImage && shapes.length
      ? await snapshot(b.api, b.api.getSceneElements().filter((e) => ids.has(e.id) || ids.has(containerOf(e) ?? "")))
      : undefined;
  return json(
    {
      board: { id: b.id, name: boardName(b) },
      boards: (getDefaultStore().get(boardsByDirAtom)[b.dir] ?? []).map((m) => ({ id: m.id, name: m.name })),
      scope,
      viewport,
      selection,
      shapes,
      semantics,
      decisions: b.semantics.decisions,
      pendingProposals: (getDefaultStore().get(proposalsAtom)[b.id] ?? []).map((p) => ({ id: p.id, summary: p.summary, changes: p.ops.length })),
      recentOutcomes: b.outcomes,
    },
    image,
  );
}

async function stage(b: LiveBoard, ops: Op[], summary: string, forceProposal: boolean): Promise<Result> {
  checkAgainstScene(ops, sceneOf(b));
  const scene = sceneOf(b);
  const direct = forceProposal ? [] : ops.filter((o) => isAdditive(o, scene));
  const review = forceProposal ? ops : ops.filter((o) => !isAdditive(o, scene));
  if (direct.length) applyOps(b.api, direct);
  const p = review.length ? await propose(b, summary, review) : null;
  const created = direct.flatMap((o) => (o.op === "create" ? [o.shape.id] : o.op === "connect" ? [o.connect.id] : []));
  return json({
    applied: direct.length,
    created,
    proposal: p ? { id: p.id, changes: p.ops.length, status: "waiting for the user to accept or reject on the canvas" } : null,
  });
}

const str = (v: unknown, max = 2000) => (typeof v === "string" ? v.slice(0, max) : undefined);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string").slice(0, 50).map((s) => s.slice(0, 2000)) : undefined);
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function annotate(b: LiveBoard, args: any): Result {
  const live = new Set(sceneOf(b).map((e) => e.id));
  const shapes = args.shapes && typeof args.shapes === "object" ? args.shapes : {};
  const decisions = args.decisions && typeof args.decisions === "object" ? args.decisions : {};
  const missing = [...Object.keys(shapes), ...Object.keys(decisions)].filter(
    (id) => !live.has(id) && !sceneOf(b).some((e) => e.groupIds.includes(id)),
  );
  if (missing.length) return error(`Unknown shape or group ids: ${missing.join(", ")}`);
  for (const [id, raw] of Object.entries<any>(shapes)) {
    const s: ShapeSemantics = clean({
      interpretation: str(raw?.interpretation),
      confidence: typeof raw?.confidence === "number" ? Math.max(0, Math.min(1, raw.confidence)) : undefined,
      relatedIds: strs(raw?.relatedIds),
      notes: str(raw?.notes),
    });
    b.semantics.shapes[id] = { ...b.semantics.shapes[id], ...s };
  }
  for (const [id, raw] of Object.entries<any>(decisions)) {
    const d: Decision = clean({
      chosen: str(raw?.chosen),
      alternatives: strs(raw?.alternatives),
      reasons: strs(raw?.reasons),
      limitations: strs(raw?.limitations),
      files: strs(raw?.files),
      status: str(raw?.status, 200),
    });
    b.semantics.decisions[id] = { ...b.semantics.decisions[id], ...d };
  }
  saveSemantics(b);
  return text(`Saved notes for ${Object.keys(shapes).length} shape(s) and ${Object.keys(decisions).length} decision(s).`);
}

async function attachCodeReference(b: LiveBoard, args: any): Promise<Result> {
  const el = b.api.getSceneElements().find((e) => e.id === args.id);
  if (!el) return error(`No shape with id "${args.id}".`);
  if (typeof args.path !== "string" || !args.path) return error("path is required.");
  if (!isInside(b.dir, args.path)) return error(`${args.path} is outside ${b.dir}; code references stay inside the repo.`);
  const rel = toRepoRelative(args.path, b.dir);
  const stat = await window.file.stat(`${b.dir}/${rel}`).catch(() => null);
  if (!stat?.exists) return error(`${rel} doesn't exist in ${b.dir}.`);
  const ref: CodeReference = clean({
    path: rel,
    line: Number.isInteger(args.line) && args.line > 0 ? args.line : undefined,
    symbol: str(args.symbol, 200),
  });
  const sem = (b.semantics.shapes[el.id] ??= {});
  sem.codeRefs = [...(sem.codeRefs ?? []).filter((r) => r.path !== ref.path || r.line !== ref.line), ref];
  saveSemantics(b);
  if (!el.link || parseCodeLink(el.link)) {
    const next = b.api.getSceneElementsIncludingDeleted().map((e) => (e.id === el.id ? newElementWith(e as any, { link: codeLink(ref) }) : e));
    b.api.updateScene({ elements: next as ExcalidrawElement[], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  }
  return text(`Linked ${el.id} to ${rel}${ref.line ? `:${ref.line}` : ""}.`);
}

async function getCodeReferences(b: LiveBoard, args: any): Promise<Result> {
  const only = Array.isArray(args.ids) ? new Set<string>(args.ids) : null;
  const refs: Array<{ id: string; ref: CodeReference }> = [];
  for (const [id, s] of Object.entries(b.semantics.shapes)) for (const ref of s.codeRefs ?? []) refs.push({ id, ref });
  for (const e of b.api.getSceneElements()) {
    const ref = parseCodeLink(e.link);
    if (ref && !refs.some((r) => r.id === e.id && r.ref.path === ref.path)) refs.push({ id: e.id, ref });
  }
  const out = await Promise.all(
    refs
      .filter((r) => !only || only.has(r.id))
      .map(async ({ id, ref }) => {
        const stat = await window.file.stat(`${b.dir}/${ref.path}`).catch(() => null);
        if (stat?.exists) return { id, ...ref };
        let suggestion: string | undefined;
        if (ref.symbol) {
          const res: any = await window.search.definition({ symbol: ref.symbol, cwd: b.dir }).catch(() => null);
          const hit = (res?.results ?? res ?? [])[0];
          if (hit) suggestion = `${toRepoRelative(hit.filePath, b.dir)}:${hit.line}`;
        }
        return { id, ...ref, stale: true, ...(suggestion ? { suggestion } : {}) };
      }),
  );
  return json({ references: out });
}

function focusRegion(b: LiveBoard, args: any): Result {
  const store = getDefaultStore();
  store.set(openWhiteboardAtom, { dir: b.dir, id: b.id, name: boardName(b) });
  const region = parseRegion(args.region);
  const ids: string[] = Array.isArray(args.ids) ? args.ids.filter((i: unknown) => typeof i === "string") : [];
  const targets = region
    ? [{ id: "focus-region", type: "rectangle", angle: 0, isDeleted: false, ...region } as unknown as ExcalidrawElement]
    : b.api.getSceneElements().filter((e) => ids.includes(e.id));
  if (!targets.length) return error("Give ids of shapes on this board or a region {x, y, width, height}.");
  if (ids.length)
    b.api.updateScene({
      appState: { selectedElementIds: Object.fromEntries(ids.map((i) => [i, true])) as any },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  setTimeout(() => b.api.scrollToContent(targets, { fitToViewport: true, viewportZoomFactor: 0.7, animate: true }), 50);
  return text(region ? "Showing that region." : `Showing ${targets.length} shape(s).`);
}

export async function handleWhiteboardTool(name: string, args: any): Promise<Result> {
  try {
    const b = await ensureBoard(args ?? {});
    const summary = typeof args.summary === "string" ? args.summary : "";
    switch (name) {
      case "whiteboard_getContext":
        return await context(b, args, true);
      case "whiteboard_getSelection":
        return await context(b, { ...args, scope: "selection" }, false);
      case "whiteboard_getSnapshot": {
        const ids = Array.isArray(args.ids) ? new Set<string>(args.ids) : null;
        const region = parseRegion(args.region);
        const els = b.api.getSceneElements().filter((e) =>
          ids ? ids.has(e.id) || ids.has(containerOf(e) ?? "") : region ? overlaps(region, e) : true,
        );
        if (!els.length) return error("Nothing to capture.");
        return json({ board: b.id, shapes: els.length }, await snapshot(b.api, els));
      }
      case "whiteboard_createShapes":
        return stage(b, parseOps({ create: args.shapes }), summary, false);
      case "whiteboard_addText":
        return stage(b, parseOps({ create: [{ id: args.id, type: "text", x: args.x, y: args.y, text: args.text, fontSize: args.fontSize, color: args.color }] }), summary, false);
      case "whiteboard_connectShapes":
        return stage(b, parseOps({ connect: args.connections }), summary, false);
      case "whiteboard_groupShapes":
        return stage(b, parseOps({ group: [args.ids] }), summary || "Group shapes", false);
      case "whiteboard_updateShapes":
        return stage(b, parseOps({ update: args.updates }), summary || "Change shapes", true);
      case "whiteboard_deleteShapes":
        return stage(b, parseOps({ delete: args.ids }), summary || "Delete shapes", true);
      case "whiteboard_proposeChanges":
        return stage(b, parseOps(args), summary || "Proposed changes", true);
      case "whiteboard_focusRegion":
        return focusRegion(b, args);
      case "whiteboard_attachCodeReference":
        return await attachCodeReference(b, args);
      case "whiteboard_getCodeReferences":
        return await getCodeReferences(b, args);
      case "whiteboard_annotate":
        return annotate(b, args);
      default:
        return error(`Unknown tool: ${name}`);
    }
  } catch (e) {
    if (e instanceof OpError) return error(e.message);
    throw e;
  }
}
