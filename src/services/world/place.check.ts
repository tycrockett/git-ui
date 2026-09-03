// npx esbuild src/services/world/place.check.ts --bundle --platform=node --outfile=/tmp/place.cjs && node /tmp/place.cjs
import assert from "node:assert/strict";
import { HEX_SLOTS, cost } from "./capacity";
import { distance, key, neighbors, parseKey, type Hex } from "./hex";
import { hexesByTerritory, ownerOf, placeWorld, territories } from "./place";
import { EXTERNAL_TERRITORY, type World } from "./types";
import {
  emptyRecord,
  relationshipId,
  type Component,
  type Container,
  type OntologyRecord,
  type OntologyType,
  type RelationshipType,
} from "../ontology/types";

const component = (id: string, type: OntologyType, parentId: string | null = null): Component => ({
  id,
  type,
  name: id,
  state: "discovered",
  parentId,
  codeReferences: [],
  metadata: {},
  sessionId: null,
  updatedAt: 0,
});

const container = (id: string, parentId: string | null, componentIds: string[]): Container => ({
  id,
  name: id,
  parentId,
  componentIds,
  ports: [],
  state: "discovered",
  sessionId: null,
  updatedAt: 0,
});

const rel = (source: string, type: RelationshipType, target: string) => ({
  id: relationshipId(source, type, target),
  source,
  target,
  type,
  state: "discovered" as const,
  sessionId: null,
});

function build(componentSpecs: Array<[string, OntologyType, string?]>, members: string[]): OntologyRecord {
  const record = emptyRecord();
  for (const [id, type, parent] of componentSpecs) record.components[id] = component(id, type, parent ?? null);
  record.containers.canopy = container("canopy", null, members);
  return record;
}

// ---- What is land, and what stands on it ----

const base = build(
  [
    ["CanopyService", "service"],
    ["updateOrCreatePull", "function", "CanopyService"],
    ["attributeQuoteMember", "function", "CanopyService"],
    ["canopy_pull", "db_table", "CanopyService"],
    ["canopy_pull.status", "db_column", "canopy_pull"],
    ["memberId", "variable", "CanopyService"],
    ["EZLynx", "external_vendor"],
  ],
  ["CanopyService", "EZLynx"],
);

const terr = territories(base);
assert.ok(terr.has("canopy"), "a container is always territory");
assert.ok(terr.has("CanopyService"), "a service owns land");
assert.equal(terr.get("CanopyService")!.parentId, "canopy", "and sits inside the container that holds it");
assert.ok(!terr.has("canopy_pull"), "a table is a thing, not a place");

const owns = ownerOf(base);
assert.equal(owns.get("updateOrCreatePull"), "CanopyService");
assert.equal(owns.get("canopy_pull.status"), "CanopyService", "a column inherits the land its table stands on");
assert.equal(owns.get("EZLynx"), "canopy", "a member of a container stands on that container's land");
assert.ok(!owns.has("CanopyService"), "land does not stand on itself");

// ---- Invariants every world must hold ----

function audit(record: OntologyRecord, world: World, note: string) {
  const owner = ownerOf(record);
  const used = new Map<string, boolean[]>();
  for (const [id, at] of Object.entries(world.placements)) {
    assert.ok(owner.has(id), `${note}: ${id} is placed but stands on nothing`);
    const hexKey = key(at);
    assert.equal(world.owners[hexKey], owner.get(id), `${note}: ${id} stands on another territory's land`);
    const weight = cost(record.components[id].type);
    assert.ok(at.slot >= 0 && at.slot + weight <= HEX_SLOTS, `${note}: ${id} overruns its tile`);
    let u = used.get(hexKey);
    if (!u) { u = new Array<boolean>(HEX_SLOTS).fill(false); used.set(hexKey, u); }
    for (let i = 0; i < weight; i++) {
      assert.ok(!u[at.slot + i], `${note}: ${id} stands on top of something else`);
      u[at.slot + i] = true;
    }
  }
  for (const id of owner.keys())
    assert.ok(world.placements[id], `${note}: ${id} was never given a parcel`);

  // A territory is one contiguous run of land, not scattered islands.
  for (const [t, hexes] of hexesByTerritory(world)) {
    const all = new Set(hexes.map(key));
    const seen = new Set<string>([key(hexes[0])]);
    const queue: Hex[] = [hexes[0]];
    while (queue.length) {
      const at = queue.pop()!;
      for (const side of neighbors(at)) {
        const k = key(side);
        if (!all.has(k) || seen.has(k)) continue;
        seen.add(k);
        queue.push(side);
      }
    }
    assert.equal(seen.size, all.size, `${note}: ${t} is not contiguous`);
  }
}

const first = placeWorld(base, null);
audit(base, first, "first");

// Same model, same world. No seed, no order dependence, no drift.
assert.deepEqual(placeWorld(base, null), first, "the world must build the same way every time");

// Rebuilding on top of itself changes nothing at all.
assert.deepEqual(placeWorld(base, first), first, "a rebuild is not a re-pack");

// ---- Growth never disturbs what is already standing ----

const grown: OntologyRecord = { ...base, components: { ...base.components } };
for (let i = 0; i < 24; i++)
  grown.components[`fn${i}`] = component(`fn${i}`, "function", "CanopyService");

const after = placeWorld(grown, first);
audit(grown, after, "after growth");
for (const [id, at] of Object.entries(first.placements))
  assert.deepEqual(after.placements[id], at, `${id} moved when new code arrived`);

// Land was actually consumed: 24 functions at two units each cannot fit where they were.
const before = new Set(Object.keys(first.owners));
const claimed = Object.keys(after.owners).filter((k) => !before.has(k));
assert.ok(claimed.length >= 8, `growth must claim land, claimed ${claimed.length}`);

// And it grew outward from the border rather than founding an island.
const canopyHexes = hexesByTerritory(after).get("CanopyService")!;
assert.ok(canopyHexes.length > 1);
for (const k of claimed) {
  const hex = parseKey(k);
  const touches = canopyHexes.some((h) => distance(h, hex) === 1);
  assert.ok(touches || after.owners[k] !== "CanopyService", `${k} was founded as an island`);
}

// ---- Removing code frees the slot and keeps the land ----

const shrunk: OntologyRecord = { ...grown, components: { ...grown.components } };
delete shrunk.components.fn0;
delete shrunk.components.fn1;
const smaller = placeWorld(shrunk, after);
audit(shrunk, smaller, "after removal");
assert.deepEqual(
  Object.keys(smaller.owners).sort(),
  Object.keys(after.owners).sort(),
  "emptying a parcel does not give the land back",
);
for (const [id, at] of Object.entries(smaller.placements))
  assert.deepEqual(after.placements[id], at, `${id} moved when other code was deleted`);

// The freed capacity is reused rather than expanding again.
const refilled: OntologyRecord = { ...shrunk, components: { ...shrunk.components } };
refilled.components.replacement = component("replacement", "function", "CanopyService");
const reused = placeWorld(refilled, smaller);
audit(refilled, reused, "after refill");
assert.deepEqual(
  Object.keys(reused.owners).sort(),
  Object.keys(smaller.owners).sort(),
  "a freed slot must be filled before the border moves",
);

// ---- Related things settle near each other ----

const social = build(
  [
    ["Svc", "service"],
    ["table", "db_table", "Svc"],
    ["c1", "db_column", "table"],
    ["c2", "db_column", "table"],
    ["c3", "db_column", "table"],
    ["far", "variable", "Svc"],
  ],
  ["Svc"],
);
const settled = placeWorld(social, null);
audit(social, settled, "settlement");
const tableAt = settled.placements.table;
for (const col of ["c1", "c2", "c3"]) {
  const at = settled.placements[col];
  assert.ok(
    distance({ q: at.q, r: at.r }, { q: tableAt.q, r: tableAt.r }) <= 1,
    `${col} settled away from its table`,
  );
}

// A relationship pulls too, not just parentage.
const wired: OntologyRecord = {
  ...social,
  relationships: Object.fromEntries([rel("far", "reads", "table")].map((r) => [r.id, r])),
};
const pulled = placeWorld(wired, null);
assert.ok(
  distance(
    { q: pulled.placements.far.q, r: pulled.placements.far.r },
    { q: pulled.placements.table.q, r: pulled.placements.table.r },
  ) <= 1,
  "a reader settles beside what it reads",
);

// ---- Territories do not overlap, and outsiders live outside ----

const seen = new Map<string, string>();
for (const [hexKey, t] of Object.entries(after.owners)) {
  assert.ok(!seen.has(hexKey), `${hexKey} is claimed twice`);
  seen.set(hexKey, t);
}

const stray = emptyRecord();
stray.components.Stripe = component("Stripe", "external_vendor");
const outside = placeWorld(stray, null);
assert.equal(ownerOf(stray).get("Stripe"), EXTERNAL_TERRITORY);
assert.ok(outside.placements.Stripe, "an unowned vendor still gets a place in the world");

// ---- A hand-placed thing is authoritative ----

const moved: World = {
  ...reused,
  placements: { ...reused.placements, replacement: { q: 40, r: -12, slot: 0 } },
  owners: { ...reused.owners, "40,-12": "CanopyService" },
  pinned: ["replacement"],
};
const respected = placeWorld(refilled, moved);
assert.deepEqual(
  respected.placements.replacement,
  { q: 40, r: -12, slot: 0 },
  "the allocator must not overrule a placement the user made",
);

console.log("place.check ok");
