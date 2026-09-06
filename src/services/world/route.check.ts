// npx esbuild src/services/world/route.check.ts --bundle --platform=node --outfile=/tmp/route.cjs && node /tmp/route.cjs
import assert from "node:assert/strict";
import { ANCHOR_RADIUS, MIN_GAP } from "./capacity";
import { distance, key, toPixel, type Hex } from "./hex";
import { ownerOf, placeWorld } from "./place";
import { formSites } from "./site";
import { WORLD_VERSION, type World } from "./types";
import { ROUTE_KIND, borderEdges, gatePoint, occupiedHexes, portGates, routeAll, routePoints, routeShape, structurePoint } from "./route";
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
  // fromId/toId, not source/target: a run wider than one site is drawn between the places
  // that are talking, and every object now stands on a parcel of its own.
  const from = world.placements[route.fromId];
  const to = world.placements[route.toId];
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

// A side two territories share is drawn from both sides -- each of them gets its own
// complete outline in its own colour -- and never more than that.
const drawn = new Map<string, number>();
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
  const times = (drawn.get(pair) ?? 0) + 1;
  assert.ok(times <= (edge.outer ? 1 : 2), `${pair} is bordered ${times} times`);
  drawn.set(pair, times);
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

// ---- Crossings go through the doors their container declared ----

const bounded: OntologyRecord = emptyRecord();
for (const c of [
  component("Intake", "service"),
  component("receive", "function", "Intake"),
  component("Submission", "service"),
  component("submit", "function", "Submission"),
  component("retry", "function", "Intake"),
])
  bounded.components[c.id] = c;
bounded.containers.intake = container("intake", ["Intake"]);
bounded.containers.outbound = container("outbound", ["Submission"]);
bounded.containers.intake.ports = [
  { id: "intake:out:quote", direction: "out", name: "Quote Request", state: "discovered", componentIds: ["receive"] },
];
bounded.containers.outbound.ports = [
  { id: "outbound:in:quote", direction: "in", name: "Quote Request", state: "discovered", componentIds: ["submit"] },
];
for (const r of [rel("receive", "sends", "submit"), rel("receive", "calls", "retry")])
  bounded.relationships[r.id] = r;

const boundedSites = formSites(bounded, ownerOf(bounded), null);
const boundedWorld = placeWorld(bounded, null, boundedSites);
const doors = portGates(bounded, boundedWorld);
const boundedRoutes = routeAll(bounded, boundedWorld, boundedSites, doors);

assert.equal(doors.size, 2, "both declared ports stand on the ground");
for (const gate of doors.values()) {
  assert.equal(
    boundedWorld.owners[key(gate.hex)],
    gate.territory,
    `${gate.portId} does not stand on the land it claims`,
  );
  assert.ok(gate.side >= 0 && gate.side < 6);
}
// These containers are groupings: their land is really the services' inside them, so the
// boundary is drawn round what stands there rather than nowhere at all.
assert.equal(doors.get("intake:out:quote")!.containerId, "intake");
assert.equal(doors.get("intake:out:quote")!.territory, "Intake", "a grouping's gate stands on its child's border");
// A door does not move unless the land or the ports do.
assert.deepEqual(portGates(bounded, boundedWorld), doors, "gates must not drift between builds");

const crossing = boundedRoutes.find((r) => r.source === "receive" && r.target === "submit")!;
assert.deepEqual(
  crossing.gates,
  ["intake:out:quote", "outbound:in:quote"],
  "a crossing leaves by the way out and arrives by the way in",
);
// The run really is laid through them, not merely labelled with them.
for (const portId of crossing.gates)
  assert.ok(
    crossing.hexes.some((hex) => key(hex) === key(doors.get(portId)!.hex)),
    `${portId} is named but not passed through`,
  );
// And the polyline touches the door itself, on the border, not just its parcel.
const through = routePoints(crossing, boundedWorld, bounded, SIZE, undefined, doors);
for (const portId of crossing.gates) {
  const at = gatePoint(doors.get(portId)!, SIZE);
  assert.ok(
    through.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < 0.001),
    `${portId} was not touched by the road through it`,
  );
}

// Inside one territory there is no line to cross, so no gate is claimed.
const homebound = boundedRoutes.find((r) => r.source === "receive" && r.target === "retry");
assert.deepEqual(homebound?.gates ?? [], [], "a run that crosses nothing goes through no door");

// A crossing no port names still gets over the border, unremarked.
const undeclared: OntologyRecord = {
  ...bounded,
  containers: {
    ...bounded.containers,
    intake: { ...bounded.containers.intake, ports: [] },
    outbound: { ...bounded.containers.outbound, ports: [] },
  },
};
const undoored = routeAll(
  undeclared,
  boundedWorld,
  formSites(undeclared, ownerOf(undeclared), null),
  portGates(undeclared, boundedWorld),
);
const plain = undoored.find((r) => r.source === "receive" && r.target === "submit")!;
assert.deepEqual(plain.gates, [], "no port, no gate");
assert.equal(plain.scale, "regional", "but it is still a run across the border");

// ---- A road goes the readable way, not the short one ----

// One territory, a thing at each end, and three structures standing in the middle of the
// straight run between them. Passing behind one is allowed; ploughing through a
// settlement is what the detour is for.
function laidOut(occupants: Array<[string, number, number, number]>, owners: Record<string, string>) {
  const record: OntologyRecord = emptyRecord();
  const members: string[] = [];
  for (const [id] of occupants) {
    record.components[id] = component(id, "function");
    members.push(id);
  }
  record.containers.T = container("T", members);
  const world: World = {
    version: WORLD_VERSION,
    placements: Object.fromEntries(occupants.map(([id, q, r, slot]) => [id, { q, r, slot }])),
    owners,
    homes: { T: "0,0" },
    pinned: [],
    sites: {},
  };
  return { record, world };
}

const straight = "0,0 1,0 2,0 3,0 4,0".split(" ");
const crowd = laidOut(
  [
    ["west", 0, 0, 0],
    ["east", 4, 0, 0],
    ["mid1", 2, 0, 0],
    ["mid2", 2, 0, 1],
    ["mid3", 2, 0, 2],
  ],
  Object.fromEntries(straight.map((k) => [k, "T"])),
);
crowd.record.relationships[rel("west", "calls", "east").id] = rel("west", "calls", "east");
const crowdSites = formSites(crowd.record, ownerOf(crowd.record), crowd.world);
const detoured = routeAll(crowd.record, crowd.world, crowdSites, new Map())[0];

assert.ok(detoured, "the run exists");
assert.ok(
  !detoured.hexes.some((hex) => key(hex) === "2,0"),
  `the road ploughed through the settlement at 2,0: ${detoured.hexes.map(key).join(" ")}`,
);
assert.ok(
  detoured.hexes.length > 5,
  "and it is longer than the straight run, which is the whole point",
);
// Still a chain of touching parcels: a detour is a road, not a jump.
for (let i = 1; i < detoured.hexes.length; i++)
  assert.equal(distance(detoured.hexes[i - 1], detoured.hexes[i]), 1, "the detour must stay a chain");

// With the middle clear it takes the straight run, so the detour above was the obstacle
// talking and not a bias in the search.
const clear = laidOut(
  [["west", 0, 0, 0], ["east", 4, 0, 0]],
  Object.fromEntries(straight.map((k) => [k, "T"])),
);
clear.record.relationships[rel("west", "calls", "east").id] = rel("west", "calls", "east");
const direct = routeAll(clear.record, clear.world, formSites(clear.record, ownerOf(clear.record), clear.world), new Map())[0];
assert.deepEqual(direct.hexes.map(key), straight, "empty ground is crossed straight");

// Land belonging to a region the run has no business in is avoided too.
const trespass = laidOut(
  [["west", 0, 0, 0], ["east", 4, 0, 0]],
  { "0,0": "T", "1,0": "T", "2,0": "Elsewhere", "3,0": "T", "4,0": "T" },
);
trespass.record.relationships[rel("west", "calls", "east").id] = rel("west", "calls", "east");
const around = routeAll(trespass.record, trespass.world, formSites(trespass.record, ownerOf(trespass.record), trespass.world), new Map())[0];
assert.ok(
  !around.hexes.some((hex) => key(hex) === "2,0"),
  "a road does not cut through a region it has nothing to do with",
);

// Same world, same roads. The search accumulates traffic as it lays them, so this is the
// assertion that the order it lays them in is fixed.
assert.deepEqual(
  routeAll(crowd.record, crowd.world, crowdSites, new Map()),
  routeAll(crowd.record, crowd.world, crowdSites, new Map()),
  "roads must be laid the same way every time",
);

// ---- A gate stands on the side that faces what it connects ----

const facing: OntologyRecord = emptyRecord();
facing.components.client = component("client", "function");
facing.components.Vendor = component("Vendor", "external_vendor");
facing.containers.app = container("app", ["client"]);
facing.containers.app.ports = [
  { id: "app:out:call", direction: "out", name: "Call Vendor", state: "discovered", componentIds: ["client"] },
];
facing.containers.outside = container("outside", ["Vendor"]);
facing.relationships[rel("client", "integrates_with", "Vendor").id] = rel("client", "integrates_with", "Vendor");

const blob = ["0,0", "1,0", "0,1", "1,-1"];
const eastWorld: World = {
  version: WORLD_VERSION,
  placements: { client: { q: 0, r: 0, slot: 0 }, Vendor: { q: 6, r: 0, slot: 0 } },
  owners: { ...Object.fromEntries(blob.map((k) => [k, "app"])), "6,0": "outside" },
  homes: { app: "0,0", outside: "6,0" },
  pinned: [],
  sites: {},
};
const eastGate = portGates(facing, eastWorld, 1).get("app:out:call")!;
assert.ok(eastGate, "the port stands somewhere");
const eastAt = gatePoint(eastGate, 1);
assert.ok(eastAt.x > 0, `a vendor to the east should put its gate on the eastern edge, got x=${eastAt.x.toFixed(2)}`);

// Move the vendor and the gate moves with it: a port belongs to a boundary, not to a
// fixed corner of it.
const westWorld: World = {
  ...eastWorld,
  placements: { ...eastWorld.placements, Vendor: { q: -6, r: 0, slot: 0 } },
  owners: { ...Object.fromEntries(blob.map((k) => [k, "app"])), "-6,0": "outside" },
  homes: { app: "0,0", outside: "-6,0" },
};
const westAt = gatePoint(portGates(facing, westWorld, 1).get("app:out:call")!, 1);
assert.ok(westAt.x < eastAt.x, "the gate follows what it faces");

// ---- A road always arrives somewhere, and nothing is dropped for want of a placement ----

const reaching: OntologyRecord = emptyRecord();
for (const spec of [
  ["Billing", "service"],
  ["charge", "function", "Billing"],
  ["Quoting", "service"],
  ["runQuote", "function", "Quoting"],
  ["flags", "config", "Quoting"],
] as Array<[string, OntologyType, string?]>)
  reaching.components[spec[0]] = component(spec[0], spec[1], spec[2] ?? null);
reaching.containers.app = container("app", ["Billing", "Quoting"]);
reaching.containers.empty = container("empty", []);
for (const [a, t, b] of [
  // A road to a service: ground, which never gets a placement of its own.
  ["runQuote", "calls", "Billing"],
  // A road to a grouping, which owns no land at all -- its children's is its land.
  ["charge", "sends", "app"],
  // And to a container nothing has been mapped into, which is drawn as a marker.
  ["runQuote", "sends", "empty"],
  // Across a border, to a config that has no bond on this side of it.
  ["charge", "reads", "flags"],
] as Array<[string, RelationshipType, string]>)
  reaching.relationships[rel(a, t, b).id] = rel(a, t, b);

const reachSites = formSites(reaching, ownerOf(reaching), null);
const reachWorld = placeWorld(reaching, null, reachSites);
const reachRoutes = routeAll(reaching, reachWorld, reachSites, portGates(reaching, reachWorld));

// Every relationship the model holds is on the map. Routing decides how a road goes,
// never whether it exists.
assert.equal(
  reachRoutes.length,
  Object.keys(reaching.relationships).length,
  `${Object.keys(reaching.relationships).length - reachRoutes.length} relationship(s) were dropped by routing`,
);

const somethingStands = new Set(Object.values(reachWorld.placements).map(key));
const markers = new Set(Object.values(reachWorld.homes));
for (const route of reachRoutes)
  for (const end of [route.hexes[0], route.hexes[route.hexes.length - 1]])
    assert.ok(
      somethingStands.has(key(end)) || markers.has(key(end)),
      `${route.id} ends at ${key(end)}, where nothing stands and no marker is drawn`,
    );

// A declared port nothing ever crosses is not stood on the border: a named tick on empty
// ground reads as a flow, and there is no flow.
const quiet: OntologyRecord = {
  ...reaching,
  containers: {
    ...reaching.containers,
    app: {
      ...reaching.containers.app,
      ports: [
        { id: "app:in:never", direction: "in", name: "Never Used", state: "discovered", componentIds: ["runQuote"] },
      ],
    },
  },
};
assert.equal(
  portGates(quiet, reachWorld).size,
  0,
  "a door nothing goes through must not be drawn",
);

console.log("route.check ok");
