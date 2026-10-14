import { CaptureUpdateAction, convertToExcalidrawElements, exportToBlob, newElementWith, restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { COLORS, freshId, type Box, type ConnectSpec, type Op, type Patch, type Proposal, type ShapeSpec } from "./ops";

type El = ExcalidrawElement & Record<string, any>;

const DEFAULT_SIZE: Record<string, [number, number]> = { rectangle: [200, 80], ellipse: [160, 100], diamond: [160, 120], frame: [600, 400] };

function shapeSkeleton(s: ShapeSpec, extra: Record<string, any> = {}): any {
  const color = COLORS[s.color ?? (s.type === "text" || s.type === "frame" ? "none" : "blue")];
  const { customData: extraData, ...rest } = extra;
  const base = {
    id: s.id,
    x: s.x,
    y: s.y,
    strokeColor: color.strokeColor,
    ...rest,
    customData: { by: "agent", ...(s.kind ? { kind: s.kind } : {}), ...extraData },
  };
  if (s.type === "text") return { ...base, type: "text", text: s.text, fontSize: s.fontSize ?? 20 };
  const [w, h] = DEFAULT_SIZE[s.type];
  if (s.type === "frame") return { ...base, type: "frame", width: s.width ?? w, height: s.height ?? h, name: s.text ?? null };
  return {
    ...base,
    type: s.type,
    width: s.width ?? w,
    height: s.height ?? h,
    backgroundColor: color.backgroundColor,
    fillStyle: "solid",
    roundness: s.type === "rectangle" ? { type: 3 } : null,
    strokeStyle: s.dashed ? "dashed" : "solid",
    ...(s.text ? { label: { text: s.text, fontSize: s.fontSize ?? 20 } } : {}),
  };
}

const center = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

// Where the centre-to-centre line leaves the box; close enough for ellipses and diamonds too.
function edgePoint(b: Box, toward: { x: number; y: number }) {
  const c = center(b);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (!dx && !dy) return c;
  const t = Math.min(Math.abs(b.width / 2 / (dx || 1e-9)), Math.abs(b.height / 2 / (dy || 1e-9)));
  return { x: c.x + dx * t, y: c.y + dy * t };
}

function arrowSkeleton(c: ConnectSpec, a: Box, b: Box, extra: Record<string, any> = {}): any {
  const start = edgePoint(a, center(b));
  const end = edgePoint(b, center(a));
  return {
    type: "arrow",
    id: c.id,
    x: start.x,
    y: start.y,
    width: end.x - start.x,
    height: end.y - start.y,
    points: [
      [0, 0],
      [end.x - start.x, end.y - start.y],
    ],
    strokeStyle: c.dashed ? "dashed" : "solid",
    customData: { by: "agent" },
    ...(c.label ? { label: { text: c.label, fontSize: 16 } } : {}),
    ...extra,
  };
}

function patchElement(el: El, patch: Patch): El {
  const updates: Record<string, any> = {};
  for (const k of ["x", "y", "width", "height"] as const) if (patch[k] !== undefined) updates[k] = patch[k];
  if (patch.color) Object.assign(updates, el.type === "text" ? { strokeColor: COLORS[patch.color].strokeColor } : COLORS[patch.color]);
  if (patch.dashed !== undefined) updates.strokeStyle = patch.dashed ? "dashed" : "solid";
  if (patch.kind) updates.customData = { ...el.customData, kind: patch.kind };
  if (patch.text !== undefined && el.type === "text") Object.assign(updates, { text: patch.text, originalText: patch.text });
  if (patch.text !== undefined && el.type === "frame") updates.name = patch.text;
  return newElementWith(el as any, updates) as El;
}

export function applyOps(api: ExcalidrawImperativeAPI, ops: Op[]) {
  const scene = new Map<string, El>(api.getSceneElementsIncludingDeleted().map((e) => [e.id, e as El]));
  const add = (els: readonly ExcalidrawElement[]) => els.forEach((e) => scene.set(e.id, e as El));

  const creates = ops.filter((o): o is Extract<Op, { op: "create" }> => o.op === "create").map((o) => shapeSkeleton(o.shape));
  if (creates.length) add(convertToExcalidrawElements(creates, { regenerateIds: false }));

  for (const op of ops) {
    if (op.op === "connect") {
      const a = scene.get(op.connect.from)!;
      const b = scene.get(op.connect.to)!;
      const [arrow, ...label] = convertToExcalidrawElements([arrowSkeleton(op.connect, a, b)], { regenerateIds: false });
      const bound = newElementWith(arrow as any, {
        startBinding: { elementId: a.id, focus: 0, gap: 4 },
        endBinding: { elementId: b.id, focus: 0, gap: 4 },
      } as any);
      add([bound, ...label]);
      for (const t of [a, b])
        scene.set(t.id, newElementWith(t as any, { boundElements: [...(t.boundElements ?? []), { id: arrow.id, type: "arrow" }] }) as El);
    } else if (op.op === "update") {
      const el = scene.get(op.id)!;
      scene.set(el.id, patchElement(el, op.patch));
      const labelId = el.boundElements?.find((b: any) => b.type === "text")?.id;
      if (op.patch.text !== undefined && labelId && scene.get(labelId))
        scene.set(labelId, newElementWith(scene.get(labelId) as any, { text: op.patch.text, originalText: op.patch.text } as any) as El);
    } else if (op.op === "delete") {
      const el = scene.get(op.id)!;
      const doomed = [el.id, ...(el.boundElements ?? []).filter((b: any) => b.type === "text").map((b: any) => b.id)];
      for (const d of doomed) if (scene.get(d)) scene.set(d, newElementWith(scene.get(d) as any, { isDeleted: true }) as El);
    } else if (op.op === "group") {
      const gid = freshId("group");
      const members = new Set(op.ids);
      for (const e of scene.values()) if (e.containerId && members.has(e.containerId)) members.add(e.id);
      for (const m of members) {
        const e = scene.get(m);
        if (e) scene.set(m, newElementWith(e as any, { groupIds: [...e.groupIds, gid] }) as El);
      }
    }
  }

  const elements = restoreElements([...scene.values()] as any, null, { refreshDimensions: true, repairBindings: true });
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

const PREVIEW = { opacity: 40, locked: true };

export function showPreview(api: ExcalidrawImperativeAPI, p: Proposal) {
  const scene = api.getSceneElementsIncludingDeleted();
  const byId = new Map(scene.map((e) => [e.id, e as El]));
  const pid = p.id;
  let n = 0;
  const pidOf = () => `preview-${pid}-${n++}`;
  const mark = { customData: { preview: pid } };
  const skeletons: any[] = [];
  const boxes = new Map<string, Box>();
  for (const e of byId.values()) boxes.set(e.id, e);

  for (const op of p.ops) {
    if (op.op === "create") {
      const ghostId = pidOf();
      const s = shapeSkeleton({ ...op.shape, id: ghostId }, { ...PREVIEW, ...mark });
      skeletons.push(s);
      boxes.set(op.shape.id, { x: op.shape.x, y: op.shape.y, width: s.width ?? 200, height: s.height ?? 40 });
    }
  }
  for (const op of p.ops) {
    if (op.op === "connect") {
      const a = boxes.get(op.connect.from);
      const b = boxes.get(op.connect.to);
      if (a && b) skeletons.push(arrowSkeleton({ ...op.connect, id: pidOf() }, a, b, { ...PREVIEW, ...mark }));
    } else if (op.op === "update") {
      const el = byId.get(op.id);
      if (!el) continue;
      const next = { x: op.patch.x ?? el.x, y: op.patch.y ?? el.y, width: op.patch.width ?? el.width, height: op.patch.height ?? el.height };
      skeletons.push({ type: "rectangle", id: pidOf(), ...next, strokeColor: "#1971c2", strokeStyle: "dashed", backgroundColor: "transparent", ...PREVIEW, ...mark });
      if (op.patch.text !== undefined)
        skeletons.push({ type: "text", id: pidOf(), x: next.x, y: next.y + next.height + 6, text: `→ ${op.patch.text}`, fontSize: 14, strokeColor: "#1971c2", ...PREVIEW, ...mark });
    } else if (op.op === "delete") {
      const el = byId.get(op.id);
      if (el) skeletons.push({ type: "rectangle", id: pidOf(), x: el.x - 6, y: el.y - 6, width: el.width + 12, height: el.height + 12, strokeColor: "#e03131", strokeWidth: 2, strokeStyle: "dashed", backgroundColor: "transparent", ...PREVIEW, opacity: 80, ...mark });
    } else if (op.op === "group") {
      const els = op.ids.map((i) => boxes.get(i)).filter((b): b is Box => !!b);
      if (!els.length) continue;
      const x = Math.min(...els.map((b) => b.x)) - 12;
      const y = Math.min(...els.map((b) => b.y)) - 12;
      const r = Math.max(...els.map((b) => b.x + b.width)) + 12;
      const bt = Math.max(...els.map((b) => b.y + b.height)) + 12;
      skeletons.push({ type: "rectangle", id: pidOf(), x, y, width: r - x, height: bt - y, strokeColor: "#9c36b5", strokeStyle: "dotted", backgroundColor: "transparent", ...PREVIEW, ...mark });
    }
  }
  const ghosts = convertToExcalidrawElements(skeletons, { regenerateIds: false }).map((g) =>
    g.customData?.preview ? g : newElementWith(g as any, { ...PREVIEW, customData: { preview: pid } } as any),
  );
  api.updateScene({ elements: [...scene, ...ghosts], captureUpdate: CaptureUpdateAction.NEVER });
}

export function clearPreview(api: ExcalidrawImperativeAPI, pid?: string) {
  const scene = api.getSceneElementsIncludingDeleted();
  const keep = scene.filter((e) => !(e.customData?.preview && (!pid || e.customData.preview === pid)));
  if (keep.length !== scene.length) api.updateScene({ elements: keep, captureUpdate: CaptureUpdateAction.NEVER });
}

export async function snapshot(api: ExcalidrawImperativeAPI, elements: readonly ExcalidrawElement[]): Promise<string> {
  const blob = await exportToBlob({
    elements: elements.filter((e) => !e.customData?.preview),
    appState: { ...api.getAppState(), exportBackground: true, viewBackgroundColor: "#ffffff", exportWithDarkMode: false },
    files: api.getFiles(),
    mimeType: "image/png",
    maxWidthOrHeight: 1600,
    exportPadding: 24,
  });
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
