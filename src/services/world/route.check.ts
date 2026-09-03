// npx esbuild src/services/world/route.check.ts --bundle --platform=node --outfile=/tmp/route.cjs && node /tmp/route.cjs
import assert from "node:assert/strict";
import { ANCHOR_RADIUS, MIN_GAP } from "./capacity";
import { distance, key, toPixel, type Hex } from "./hex";
import { ownerOf, placeWorld } from "./place";
import { formSites } from "./site";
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

const sites = formSites(record, ownerOf(record), null);
const world = placeWorld(record, null, sites);
const routes = routeAll(record, world, sites);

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
assert.deepEqual(routeAll(record, world, sites), routes);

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
    // Clear of the anchor standing in the middle of that parcel, not merely clear of the
    // middle: an anchor is drawn ANCHOR_RADIUS across and a road through it is a road
    // through the subject of a site.
    assert.ok(
      nearest > SIZE * (ANCHOR_RADIUS + MIN_GAP),
      `${route.id} runs over what is standing on ${key(hex)}`,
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
const lonely = { version: WORLD_VERSION, placements: {}, owners: { "0,0": "solo" }, homes: { solo: "0,0" }, pinned: [], sites: {} };
assert.equal(borderEdges(lonely).length, 6);
const packed = { ...lonely, owners: { "0,0": "solo" } as Record<string, string> };
for (const side of [
  { q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 },
  { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 },
])
  packed.owners[key(side)] = "solo";
assert.equal(borderEdges(packed).filter((e) => key(e.hex) === "0,0").length, 0);

// ---- Three scales, and the smallest one is not a road at all ----

// An anchor, a satellite explaining it, a second site in the same region, and a vendor
// beyond the border: one relationship at each reach.
const scaled: OntologyRecord = emptyRecord();
for (const c of [
  component("Svc", "service"),
  component("orders", "db_table", "Svc"),
  component("orders.status", "db_column", "orders"),
  component("submit", "function", "Svc"),
  component("Stripe", "external_vendor"),
])
  scaled.components[c.id] = c;
scaled.containers.shop = container("shop", ["Svc", "Stripe"]);
for (const r of [
  rel("orders", "stores", "orders.status"),
  rel("submit", "writes", "orders.status"),
  rel("submit", "integrates_with", "Stripe"),
])
  scaled.relationships[r.id] = r;

const scaledSites = formSites(scaled, ownerOf(scaled), null);
const scaledWorld = placeWorld(scaled, null, scaledSites);
const scaledRoutes = routeAll(scaled, scaledWorld, scaledSites);
const scaleOf = (source: string, target: string) =>
  scaledRoutes.find((r) => r.source === source && r.target === target)!.scale;

assert.equal(
  scaleOf("orders", "orders.status"),
  "local",
  "an anchor and the column explaining it are one place, not two",
);
assert.equal(
  scaleOf("submit", "orders.status"),
  "site",
  "two places in one region are joined by ordinary infrastructure",
);
assert.equal(
  scaleOf("submit", "Stripe"),
  "regional",
  "and a run leaving the region is the road worth following",
);

// A run wider than one site leaves from the place, not from whichever satellite happens
// to be wired: otherwise a region's traffic all funnels through one rim object.
const wide = scaledRoutes.find((r) => r.source === "submit" && r.target === "orders.status")!;
assert.equal(wide.toId, "orders", "a site-scale run arrives at the anchor");
assert.equal(wide.source, "submit", "and the edge itself is still the exact ontology edge");
assert.equal(wide.target, "orders.status");

const inside = scaledRoutes.find((r) => r.scale === "local")!;
assert.equal(inside.fromId, inside.source, "a local tie joins the two objects themselves");
assert.equal(inside.toId, inside.target);

console.log("route.check ok");
