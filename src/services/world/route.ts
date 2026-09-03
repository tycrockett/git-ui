import { footprint } from "./capacity";
import { distance, key, line, toPixel, type Hex, type Point } from "./hex";
import type { Sites } from "./site";
import type { World } from "./types";
import type { LifecycleState, OntologyRecord, RelationshipType } from "../ontology/types";

// Relationships are infrastructure. The edge stays exactly what the ontology says --
// updateOrCreatePull calls createQuote, not Canopy talks to Quoting -- and it is laid
// across the tiles between the two structures rather than arced over them.

export type RouteKind =
  | "execution"
  | "data"
  | "signal"
  | "logistics"
  | "automation"
  | "boundary"
  | "interaction";

export const ROUTE_KIND: Record<RelationshipType, RouteKind> = {
  calls: "execution",
  implements: "execution",
  transforms: "execution",
  routes_to: "execution",

  reads: "data",
  writes: "data",
  stores: "data",
  represents: "data",

  produces: "signal",
  consumes: "signal",
  sends: "signal",
  receives: "signal",

  triggers: "automation",
  schedules: "automation",

  validates: "logistics",
  depends_on: "logistics",

  integrates_with: "boundary",

  contains: "interaction",
};

// How far a run reaches, which is not the same as what it carries. A relationship inside
// one site is the site itself saying so and needs no road; between sites it is ordinary
// infrastructure; across a border it is the road worth following.
export type RouteScale = "local" | "site" | "regional";

export type Route = {
  id: string;
  relationshipId: string;
  source: string;
  target: string;
  type: RelationshipType;
  state: LifecycleState;
  kind: RouteKind;
  scale: RouteScale;
  // Which structures the run actually touches. The edge above stays exactly what the
  // ontology says; these are what it is drawn between, and for anything wider than one
  // site that is the anchor, because it is the place that is talking.
  fromId: string;
  toId: string;
  // The tiles the run passes over, source tile first.
  hexes: Hex[];
  // Which of the parallel runs down a shared corridor this one is.
  lane: number;
  // True when the run leaves the territory it started in.
  crossesBorder: boolean;
};

const LANE_GAP = 0.11;

export function routeAll(record: OntologyRecord, world: World, sites: Sites): Route[] {
  const out: Route[] = [];
  // Stable order, so the lane a run is given today is the lane it has tomorrow.
  const ordered = Object.values(record.relationships).sort((a, b) => (a.id < b.id ? -1 : 1));
  const lanes = new Map<string, number>();

  for (const rel of ordered) {
    if (rel.type === "contains") continue;
    const from = world.placements[rel.source];
    const to = world.placements[rel.target];
    if (!from || !to) continue;

    const here = sites.of.get(rel.source)?.siteId;
    const there = sites.of.get(rel.target)?.siteId;
    // Anchor to satellite, inside one place. The site already says they belong together,
    // so a road would only draw what the ground has drawn -- and it is these, by far the
    // most numerous, that used to make the map look like wiring.
    const scale: RouteScale =
      here && there && here === there
        ? "local"
        : world.owners[key({ q: from.q, r: from.r })] === world.owners[key({ q: to.q, r: to.r })]
          ? "site"
          : "regional";

    const fromId = routeEnd(sites, rel.source, scale);
    const toId = routeEnd(sites, rel.target, scale);
    const a = world.placements[fromId] ?? from;
    const b = world.placements[toId] ?? to;

    const hexes = line({ q: a.q, r: a.r }, { q: b.q, r: b.r });
    // Runs over the same tiles share a corridor and are spread across lanes in it.
    const corridor = hexes.map(key).join(">");
    const lane = lanes.get(corridor) ?? 0;
    lanes.set(corridor, lane + 1);

    let crossesBorder = false;
    for (const hex of hexes)
      if (world.owners[key(hex)] !== world.owners[key(hexes[0])]) {
        crossesBorder = true;
        break;
      }

    out.push({
      id: `${rel.source}|${rel.type}|${rel.target}`,
      relationshipId: rel.id,
      source: rel.source,
      target: rel.target,
      type: rel.type,
      state: rel.state,
      kind: ROUTE_KIND[rel.type] ?? "execution",
      scale,
      fromId,
      toId,
      hexes,
      lane,
      crossesBorder,
    });
  }

  return out;
}

// Which structure a run of this scale should actually touch. A local connector joins the
// two objects themselves; anything wider leaves from the anchor, because the site is what
// is talking.
function routeEnd(sites: Sites, id: string, scale: RouteScale): string {
  if (scale === "local") return id;
  return sites.of.get(id)?.anchorId ?? id;
}

// Where a structure actually stands, in world pixels.
export function structurePoint(
  world: World,
  record: OntologyRecord,
  id: string,
  size: number,
): Point | null {
  const at = world.placements[id];
  if (!at) return null;
  const component = record.components[id];
  if (!component) return null;
  const centre = toPixel({ q: at.q, r: at.r }, size);
  const { at: offset } = footprint(at.slot, size);
  return { x: centre.x + offset.x, y: centre.y + offset.y };
}

const perpendicular = (a: Point, b: Point): Point => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: -dy / len, y: dx / len };
};

// The run itself: from one structure, over the centre of every tile between, to the
// other. Parallel runs in the same corridor step sideways so a busy corridor reads as
// several lanes rather than one thick smear.
// Which parcels have something standing on them. A road crosses open land down the
// middle and skirts the edge of land that is built on.
export function occupiedHexes(world: World): Set<string> {
  const out = new Set<string>();
  for (const at of Object.values(world.placements)) out.add(key({ q: at.q, r: at.r }));
  return out;
}

const between = (a: Hex, b: Hex, size: number): Point => {
  const pa = toPixel(a, size);
  const pb = toPixel(b, size);
  return { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
};

export function routePoints(
  route: Route,
  world: World,
  record: OntologyRecord,
  size: number,
  occupied?: Set<string>,
): Point[] {
  const start = structurePoint(world, record, route.fromId, size);
  const end = structurePoint(world, record, route.toId, size);
  if (!start || !end) return [];
  if (route.hexes.length <= 1) return [start, end];

  const built = occupied ?? occupiedHexes(world);
  const spine: Point[] = [];
  for (let i = 1; i < route.hexes.length - 1; i++) {
    const hex = route.hexes[i];
    // Built-up land is entered and left at the shared edges, so the road runs round the
    // structures and their labels instead of straight over them.
    if (built.has(key(hex))) {
      spine.push(between(route.hexes[i - 1], hex, size), between(hex, route.hexes[i + 1], size));
      continue;
    }
    spine.push(toPixel(hex, size));
  }
  const raw = [start, ...spine, end];
  if (!route.lane) return raw;

  // Lane 0 runs down the middle; the rest alternate to either side of it.
  const step = (route.lane % 2 ? 1 : -1) * Math.ceil(route.lane / 2) * size * LANE_GAP;
  return raw.map((point, i) => {
    if (i === 0 || i === raw.length - 1) return point;
    const n = perpendicular(raw[i - 1], raw[i + 1]);
    return { x: point.x + n.x * step, y: point.y + n.y * step };
  });
}

// One rounded polyline. Corners are eased just enough to read as a road rather than a
// chart line, without ever leaving the tiles the run belongs to.
export function routeShape(points: Point[], radius: number): string {
  if (points.length < 2) return "";
  if (points.length === 2) return `M${points[0].x} ${points[0].y}L${points[1].x} ${points[1].y}`;
  let d = `M${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const at = points[i];
    const next = points[i + 1];
    const inLen = Math.hypot(at.x - prev.x, at.y - prev.y) || 1;
    const outLen = Math.hypot(next.x - at.x, next.y - at.y) || 1;
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const a = { x: at.x - ((at.x - prev.x) / inLen) * r, y: at.y - ((at.y - prev.y) / inLen) * r };
    const b = { x: at.x + ((next.x - at.x) / outLen) * r, y: at.y + ((next.y - at.y) / outLen) * r };
    d += `L${a.x} ${a.y}Q${at.x} ${at.y} ${b.x} ${b.y}`;
  }
  const last = points[points.length - 1];
  return `${d}L${last.x} ${last.y}`;
}

// Which sides of a parcel face different land. The border is exactly this: no shape is
// drawn around anything.
export type BorderEdge = { hex: Hex; side: number; territory: string; outer: boolean };

// Which sides of a parcel face different land. The border is exactly this: no shape is
// drawn around anything. A side two territories share is emitted once, from the lower
// key, so two strokes never sit on top of each other.
export function borderEdges(world: World): BorderEdge[] {
  const out: BorderEdge[] = [];
  for (const [hexKey, territory] of Object.entries(world.owners)) {
    const [q, r] = hexKey.split(",").map(Number);
    const hex = { q, r };
    const sides = [
      { q: q + 1, r },
      { q: q + 1, r: r - 1 },
      { q, r: r - 1 },
      { q: q - 1, r },
      { q: q - 1, r: r + 1 },
      { q, r: r + 1 },
    ];
    for (let side = 0; side < 6; side++) {
      const beyond = key(sides[side]);
      const neighbour = world.owners[beyond];
      if (neighbour === territory) continue;
      if (neighbour && beyond < hexKey) continue;
      out.push({ hex, side, territory, outer: !neighbour });
    }
  }
  return out;
}

export const routeLength = (route: Route): number =>
  distance(route.hexes[0], route.hexes[route.hexes.length - 1]);
