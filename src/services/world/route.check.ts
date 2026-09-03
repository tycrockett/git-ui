// npx esbuild src/services/world/route.check.ts --bundle --platform=node --outfile=/tmp/route.cjs && node /tmp/route.cjs
import assert from "node:assert/strict";
import { distance, key, toPixel, type Hex } from "./hex";
import { placeWorld } from "./place";
import { WORLD_VERSION } from "./types";
import { ROUTE_KIND, borderEdges, occupiedHexes, routeAll, routePoints, routeShape, structurePoint } from "./route";
import {
  RELATIONSHIP_TYPES,
  emptyRecord,
  relationshipId,
  type Component,
  type Container,
  type OntologyRecord,
  type OntologyType,
  type RelationshipType,
} from "../ontology/types";

const component = (id: string, type: OntologyType, parentId: string | null = null): Component => ({
  id, type, name: id, state: "discovered", parentId,
  codeReferences: [], metadata: {}, sessionId: null, updatedAt: 0,
});

const container = (id: string, componentIds: string[]): Container => ({
  id, name: id, parentId: null, componentIds, ports: [],
  state: "discovered", sessionId: null, updatedAt: 0,
});

const rel = (source: string, type: RelationshipType, target: string) => ({
  id: relationshipId(source, type, target),
  source, target, type, state: "discovered" as const, sessionId: null,
});

// Every relationship type has infrastructure to be drawn as, or it silently vanishes.
for (const type of RELATIONSHIP_TYPES) assert.ok(ROUTE_KIND[type], `${type} has no route kind`);

const record: OntologyRecord = emptyRecord();
for (const c of [
  component("CanopyService", "service"),
  component("updateOrCreatePull", "function", "CanopyService"),
  component("canopy_pull", "db_table", "CanopyService"),
  component("canopy_pull.status", "db_column", "canopy_pull"),
  component("QuoteService", "service"),
  component("createQuote", "function", "QuoteService"),
  component("EZLynx", "external_vendor"),
])
  record.components[c.id] = c;
record.containers.insurance = container("insurance", ["CanopyService", "QuoteService", "EZLynx"]);
for (const r of [
  rel("updateOrCreatePull", "calls", "createQuote"),
  rel("updateOrCreatePull", "writes", "canopy_pull.status"),
  rel("createQuote", "integrates_with", "EZLynx"),
  rel("updateOrCreatePull", "reads", "canopy_pull.status"),
])
  record.relationships[r.id] = r;

const world = placeWorld(record, null);
const routes = routeAll(record, world);

assert.equal(routes.length, 4, "every wired pair is its own run");

// The exact edge survives: a call between two functions is not replaced by a line
// between the two services they happen to live in.
const call = routes.find((r) => r.type === "calls")!;
assert.equal(call.source, "updateOrCreatePull");
assert.equal(call.target, "createQuote");
assert.ok(call.crossesBorder, "a run between two territories crosses a border");

// A write terminates at the column itself, not at the table above it.
const write = routes.find((r) => r.type === "writes")!;
assert.equal(write.target, "canopy_pull.status");

// Every run is a chain of touching tiles, starting and ending where the structures are.
for (const route of routes) {
  const from = world.placements[route.source];
  const to = world.placements[route.target];
  assert.deepEqual(route.hexes[0], { q: from.q, r: from.r }, `${route.id} starts off its source tile`);
  assert.deepEqual(
    route.hexes[route.hexes.length - 1],
    { q: to.q, r: to.r },
    `${route.id} ends off its target tile`,
  );
  for (let i = 1; i < route.hexes.length; i++)
    assert.equal(distance(route.hexes[i - 1], route.hexes[i]), 1, `${route.id} jumps a tile`);
}

// Runs sharing a corridor are given separate lanes rather than stacking.
const shared = routes.filter((r) => r.source === "updateOrCreatePull" && r.target === "canopy_pull.status");
assert.equal(shared.length, 2, "reads and writes are separate infrastructure");
assert.deepEqual(shared.map((r) => r.lane).sort(), [0, 1], "and they run in separate lanes");

// Same world, same infrastructure. Lanes must not shuffle between builds.
assert.deepEqual(routeAll(record, world), routes);

// ---- Geometry ----

const SIZE = 48;
const at = structurePoint(world, record, "updateOrCreatePull", SIZE)!;
assert.ok(Number.isFinite(at.x) && Number.isFinite(at.y));
assert.equal(structurePoint(world, record, "nope", SIZE), null);

for (const route of routes) {
  const points = routePoints(route, world, record, SIZE);
  assert.ok(points.length >= 2, `${route.id} has no path`);
  for (const p of points) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  const d = routeShape(points, SIZE * 0.35);
  assert.ok(d.startsWith("M"), `${route.id} produced no path data`);
  assert.ok(!/NaN/.test(d), `${route.id} produced NaN geometry`);
}

// Two structures in one tile still get a run between them.
const tight = routePoints(
  { ...call, hexes: [{ q: 0, r: 0 }] as Hex[] },
  world,
  record,
  SIZE,
);
assert.equal(tight.length, 2);
assert.equal(routeShape(tight, 10).split("L").length, 2);
assert.equal(routeShape([], 10), "");

// ---- A road skirts what is built on and crosses what is not ----

const built = occupiedHexes(world);
assert.ok(built.size > 0);
for (const route of routes) {
  if (route.hexes.length < 3) continue;
  const points = routePoints(route, world, record, SIZE, built);
  for (let i = 1; i < route.hexes.length - 1; i++) {
    const hex = route.hexes[i];
    if (!built.has(key(hex))) continue;
    const centre = toPixel(hex, SIZE);
    const nearest = Math.min(...points.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y)));
    assert.ok(
      nearest > SIZE * 0.3,
      `${route.id} runs straight over what is standing on ${key(hex)}`,
    );
  }
}

// ---- Borders come from owned land, never from a drawn shape ----

const edges = borderEdges(world);
assert.ok(edges.length > 0);
for (const edge of edges) {
  assert.equal(world.owners[key(edge.hex)], edge.territory);
  assert.ok(edge.side >= 0 && edge.side < 6);
}

// A side two territories share is one border, not two strokes laid on each other.
const drawn = new Set<string>();
for (const edge of edges) {
  const beyond = [
    { q: edge.hex.q + 1, r: edge.hex.r },
    { q: edge.hex.q + 1, r: edge.hex.r - 1 },
    { q: edge.hex.q, r: edge.hex.r - 1 },
    { q: edge.hex.q - 1, r: edge.hex.r },
    { q: edge.hex.q - 1, r: edge.hex.r + 1 },
    { q: edge.hex.q, r: edge.hex.r + 1 },
  ][edge.side];
  const pair = [key(edge.hex), key(beyond)].sort().join("|");
  assert.ok(!drawn.has(pair), `${pair} is bordered twice`);
  drawn.add(pair);
  assert.equal(edge.outer, !world.owners[key(beyond)], "outer means the land beyond is unclaimed");
}
// A lone parcel is bordered on all six sides; a parcel deep inside its own land on none.
const lonely = { version: WORLD_VERSION, placements: {}, owners: { "0,0": "solo" }, homes: { solo: "0,0" }, pinned: [] };
assert.equal(borderEdges(lonely).length, 6);
const packed = { ...lonely, owners: { "0,0": "solo" } as Record<string, string> };
for (const side of [
  { q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 },
  { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 },
])
  packed.owners[key(side)] = "solo";
assert.equal(borderEdges(packed).filter((e) => key(e.hex) === "0,0").length, 0);

console.log("route.check ok");
