import { footprint } from "./capacity";
import { corners, distance, key, line, neighbors, parseKey, toPixel, type Hex, type Point } from "./hex";
import { territories } from "./place";
import type { Sites } from "./site";
import type { World } from "./types";
import type { Territory } from "./types";
import type {
  LifecycleState,
  OntologyRecord,
  Port,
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

// What a run pays to cross a parcel. Legibility, not distance: a road that goes the long
// way round reads; one that cuts through the middle of a settlement does not. So an
// occupied parcel costs several empty ones, and land belonging to a region the run has
// no business in costs more again.
//
// Passing behind a structure is allowed -- the structure occludes the line and that is
// what makes it feel like a thing standing in space -- but it is never the cheap option.
const STEP = 1;
const OCCUPIED = 2.6;
const FOREIGN = 3.2;
// What a parcel already carrying roads costs the next one. Enough that runs spread over
// the country instead of laying themselves alongside each other where they cannot be
// told apart; capped so a busy corridor does not become impassable.
const CONGESTION = 0.55;
const CONGESTION_CAP = 6;
// How far outside the straight run the search is allowed to wander. A detour worth
// taking is a few parcels long; anything further is a different road.
const DETOUR = 4;

type Terrain = {
  standing: Map<string, number>;
  owners: Record<string, string>;
  traffic: Map<string, number>;
};

// Where the road may go and what it costs there. Home territories are the two the run
// belongs to; everything else is somebody else's ground.
function stepCost(terrain: Terrain, hex: Hex, home: Set<string>): number {
  const hexKey = key(hex);
  const owner = terrain.owners[hexKey];
  return (
    STEP +
    (terrain.standing.get(hexKey) ?? 0) * OCCUPIED +
    (owner && !home.has(owner) ? FOREIGN : 0) +
    Math.min(CONGESTION_CAP, (terrain.traffic.get(hexKey) ?? 0) * CONGESTION)
  );
}

// The most readable way from one parcel to another, which is rarely the shortest. Plain
// Dijkstra over the parcels within reach of the straight run, so it stays cheap on a
// world this size and is decided the same way every time.
function wayThrough(terrain: Terrain, from: Hex, to: Hex, home: Set<string>): Hex[] {
  if (key(from) === key(to)) return [from];
  const span = distance(from, to) + DETOUR;
  const within = (hex: Hex) => distance(hex, from) <= span && distance(hex, to) <= span;

  const best = new Map<string, number>([[key(from), 0]]);
  const cameFrom = new Map<string, Hex>();
  // Small worlds, so a sorted frontier beats the bookkeeping of a real heap.
  const frontier: Array<{ hex: Hex; cost: number }> = [{ hex: from, cost: 0 }];
  const done = new Set<string>();

  while (frontier.length) {
    frontier.sort((a, b) => a.cost - b.cost || (key(a.hex) < key(b.hex) ? -1 : 1));
    const at = frontier.shift()!;
    const atKey = key(at.hex);
    if (done.has(atKey)) continue;
    done.add(atKey);
    if (atKey === key(to)) break;

    for (const side of neighbors(at.hex)) {
      const sideKey = key(side);
      if (done.has(sideKey) || !within(side)) continue;
      // The destination is paid for by arriving, never by what stands on it.
      const cost = at.cost + (sideKey === key(to) ? STEP : stepCost(terrain, side, home));
      if (cost >= (best.get(sideKey) ?? Infinity)) continue;
      best.set(sideKey, cost);
      cameFrom.set(sideKey, at.hex);
      frontier.push({ hex: side, cost });
    }
  }

  if (!best.has(key(to))) return line(from, to);

  const back: Hex[] = [to];
  let at = key(to);
  while (at !== key(from)) {
    const prev = cameFrom.get(at);
    if (!prev) return line(from, to);
    back.push(prev);
    at = key(prev);
  }
  return back.reverse();
}

export function routeAll(
  record: OntologyRecord,
  world: World,
  sites: Sites,
  gates?: Map<string, Gate>,
): Route[] {
  const out: Route[] = [];
  const doors = gates ?? portGates(record, world);

  // What the country looks like to a road: what stands where, who owns what, and how
  // much traffic the ground is already carrying. Traffic accumulates as runs are laid,
  // in the same stable order every time, so later roads spread away from earlier ones.
  const terrain: Terrain = {
    standing: new Map<string, number>(),
    owners: world.owners,
    traffic: new Map<string, number>(),
  };
  for (const at of Object.values(world.placements)) {
    const hexKey = key(at);
    terrain.standing.set(hexKey, (terrain.standing.get(hexKey) ?? 0) + 1);
  }
  // Which port of which container speaks for a given component. The component itself
  // when the port names it, otherwise the anchor of its site: a container declaring its
  // way out in terms of a place is declaring it for everything standing there.
  // A container's door speaks for the land inside it, including its children's: a port
  // naming a function is naming it wherever that function stands within the boundary.
  // And only for the crossings it was placed for. The same tree answers for a grouping
  // that owns no land of its own.
  const family = territories(record);
  const doorFor = (
    id: string,
    far: string,
    territory: string,
    direction: PortDirection,
  ): Gate | null => {
    const anchor = sites.of.get(id)?.anchorId;
    let best: Gate | null = null;
    for (const gate of doors.values()) {
      if (gate.direction !== direction || !gate.serves.includes(far)) continue;
      if (gate.territory !== territory && !inside(territory, gate.containerId, family)) continue;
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
    const roughFrom = standingHex(world, rel.source, undefined, family);
    const roughTo = standingHex(world, rel.target, undefined, family);
    const from = standingHex(world, rel.source, roughTo ?? undefined, family);
    const to = standingHex(world, rel.target, roughFrom ?? undefined, family);
    // Only when neither end is anywhere at all. A relationship the model knows about is
    // never dropped because routing found it inconvenient.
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
    const fromHex = standingHex(world, fromId, to, family) ?? from;
    const toHex = standingHex(world, toId, from, family) ?? to;
    const fromTerritory = world.owners[key(fromHex)];
    const toTerritory = world.owners[key(toHex)];

    // Only a crossing goes through a door. Inside one territory there is no line to
    // cross, and putting a gate on one would say there was.
    const through: Gate[] = [];
    if (fromTerritory && toTerritory && fromTerritory !== toTerritory) {
      const leaving = doorFor(rel.source, rel.target, fromTerritory, "out");
      const arriving = doorFor(rel.target, rel.source, toTerritory, "in");
      if (leaving) through.push(leaving);
      if (arriving) through.push(arriving);
    }

    // The run is laid through the gates it uses, so several crossings that share a door
    // share a corridor and bundle into lanes instead of fanning across the border. Each
    // leg goes the readable way rather than the short way.
    const waypoints = [fromHex, ...through.map((gate) => gate.hex), toHex];
    const home = new Set([fromTerritory, toTerritory].filter(Boolean) as string[]);
    for (const gate of through) home.add(gate.territory);
    const hexes: Hex[] = [];
    for (let i = 1; i < waypoints.length; i++)
      for (const hex of wayThrough(terrain, waypoints[i - 1], waypoints[i], home))
        if (!hexes.length || key(hexes[hexes.length - 1]) !== key(hex)) hexes.push(hex);
    for (const hex of hexes) {
      const hexKey = key(hex);
      terrain.traffic.set(hexKey, (terrain.traffic.get(hexKey) ?? 0) + 1);
    }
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

// Where a run may begin or end. A component stands on a parcel; a territory -- a
// container, or a service, domain or capability, which are ground rather than things
// standing on it -- is answered for by the parcel it was founded on. Without this, every
// relationship touching one of them was dropped for want of a placement, which is the
// layout quietly deciding a relationship does not exist.
export function standingHex(
  world: World,
  id: string,
  towards?: Hex,
  within?: Map<string, Territory>,
): Hex | null {
  const at = world.placements[id];
  if (at) return { q: at.q, r: at.r };

  // A territory answers from where something of it actually stands, and from the parcel
  // nearest whatever is asking. Its founding parcel is often empty, and a road that ends
  // on bare ground inside a border has arrived nowhere -- which is worse than not being
  // drawn, because it looks like a flow into space.
  //
  // A grouping owns no land of its own: its land is its children's, so it answers from
  // there. Without this a relationship naming a container was dropped outright.
  const owns = (t: string) => t === id || (!!within && inside(t, id, within));
  const mine: Hex[] = [];
  for (const [hexKey, t] of Object.entries(world.owners)) if (owns(t)) mine.push(parseKey(hexKey));
  const built = new Set(Object.values(world.placements).map(key));
  const pool = mine.filter((hex) => built.has(key(hex)));

  if (pool.length)
    return pool.sort((a, b) =>
      towards ? distance(a, towards) - distance(b, towards) || (key(a) < key(b) ? -1 : 1)
      : key(a) < key(b) ? -1 : 1,
    )[0];

  // Nothing stands on it. Then it is a marker on the map, and the marker is drawn, so
  // arriving at it is arriving somewhere.
  const home = world.homes[id];
  return home ? parseKey(home) : null;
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
  // A territory has no structure to leave from, so the run begins and ends on the parcel
  // the chain itself begins and ends on -- which standingHex already chose to be one
  // something stands on.
  const start =
    structurePoint(world, record, route.fromId, size) ?? toPixel(route.hexes[0], size);
  const end =
    structurePoint(world, record, route.toId, size) ??
    toPixel(route.hexes[route.hexes.length - 1], size);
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
  // The far ends of the crossings this door was placed for -- which is what decides
  // where it stands. A crossing of some inner boundary is not one of them.
  serves: string[];
};

// Where each port stands. A gate belongs on the stretch of border that faces what it
// connects: if the vendor is off to the east, the way out to it is on the eastern edge,
// because a gate on the far side would send the road all the way round the region before
// it could leave. A port with nothing placed on the other side of it falls back to the
// direction the work runs -- ways in on the north, ways out on the south.
//
// Depends only on the land, the ports and where the far ends stand, so a gate does not
// drift; it moves when the thing it faces moves, which is the point.
// Is this land within that container's boundary -- its own, or one of its children's?
function inside(territory: string, containerId: string, terr: Map<string, Territory>): boolean {
  let at: string | null = territory;
  const seen = new Set<string>();
  while (at && !seen.has(at)) {
    if (at === containerId) return true;
    seen.add(at);
    at = terr.get(at)?.parentId ?? null;
  }
  return false;
}

export function portGates(record: OntologyRecord, world: World, size = 1): Map<string, Gate> {
  const edges = new Map<string, BorderEdge[]>();
  for (const edge of borderEdges(world)) {
    const list = edges.get(edge.territory);
    if (list) list.push(edge);
    else edges.set(edge.territory, [edge]);
  }

  // A container's boundary is the boundary of everything inside it: its own parcels and
  // its children's. A port on a grouping has to be able to stand anywhere on that outer
  // edge, or a crossing from a child's land would have to travel to the parent's parcels
  // before it could leave. Regions never share an edge, so the union is the outer edge.
  const terr = territories(record);
  const family = (containerId: string): BorderEdge[] => {
    const out = [...(edges.get(containerId) ?? [])];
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

  // What is on the other side of this port: the far ends of the crossings it speaks for.
  // Their average is the direction the gate should face, and the set itself is what the
  // gate carries -- so a door named for one crossing does not end up carrying another
  // that merely happens to leave from the same component.
  // Where the port's own internals stand. A gate should face what it connects, but not at
  // the cost of a long run inside the boundary to reach it: both are what makes a
  // crossing readable, so both are scored.
  const internals = (port: Port): Point | null => {
    let x = 0;
    let y = 0;
    let n = 0;
    for (const id of port.componentIds) {
      const at = standingHex(world, id);
      if (!at) continue;
      const point = toPixel(at, size);
      x += point.x;
      y += point.y;
      n++;
    }
    return n ? { x: x / n, y: y / n } : null;
  };

  const counterpart = (port: Port, containerId: string) => {
    const mine = new Set(port.componentIds);
    const serves: string[] = [];
    let x = 0;
    let y = 0;
    for (const rel of Object.values(record.relationships)) {
      const near = port.direction === "out" ? rel.source : rel.target;
      const far = port.direction === "out" ? rel.target : rel.source;
      if (!mine.has(near)) continue;
      const nearAt = standingHex(world, near);
      const farAt = standingHex(world, far);
      if (!nearAt || !farAt) continue;
      // A crossing of this container's boundary, not of some inner one.
      const farOwner = world.owners[key(farAt)];
      if (!farOwner || inside(farOwner, containerId, terr)) continue;
      const at = toPixel(farAt, size);
      x += at.x;
      y += at.y;
      serves.push(far);
    }
    return serves.length
      ? { at: { x: x / serves.length, y: y / serves.length }, serves }
      : { at: null, serves };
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
        return { edge, mid, dy: mid.y - cy, id: `${key(edge.hex)}:${edge.side}` };
      })
      .sort((a, b) => (a.id < b.id ? -1 : 1));

    const taken = new Map<string, Point>();
    const span = Math.hypot(...[1, 1]) * size || 1;

    for (const port of [...container.ports].sort((a, b) =>
      a.direction === b.direction ? (a.id < b.id ? -1 : 1) : a.direction === "in" ? -1 : 1,
    )) {
      const { at: aim, serves } = counterpart(port, container.id);
      const home = internals(port);
      let spot = facing[0];
      let bestScore = Infinity;
      for (const candidate of facing) {
        if (taken.has(candidate.id)) continue;
        // Facing what it connects, or failing that facing the way the work runs.
        const towards = aim
          ? Math.hypot(candidate.mid.x - aim.x, candidate.mid.y - aim.y) / span
          : port.direction === "in"
            ? candidate.dy / size
            : -candidate.dy / size;
        // Two gates on adjacent stretches of the same border read as one wide gap, so
        // they are pushed apart when there is border to spare.
        let crowding = 0;
        for (const other of taken.values())
          crowding += Math.max(
            0,
            2 - Math.hypot(candidate.mid.x - other.x, candidate.mid.y - other.y) / span,
          );
        // The run from the gate to what it serves inside. Weighed under facing, because a
        // gate on the wrong side sends the road right round the region.
        const within = home
          ? (Math.hypot(candidate.mid.x - home.x, candidate.mid.y - home.y) / span) * 0.6
          : 0;
        const score = towards + within + crowding * 1.5;
        if (score < bestScore || (score === bestScore && candidate.id < spot.id)) {
          spot = candidate;
          bestScore = score;
        }
      }
      // A door nothing goes through is a mark on an empty border. It can never carry a
      // crossing -- doorFor only ever takes a gate that serves the far end -- so drawing
      // it would say something happens here when nothing does.
      if (!spot || !serves.length) continue;
      taken.set(spot.id, spot.mid);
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
        serves,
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
      // Where two territories meet, both of them get their own edge on that line. Drawing
      // it once left every bordering region with a broken outline -- and which of the two
      // owned the line was arbitrary, so the gaps did not even follow a rule.
      out.push({ hex, side, territory, outer: !neighbour });
    }
  }
  return out;
}

export const routeLength = (route: Route): number =>
  distance(route.hexes[0], route.hexes[route.hexes.length - 1]);
