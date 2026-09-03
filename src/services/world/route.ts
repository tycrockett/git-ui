import { footprint } from "./capacity";
import { corners, distance, key, line, toPixel, type Hex, type Point } from "./hex";
import { territories } from "./place";
import type { Sites } from "./site";
import type { World } from "./types";
import type {
  LifecycleState,
  OntologyRecord,
  PortDirection,
  RelationshipType,
} from "../ontology/types";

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
  // The ports this run goes through, in the order it goes through them. A crossing that
  // its container declared a way out for leaves by that gate rather than over the line.
  gates: string[];
  // The tiles the run passes over, source tile first.
  hexes: Hex[];
  // Which of the parallel runs down a shared corridor this one is.
  lane: number;
  // True when the run leaves the territory it started in.
  crossesBorder: boolean;
};

const LANE_GAP = 0.11;

export function routeAll(
  record: OntologyRecord,
  world: World,
  sites: Sites,
  gates?: Map<string, Gate>,
): Route[] {
  const out: Route[] = [];
  const doors = gates ?? portGates(record, world);
  // Which port of which container speaks for a given component. The component itself
  // when the port names it, otherwise the anchor of its site: a container declaring its
  // way out in terms of a place is declaring it for everything standing there.
  const doorFor = (id: string, territory: string, direction: PortDirection): Gate | null => {
    const anchor = sites.of.get(id)?.anchorId;
    let best: Gate | null = null;
    for (const gate of doors.values()) {
      if (gate.direction !== direction) continue;
      if (gate.containerId !== territory && gate.territory !== territory) continue;
      if (gate.componentIds.includes(id)) return gate;
      if (anchor && gate.componentIds.includes(anchor) && (!best || gate.portId < best.portId))
        best = gate;
    }
    return best;
  };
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

    const fromHex = { q: a.q, r: a.r };
    const toHex = { q: b.q, r: b.r };
    const fromTerritory = world.owners[key(fromHex)];
    const toTerritory = world.owners[key(toHex)];

    // Only a crossing goes through a door. Inside one territory there is no line to
    // cross, and putting a gate on one would say there was.
    const through: Gate[] = [];
    if (fromTerritory && toTerritory && fromTerritory !== toTerritory) {
      const leaving = doorFor(rel.source, fromTerritory, "out");
      const arriving = doorFor(rel.target, toTerritory, "in");
      if (leaving) through.push(leaving);
      if (arriving) through.push(arriving);
    }

    // The run is laid through the gates it uses, so several crossings that share a door
    // share a corridor and bundle into lanes instead of fanning across the border.
    const waypoints = [fromHex, ...through.map((gate) => gate.hex), toHex];
    const hexes: Hex[] = [];
    for (let i = 1; i < waypoints.length; i++)
      for (const hex of line(waypoints[i - 1], waypoints[i]))
        if (!hexes.length || key(hexes[hexes.length - 1]) !== key(hex)) hexes.push(hex);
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
      gates: through.map((gate) => gate.portId),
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
  gates?: Map<string, Gate>,
): Point[] {
  const start = structurePoint(world, record, route.fromId, size);
  const end = structurePoint(world, record, route.toId, size);
  if (!start || !end) return [];
  if (route.hexes.length <= 1) return [start, end];

  const built = occupied ?? occupiedHexes(world);
  const doors = new Map<string, Point>();
  for (const portId of route.gates) {
    const gate = gates?.get(portId);
    if (gate) doors.set(key(gate.hex), gatePoint(gate, size));
  }

  const spine: Point[] = [];
  for (let i = 0; i < route.hexes.length; i++) {
    const hex = route.hexes[i];
    // A door is a point on the border. The run touches it, so the crossing is visibly
    // through the gate rather than merely near it -- including when the gate stands on
    // the very parcel the run starts or ends on, which is the common case for a
    // territory only one parcel wide.
    const door = doors.get(key(hex));
    if (door) {
      spine.push(door);
      continue;
    }
    if (i === 0 || i === route.hexes.length - 1) continue;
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

// A container's declared way in or out, put on the ground: a stretch of its border that
// stands for the port. Crossings run through these rather than each finding its own way
// over the line, so a boundary is one visible thing instead of a bundle of wires.
export type Gate = {
  portId: string;
  containerId: string;
  // The land the gate actually stands on, which is the container itself when it holds
  // land and one of its children when the container is a grouping.
  territory: string;
  name: string;
  direction: PortDirection;
  hex: Hex;
  side: number;
  state: LifecycleState;
  componentIds: string[];
};

// Where each port stands. Work arrives from the north and leaves to the south, so a way
// in is set on the northern border and a way out on the southern one -- and a territory
// with more ports than border on the right side wraps round rather than stacking two on
// one stretch. Depends only on the land and the ports, so a gate does not move unless
// one of those does.
export function portGates(record: OntologyRecord, world: World, size = 1): Map<string, Gate> {
  const edges = new Map<string, BorderEdge[]>();
  for (const edge of borderEdges(world)) {
    const list = edges.get(edge.territory);
    if (list) list.push(edge);
    else edges.set(edge.territory, [edge]);
  }

  // A container's own border when it holds land, and its children's outer border when
  // its land is really theirs. A grouping still has a boundary; it is just drawn round
  // what stands inside it.
  const terr = territories(record);
  const family = (containerId: string): BorderEdge[] => {
    const own = edges.get(containerId) ?? [];
    if (own.length) return own;
    const out: BorderEdge[] = [];
    for (const [id, place] of terr) {
      let at: string | null = place.parentId;
      const seen = new Set<string>();
      while (at && !seen.has(at)) {
        if (at === containerId) {
          out.push(...(edges.get(id) ?? []));
          break;
        }
        seen.add(at);
        at = terr.get(at)?.parentId ?? null;
      }
    }
    return out;
  };

  const out = new Map<string, Gate>();
  for (const container of Object.values(record.containers)) {
    const border = family(container.id);
    if (!border.length || !container.ports.length) continue;

    let cx = 0;
    let cy = 0;
    for (const edge of border) {
      const at = toPixel(edge.hex, size);
      cx += at.x;
      cy += at.y;
    }
    cx /= border.length;
    cy /= border.length;

    const facing = border
      .map((edge) => {
        const pts = corners(edge.hex, size);
        const a = pts[edge.side];
        const b = pts[(edge.side + 1) % 6];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        return { edge, dy: mid.y - cy, angle: Math.atan2(mid.y - cy, mid.x - cx) };
      })
      .sort((a, b) => a.angle - b.angle || (key(a.edge.hex) < key(b.edge.hex) ? -1 : 1));

    const north = facing.filter((f) => f.dy < 0);
    const south = facing.filter((f) => f.dy >= 0);
    const queue = { in: [...north, ...south], out: [...south, ...north] };
    const taken = new Set<string>();

    for (const port of [...container.ports].sort((a, b) =>
      a.direction === b.direction ? (a.id < b.id ? -1 : 1) : a.direction === "in" ? -1 : 1,
    )) {
      const spot =
        queue[port.direction].find((f) => !taken.has(`${key(f.edge.hex)}:${f.edge.side}`)) ??
        queue[port.direction][0];
      if (!spot) continue;
      taken.add(`${key(spot.edge.hex)}:${spot.edge.side}`);
      out.set(port.id, {
        portId: port.id,
        containerId: container.id,
        territory: world.owners[key(spot.edge.hex)] ?? container.id,
        name: port.name,
        direction: port.direction,
        hex: spot.edge.hex,
        side: spot.edge.side,
        state: port.state,
        componentIds: port.componentIds,
      });
    }
  }

  return out;
}

// Exactly where a gate stands: the middle of the stretch of border it holds.
export function gatePoint(gate: Gate, size: number): Point {
  const pts = corners(gate.hex, size);
  const a = pts[gate.side];
  const b = pts[(gate.side + 1) % 6];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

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
