import type { Node } from "@xyflow/react";
import { computeHierarchicalLayout } from "../graphLayout";
import type { ViewEdge } from "./graphView";
import { hullPath, type Rect } from "./hull";
import type { Role } from "./role";
import type { RelationshipType } from "./types";

// Where everything sits. Not a flowchart: role decides geography, and the edges only
// decide the order within a slot. The compass below is the same in every region of
// every model, which is the whole point -- the vocabulary of roles is closed, so what
// a reader learns once holds everywhere.
//
//   band 0   surface      automation           who starts things
//   band 1   edge-in  compute  policy  edge-out
//   band 2   data         concept              what persists, and the nouns
//   rim      outside                           west if upstream, east if downstream

export const CARD_WIDTH = 220;
export const CARD_HEIGHT = 120;
const PAD = 18;
// Room for a region's disc, title and purpose line.
const HEADER = 72;
const MIN_BOX = 260;
const GUTTER = 48;
const CELL_GAP = 64;
// Wide enough that two neighbouring hulls, each inflated by INFLATE, cannot touch.
export const REGION_GAP = 120;
export const INFLATE = 26;

// Sequence, as opposed to reference. Only these rank one region after another.
const FLOW = new Set<RelationshipType>([
  "routes_to",
  "produces",
  "sends",
  "triggers",
  "calls",
  "consumes",
  "schedules",
]);

const BANDS: Array<Role[]> = [
  ["surface", "automation"],
  ["edge", "compute", "policy"],
  ["data", "concept"],
];

type Size = { w: number; h: number };
type Box = { id: string; w: number; h: number };
type Pos = { x: number; y: number };
type Link = { source: string; target: string; types: RelationshipType[] };

const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export type WorldLayout = { nodes: Node[]; hulls: Record<string, string> };

export function layoutWorld(
  nodes: Node[],
  edges: ViewEdge[],
  role: (id: string) => Role | "mixed",
): WorldLayout {
  const byParent = new Map<string, Node[]>();
  const parentOf = new Map<string, string>();
  for (const node of nodes) {
    const key = node.parentId ?? "";
    const list = byParent.get(key) ?? [];
    list.push(node);
    byParent.set(key, list);
    if (node.parentId) parentOf.set(node.id, node.parentId);
  }

  const size = new Map<string, Size>();
  const placed = new Map<string, Node[]>();
  const hulls: Record<string, string> = {};

  const own = (node: Node): Size => ({
    w: node.measured?.width ?? (typeof node.width === "number" ? node.width : CARD_WIDTH),
    h: node.measured?.height ?? (typeof node.height === "number" ? node.height : CARD_HEIGHT),
  });

  const level = (parentId: string) => {
    const group = byParent.get(parentId) ?? [];
    if (!group.length) return;
    for (const node of group) level(node.id);

    const sized = group.map((node) => {
      const inner = placed.get(node.id);
      if (!inner?.length) {
        size.set(node.id, own(node));
        return node;
      }
      let right = 0;
      let bottom = 0;
      for (const child of inner) {
        const childSize = size.get(child.id)!;
        right = Math.max(right, child.position.x + childSize.w);
        bottom = Math.max(bottom, child.position.y + childSize.h);
      }
      const box = { w: Math.max(MIN_BOX, right + PAD), h: bottom + PAD };
      size.set(node.id, box);
      // React Flow sizes a group node from style, and dagre reads width/height, so
      // an expanded box has to carry the same number in both.
      return { ...node, width: box.w, height: box.h, style: { ...node.style, width: box.w, height: box.h } };
    });

    const ids = new Set(group.map((n) => n.id));
    // An edge into an expanded region lands on something inside it, so both ends are
    // lifted to whichever member of this group holds them before anything is counted.
    const lift = (id: string): string | null => {
      let at: string | undefined = id;
      while (at) {
        if (ids.has(at)) return at;
        at = parentOf.get(at);
      }
      return null;
    };
    const links: Link[] = [];
    const crossing = new Map<string, { in: number; out: number; source: boolean }>();
    for (const edge of edges) {
      const source = lift(edge.source);
      const target = lift(edge.target);
      if (source && target && source !== target) {
        links.push({ source, target, types: edge.types });
        continue;
      }
      // One end inside this group and one end beyond it: that is the region boundary.
      const inside = source ?? target;
      if (!inside) continue;
      const tally = crossing.get(inside) ?? { in: 0, out: 0, source: false };
      if (source === inside) {
        tally.out++;
        tally.source = true;
      } else tally.in++;
      crossing.set(inside, tally);
    }

    const boxes = new Map<string, Box>(
      sized.map((n) => {
        const s = size.get(n.id)!;
        return [n.id, { id: n.id, w: s.w, h: s.h }];
      }),
    );

    const regions = sized.filter((n) => n.type === "boltContainer").map((n) => boxes.get(n.id)!);
    const members = sized.filter((n) => n.type !== "boltContainer").map((n) => boxes.get(n.id)!);

    const at = new Map<string, Pos>();
    let top = 0;
    if (regions.length) {
      const shelved = shelf(regions, links);
      for (const [id, pos] of shelved) at.set(id, pos);
      top = extent(regions, shelved).h + CELL_GAP;
    }
    if (members.length) {
      for (const [id, pos] of rosette(members, links, crossing, role)) {
        at.set(id, { x: pos.x, y: pos.y + top });
      }
    }

    const laid = sized.map((node) => ({ ...node, position: at.get(node.id) ?? { x: 0, y: 0 } }));

    if (parentId === "") {
      placed.set(parentId, laid);
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    for (const node of laid) {
      minX = Math.min(minX, node.position.x);
      minY = Math.min(minY, node.position.y);
    }
    const shifted = laid.map((node) => ({
      ...node,
      position: { x: node.position.x - minX + PAD, y: node.position.y - minY + HEADER },
    }));
    placed.set(parentId, shifted);

    // The territory is what the region owns. A vendor sits inside the box but outside
    // the ground, which is exactly how it should read.
    const territory: Rect[] = shifted
      .filter((n) => role(n.id) !== "outside")
      .map((n) => ({ ...n.position, ...size.get(n.id)! }));
    hulls[parentId] = hullPath(territory, INFLATE);
  };

  level("");

  // Parents must come before their children in the array React Flow is handed.
  const out: Node[] = [];
  const emit = (parentId: string) => {
    for (const node of placed.get(parentId) ?? []) {
      out.push(node);
      emit(node.id);
    }
  };
  emit("");
  return { nodes: out, hulls };
}

function extent(boxes: Box[], at: Map<string, Pos>): Size {
  let w = 0;
  let h = 0;
  for (const box of boxes) {
    const pos = at.get(box.id);
    if (!pos) continue;
    w = Math.max(w, pos.x + box.w);
    h = Math.max(h, pos.y + box.h);
  }
  return { w, h };
}

// ---- Regions: rank, order, then pack into shelves ----

function shelf(regions: Box[], links: Link[]): Map<string, Pos> {
  const ids = new Set(regions.map((r) => r.id));
  const flow = links.filter((l) => ids.has(l.source) && ids.has(l.target) && l.types.some((t) => FLOW.has(t)));

  const rank = longestPathRank([...ids].sort(), flow);
  const byRank = new Map<number, string[]>();
  for (const id of [...ids].sort()) {
    const r = rank.get(id) ?? 0;
    const list = byRank.get(r) ?? [];
    list.push(id);
    byRank.set(r, list);
  }
  orderRanks(byRank, flow);

  const order: string[] = [];
  for (const r of [...byRank.keys()].sort((a, b) => a - b)) order.push(...byRank.get(r)!);

  // Wrap into a roughly square continent rather than a column: a seven-rank chain is
  // otherwise a seven-storey tower, which is the flowchart this replaces.
  const size = new Map(regions.map((r) => [r.id, r]));
  const area = regions.reduce((sum, r) => sum + r.w * r.h, 0);
  const widest = regions.reduce((max, r) => Math.max(max, r.w), 0);
  const cap = Math.max(widest, Math.sqrt(area) * 1.6);

  const at = new Map<string, Pos>();
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const id of order) {
    const box = size.get(id)!;
    if (x > 0 && x + box.w > cap) {
      y += rowHeight + REGION_GAP;
      x = 0;
      rowHeight = 0;
    }
    at.set(id, { x, y });
    x += box.w + REGION_GAP;
    rowHeight = Math.max(rowHeight, box.h);
  }
  return at;
}

// Longest path over a DAG. Back edges are cut by a DFS in id order so a cycle in the
// model degrades to an arbitrary but stable rank rather than hanging.
function longestPathRank(ids: string[], links: Link[]): Map<string, number> {
  const out = new Map<string, string[]>();
  for (const link of links) {
    const list = out.get(link.source) ?? [];
    list.push(link.target);
    out.set(link.source, list);
  }
  for (const list of out.values()) list.sort();

  const rank = new Map<string, number>();
  const state = new Map<string, "open" | "done">();

  const visit = (id: string): number => {
    const seen = state.get(id);
    if (seen === "done") return rank.get(id)!;
    // Back edge: this node is its own ancestor. Rank it here and let the cycle close.
    if (seen === "open") return rank.get(id) ?? 0;
    state.set(id, "open");
    rank.set(id, 0);
    let depth = 0;
    for (const next of out.get(id) ?? []) depth = Math.max(depth, visit(next) + 1);
    state.set(id, "done");
    // Depth measured from the far end; flipped below so sources rank first.
    rank.set(id, depth);
    return depth;
  };
  for (const id of ids) visit(id);

  const deepest = Math.max(0, ...rank.values());
  const flipped = new Map<string, number>();
  for (const id of ids) flipped.set(id, deepest - (rank.get(id) ?? 0));
  return flipped;
}

// Two sweeps, never to convergence: this decides order within a rank, not position,
// so there is nothing to converge on.
function orderRanks(byRank: Map<number, string[]>, links: Link[]) {
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  const rankOf = new Map<string, number>();
  for (const r of ranks) for (const id of byRank.get(r)!) rankOf.set(id, r);

  const neighbours = (id: string, direction: -1 | 1): string[] =>
    links
      .filter((l) =>
        direction === -1
          ? l.target === id && rankOf.get(l.source) !== undefined
          : l.source === id && rankOf.get(l.target) !== undefined,
      )
      .map((l) => (direction === -1 ? l.source : l.target));

  for (const direction of [-1, 1] as const) {
    const walk = direction === -1 ? ranks : [...ranks].reverse();
    for (const r of walk) {
      const row = byRank.get(r)!;
      const index = new Map<string, number>();
      const other = byRank.get(r + direction) ?? [];
      other.forEach((id, i) => index.set(id, i));
      const bary = new Map<string, number>();
      row.forEach((id, i) => {
        const linked = neighbours(id, direction)
          .map((n) => index.get(n))
          .filter((n): n is number => n !== undefined);
        bary.set(id, linked.length ? linked.reduce((a, b) => a + b, 0) / linked.length : i);
      });
      row.sort((a, b) => bary.get(a)! - bary.get(b)! || (a < b ? -1 : a > b ? 1 : 0));
    }
  }
}

// ---- Members: the rosette ----

function rosette(
  members: Box[],
  links: Link[],
  crossing: Map<string, { in: number; out: number; source: boolean }>,
  role: (id: string) => Role | "mixed",
): Map<string, Pos> {
  const upstream = new Set(links.map((l) => l.source));
  const cells = new Map<string, Box[]>();
  const put = (key: string, box: Box) => {
    const list = cells.get(key) ?? [];
    list.push(box);
    cells.set(key, list);
  };

  for (const box of [...members].sort(byId)) {
    const r = role(box.id);
    if (r === "edge") {
      const tally = crossing.get(box.id);
      // Whichever way it faces: an inbox to the west, a way out to the east.
      put((tally?.out ?? 0) > (tally?.in ?? 0) ? "edgeOut" : "edgeIn", box);
    } else if (r === "outside") {
      // Upstream or downstream. A vendor that sends into the region is where the work
      // comes from and belongs on the west rim, whether it reaches a member of this
      // region directly or something deeper inside it.
      put(upstream.has(box.id) || crossing.get(box.id)?.source ? "rimWest" : "rimEast", box);
    } else {
      put(r === "mixed" ? "concept" : r, box);
    }
  }

  for (const [key, list] of cells) cells.set(key, orderCell(key, list, links, role));

  const laidCells = new Map<string, { at: Map<string, Pos>; w: number; h: number }>();
  for (const [key, list] of cells) {
    const at = key === "compute" && sequential(list, links) ? dagreCell(list, links) : gridCell(list);
    const bounds = extent(list, at);
    laidCells.set(key, { at, w: bounds.w, h: bounds.h });
  }

  const at = new Map<string, Pos>();
  const rows = BANDS.map((band) =>
    band.flatMap((r) => (r === "edge" ? ["edgeIn", "compute", "policy", "edgeOut"] : [r])),
  );
  // band 1 is expanded in place above, so drop the duplicated compute/policy entries.
  rows[1] = ["edgeIn", "compute", "policy", "edgeOut"];

  const rowWidths = rows.map((row) =>
    row.reduce((sum, key) => {
      const cell = laidCells.get(key);
      return cell ? sum + cell.w + CELL_GAP : sum;
    }, -CELL_GAP),
  );
  const widest = Math.max(0, ...rowWidths);

  let y = 0;
  rows.forEach((row, i) => {
    const present = row.filter((key) => laidCells.has(key));
    if (!present.length) return;
    let x = (widest - rowWidths[i]) / 2;
    let tallest = 0;
    for (const key of present) {
      const cell = laidCells.get(key)!;
      for (const [id, pos] of cell.at) at.set(id, { x: x + pos.x, y: y + pos.y });
      x += cell.w + CELL_GAP;
      tallest = Math.max(tallest, cell.h);
    }
    y += tallest + CELL_GAP;
  });

  // The rim sits outside the territory, on the side the traffic comes from.
  for (const [key, side] of [["rimWest", -1] as const, ["rimEast", 1] as const]) {
    const cell = laidCells.get(key);
    if (!cell) continue;
    const x = side < 0 ? -(cell.w + CELL_GAP * 2) : widest + CELL_GAP * 2;
    const offset = Math.max(0, (y - CELL_GAP - cell.h) / 2);
    for (const [id, pos] of cell.at) at.set(id, { x: x + pos.x, y: offset + pos.y });
  }

  let minX = Infinity;
  let minY = Infinity;
  for (const pos of at.values()) {
    minX = Math.min(minX, pos.x);
    minY = Math.min(minY, pos.y);
  }
  if (!Number.isFinite(minX)) return at;
  for (const [id, pos] of at) at.set(id, { x: pos.x - minX, y: pos.y - minY });
  return at;
}

function orderCell(
  key: string,
  list: Box[],
  links: Link[],
  role: (id: string) => Role | "mixed",
): Box[] {
  const ids = new Set(list.map((b) => b.id));

  if (key === "compute") {
    // A callee reads immediately after whatever calls it.
    const calls = links.filter((l) => ids.has(l.source) && ids.has(l.target) && l.types.includes("calls"));
    const called = new Set(calls.map((l) => l.target));
    const roots = [...ids].filter((id) => !called.has(id)).sort();
    const seen = new Set<string>();
    const order: string[] = [];
    const walk = (id: string) => {
      if (seen.has(id)) return;
      seen.add(id);
      order.push(id);
      for (const next of calls.filter((l) => l.source === id).map((l) => l.target).sort()) walk(next);
    };
    for (const id of roots.length ? roots : [...ids].sort()) walk(id);
    for (const id of [...ids].sort()) walk(id);
    return order.map((id) => list.find((b) => b.id === id)!);
  }

  if (key === "policy") {
    // A rule sits beside the behaviour it governs.
    const governs = new Map<string, string>();
    for (const link of links)
      if (link.types.includes("validates") && ids.has(link.target)) governs.set(link.target, link.source);
    return [...list].sort(
      (a, b) => (governs.get(a.id) ?? "~").localeCompare(governs.get(b.id) ?? "~") || byId(a, b),
    );
  }

  if (key === "data") {
    // A table follows whatever writes it, so storage lines up under its writer.
    const writer = new Map<string, string>();
    for (const link of links)
      if (ids.has(link.target) && link.types.some((t) => t === "writes" || t === "reads" || t === "stores"))
        if (!writer.has(link.target)) writer.set(link.target, link.source);
    return [...list].sort(
      (a, b) => (writer.get(a.id) ?? "~").localeCompare(writer.get(b.id) ?? "~") || byId(a, b),
    );
  }

  void role;
  return [...list].sort(byId);
}

// A grid, because a cell is a neighbourhood and not a sequence.
function gridCell(list: Box[]): Map<string, Pos> {
  const at = new Map<string, Pos>();
  const cols = Math.min(4, Math.max(1, Math.round(Math.sqrt(list.length))));
  let y = 0;
  for (let i = 0; i < list.length; i += cols) {
    const row = list.slice(i, i + cols);
    let x = 0;
    let tallest = 0;
    for (const box of row) {
      at.set(box.id, { x, y });
      x += box.w + GUTTER;
      tallest = Math.max(tallest, box.h);
    }
    y += tallest + GUTTER;
  }
  return at;
}

// The one place dagre survives: a compute cell that is genuinely a pipeline. A
// fan-out is not a pipeline, and neither is a pair.
export function sequential(list: Box[], links: Link[]): boolean {
  if (list.length < 3) return false;
  const ids = new Set(list.map((b) => b.id));
  const flow = links.filter((l) => ids.has(l.source) && ids.has(l.target) && l.types.some((t) => FLOW.has(t)));
  if (!flow.length) return false;

  const touched = new Set(flow.flatMap((l) => [l.source, l.target]));
  for (const id of ids) if (!touched.has(id)) return false;

  const out = new Map<string, string[]>();
  for (const link of flow) out.set(link.source, [...(out.get(link.source) ?? []), link.target]);

  const state = new Map<string, "open" | "done">();
  const depth = new Map<string, number>();
  let cyclic = false;
  const visit = (id: string): number => {
    if (state.get(id) === "done") return depth.get(id)!;
    if (state.get(id) === "open") {
      cyclic = true;
      return 0;
    }
    state.set(id, "open");
    let deepest = 0;
    for (const next of out.get(id) ?? []) deepest = Math.max(deepest, visit(next) + 1);
    state.set(id, "done");
    depth.set(id, deepest);
    return deepest;
  };
  for (const id of [...ids].sort()) visit(id);
  if (cyclic) return false;

  return Math.max(...depth.values()) >= 2;
}

function dagreCell(list: Box[], links: Link[]): Map<string, Pos> {
  const ids = new Set(list.map((b) => b.id));
  const nodes: Node[] = list.map((b) => ({
    id: b.id,
    position: { x: 0, y: 0 },
    data: {},
    measured: { width: b.w, height: b.h },
  }));
  const flow = links
    .filter((l) => ids.has(l.source) && ids.has(l.target) && l.types.some((t) => FLOW.has(t)))
    .map((l) => ({ id: `${l.source}-${l.target}`, source: l.source, target: l.target }));

  const laid = computeHierarchicalLayout(nodes, flow, {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    measure: true,
  });
  let minX = Infinity;
  let minY = Infinity;
  for (const node of laid) {
    minX = Math.min(minX, node.position.x);
    minY = Math.min(minY, node.position.y);
  }
  const at = new Map<string, Pos>();
  for (const node of laid) at.set(node.id, { x: node.position.x - minX, y: node.position.y - minY });
  return at;
}
