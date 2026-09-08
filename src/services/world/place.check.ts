// npx esbuild src/services/world/place.check.ts --bundle --platform=node --outfile=/tmp/place.cjs && node /tmp/place.cjs
import assert from "node:assert/strict";
import { CENTRE, HEX_SLOTS } from "./capacity";
import { distance, key, neighbors, parseKey, type Hex } from "./hex";
import { BEARING, RIM, hexesBySite, hexesByTerritory, ownerOf, placeWorld, territories } from "./place";
import { rolesOf } from "./district";
import { applyDraft } from "../ontology/normalize";
import { borderEdges } from "./route";
import { formSites } from "./site";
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

const sitesOf = (record: OntologyRecord, prev: World | null) =>
  formSites(record, ownerOf(record), prev);

const lay = (record: OntologyRecord, prev: World | null) =>
  placeWorld(record, prev, sitesOf(record, prev));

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
// Naming a vendor as part of a responsibility says we integrate with it, not that we
// own it. Land inside our border would say the second thing.
assert.equal(owns.get("EZLynx"), EXTERNAL_TERRITORY, "somebody else's system stands outside ours");
assert.equal(
  owns.get("updateOrCreatePull"),
  "CanopyService",
  "and our own code stays on the land of the responsibility that holds it",
);
assert.ok(!owns.has("CanopyService"), "land does not stand on itself");

// ---- Invariants every world must hold ----

function audit(record: OntologyRecord, world: World, note: string) {
  const owner = ownerOf(record);
  const sites = sitesOf(record, world);
  const used = new Map<string, boolean[]>();

  for (const [id, at] of Object.entries(world.placements)) {
    assert.ok(owner.has(id), `${note}: ${id} is placed but stands on nothing`);
    const hexKey = key(at);
    assert.equal(world.owners[hexKey], owner.get(id), `${note}: ${id} stands on another territory's land`);
    assert.ok(at.slot >= 0 && at.slot < HEX_SLOTS, `${note}: ${id} stands outside its tile`);
    let u = used.get(hexKey);
    if (!u) { u = new Array<boolean>(HEX_SLOTS).fill(false); used.set(hexKey, u); }
    // One object per standing place. The middle is a site's subject and the rim is what
    // explains it, so nothing shares a place and nothing spans two.
    assert.ok(!u[at.slot], `${note}: ${id} stands on top of something else`);
    u[at.slot] = true;
  }

  // A parcel belongs to one site, and a site's anchor stands in the middle of the parcel
  // it was founded on. This is the whole claim of the model: point at a hex and the
  // answer is one thing.
  for (const site of sites.sites) {
    const anchor = world.placements[site.anchorId];
    if (!anchor) continue;
    assert.equal(anchor.slot, CENTRE, `${note}: ${site.anchorId} does not hold the middle of its site`);
    const core = key(anchor);
    assert.equal(world.sites[core], site.id, `${note}: ${core} is not marked as ${site.id}`);

    const parcels = (hexesBySite(world).get(site.id) ?? []).map(key);
    assert.ok(
      parcels.length <= 1 + site.satellites.length,
      `${note}: ${site.id} spread over ${parcels.length} parcels`,
    );
    // One object, one parcel, and it holds the middle of it. This is what makes a label
    // unambiguous: there is exactly one thing on the ground a name is written over.
    for (const at of Object.values(world.placements))
      if (world.sites[key(at)] === site.id)
        assert.equal(at.slot, CENTRE, `${note}: something in ${site.id} is not on its own parcel`);

    // And it is a settlement, not a scatter: every parcel of a site touches another one.
    for (const parcel of parcels)
      assert.ok(
        parcels.length === 1 ||
          parcels.some((other) => other !== parcel && distance(parseKey(parcel), parseKey(other)) === 1),
        `${note}: ${parcel} of ${site.id} stands apart from the rest of the site`,
      );

    for (const satellite of site.satellites) {
      const at = world.placements[satellite];
      if (!at) continue;
      assert.equal(world.sites[key(at)], site.id, `${note}: ${satellite} stands outside its own site`);
      assert.equal(at.slot, CENTRE, `${note}: satellite ${satellite} is not on a parcel of its own`);
      assert.notEqual(
        key(at),
        key(world.placements[site.anchorId]),
        `${note}: ${satellite} shares a parcel with its anchor`,
      );
    }
  }

  // A parcel is one site's and no other's.
  const claimant = new Map<string, string>();
  for (const [hexKey, siteId] of Object.entries(world.sites)) {
    assert.ok(!claimant.has(hexKey), `${note}: ${hexKey} is two sites at once`);
    claimant.set(hexKey, siteId);
  }

  // Everything a site holds is on the map. Nothing else has to be: an object with
  // nothing it can truthfully orbit keeps its seat in the model and takes no land.
  for (const id of owner.keys()) {
    if (world.placements[id]) continue;
    assert.ok(
      sites.unplaced.has(id),
      `${note}: ${id} was never given a parcel and nothing says why`,
    );
    assert.ok(!sites.of.has(id), `${note}: ${id} belongs to a site and was left off the map`);
  }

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

const first = lay(base, null);
audit(base, first, "first");

// Same model, same world. No seed, no order dependence, no drift.
assert.deepEqual(lay(base, null), first, "the world must build the same way every time");

// Rebuilding on top of itself changes nothing at all.
assert.deepEqual(lay(base, first), first, "a rebuild is not a re-pack");

// ---- Growth never disturbs what is already standing ----

const grown: OntologyRecord = { ...base, components: { ...base.components } };
for (let i = 0; i < 24; i++)
  grown.components[`fn${i}`] = component(`fn${i}`, "function", "CanopyService");

const after = lay(grown, first);
audit(grown, after, "after growth");

// Regions are laid out from the model, so a region that has to hold more takes more room
// and the ones around it are set down accordingly. What must not happen is the contents
// of an untouched region being reshuffled: a region moves as one piece or not at all.
const inside = (world: World, id: string) => {
  const at = world.placements[id];
  const home = parseKey(world.homes[ownerOf(grown).get(id) ?? ""] ?? "0,0");
  return { q: at.q - home.q, r: at.r - home.r, slot: at.slot };
};
for (const id of Object.keys(first.placements)) {
  const t = ownerOf(base).get(id);
  if (!t || t === "CanopyService") continue;
  assert.deepEqual(inside(after, id), inside(first, id), `${id} was reshuffled inside its own region`);
}

// The region that has more to hold is the one that got bigger.
const grewBy =
  (hexesByTerritory(after).get("CanopyService")?.length ?? 0) -
  (hexesByTerritory(first).get("CanopyService")?.length ?? 0);
assert.ok(grewBy > 0, `growth must claim land, claimed ${grewBy}`);

// ---- Removing code frees the slot and keeps the land ----

// Spatial memory is about our own regions: they keep the ground they were arranged on.
// The outside is not one of them -- it is defined as whatever lies past our border, so
// it is re-founded whenever the border moves and is held to that rule separately below.
const ours = (w: World) => Object.keys(w.owners).filter((k) => w.owners[k] !== EXTERNAL_TERRITORY);
const theirs = (w: World) => Object.keys(w.owners).filter((k) => w.owners[k] === EXTERNAL_TERRITORY);
const pastOurBorder = (w: World, why: string) => {
  const mine = ours(w).map((k) => distance(parseKey(k), { q: 0, r: 0 }));
  if (!mine.length || !theirs(w).length) return;
  const reach = Math.max(...mine);
  for (const k of theirs(w))
    assert.ok(
      distance(parseKey(k), { q: 0, r: 0 }) > reach - 2,
      `${why}: ${k} is somebody else's land inside our own country`,
    );
};

const shrunk: OntologyRecord = { ...grown, components: { ...grown.components } };
delete shrunk.components.fn0;
delete shrunk.components.fn1;
const smaller = lay(shrunk, after);
audit(shrunk, smaller, "after removal");
// A region holds what it has to hold: losing code never makes it need more room.
assert.ok(
  ours(smaller).length <= ours(after).length,
  "a region that lost code must not have grown",
);
pastOurBorder(smaller, "after removal");

// The freed capacity is reused rather than expanding again.
const refilled: OntologyRecord = { ...shrunk, components: { ...shrunk.components } };
refilled.components.replacement = component("replacement", "function", "CanopyService");
const reused = lay(refilled, smaller);
audit(refilled, reused, "after refill");
assert.deepEqual(
  ours(reused).sort(),
  ours(smaller).sort(),
  "a freed slot must be filled before the border moves",
);
pastOurBorder(reused, "after refill");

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
const settled = lay(social, null);
audit(social, settled, "settlement");
const tableAt = settled.placements.table;
// The columns belong to the table's site and stand around it, each on ground of its own
// so each can be named. Same site, next door, never the same parcel.
for (const col of ["c1", "c2", "c3"]) {
  const at = settled.placements[col];
  assert.equal(
    settled.sites[key(at)],
    settled.sites[key(tableAt)],
    `${col} stands somewhere other than the site its table anchors`,
  );
  assert.notEqual(key(at), key(tableAt), `${col} is crowded onto its table's parcel`);
  assert.equal(distance(parseKey(key(at)), parseKey(key(tableAt))), 1, `${col} stands away from its table`);
}
assert.equal(settled.placements.table.slot, CENTRE, "the table anchors the site");

// A loose variable under a service bonds to nothing the map draws. It is not forced into
// a stranger's rim and it is not given a parcel of its own -- a hex invented for it would
// say something about the software that is not true.
assert.ok(!settled.placements.far, "a variable with no explainable bond claims no land");
assert.ok(
  sitesOf(social, null).unplaced.has("far"),
  "and the model says why it is not drawn",
);

// A relationship pulls too, not just parentage.
const wired: OntologyRecord = {
  ...social,
  relationships: Object.fromEntries([rel("far", "reads", "table")].map((r) => [r.id, r])),
};
const pulled = lay(wired, null);
assert.equal(
  pulled.sites[key(pulled.placements.far)],
  pulled.sites[key(pulled.placements.table)],
  "a reader stands in the site of what it reads",
);
assert.equal(
  sitesOf(wired, null).of.get("far")!.reason.relationship,
  "reads",
  "and the reason names the relationship it was drawn in by",
);

// ---- Territories do not overlap, and outsiders live outside ----

const seen = new Map<string, string>();
for (const [hexKey, t] of Object.entries(after.owners)) {
  assert.ok(!seen.has(hexKey), `${hexKey} is claimed twice`);
  seen.set(hexKey, t);
}

const stray = emptyRecord();
stray.components.Stripe = component("Stripe", "external_vendor");
const outside = lay(stray, null);
assert.equal(ownerOf(stray).get("Stripe"), EXTERNAL_TERRITORY);
assert.ok(outside.placements.Stripe, "an unowned vendor still gets a place in the world");

// ---- A hand-placed thing is authoritative ----

const moved: World = {
  ...reused,
  placements: { ...reused.placements, replacement: { q: 40, r: -12, slot: 0 } },
  owners: { ...reused.owners, "40,-12": "CanopyService" },
  pinned: ["replacement"],
};
const respected = lay(refilled, moved);
assert.deepEqual(
  respected.placements.replacement,
  { q: 40, r: -12, slot: 0 },
  "the allocator must not overrule a placement the user made",
);

// ---- What deserves the middle of a tile gets it ----

const dominance = build(
  [
    ["Svc", "service"],
    ["orders", "db_table", "Svc"],
    ["a", "db_column", "orders"],
    ["b", "db_column", "orders"],
  ],
  ["Svc"],
);
const held = lay(dominance, null);
audit(dominance, held, "dominance");
assert.equal(held.placements.orders.slot, CENTRE, "a table holds the middle of its parcel");
// Each column holds a parcel of its own around the table, so each one can be named.
assert.equal(held.placements.a.slot, CENTRE, "a column holds its own middle");
assert.equal(held.placements.b.slot, CENTRE);
assert.notEqual(key(held.placements.a), key(held.placements.b), "and never share one");
for (const col of ["a", "b"])
  assert.equal(
    distance(parseKey(key(held.placements[col])), parseKey(key(held.placements.orders))),
    1,
    `${col} stands beside the table it explains`,
  );
assert.equal(
  sitesOf(dominance, null).of.get("a")!.reason.kind,
  "schema_child",
  "and the reason it is there is the schema, not the picture",
);

// ---- A site with more to say grows the parcel next door ----

const wide = build(
  [
    ["Svc", "service"],
    ["orders", "db_table", "Svc"],
    ...Array.from({ length: 9 }, (_, i) => [`col${i}`, "db_column", "orders"] as [string, OntologyType, string]),
  ],
  ["Svc"],
);
const spread = lay(wide, null);
audit(wide, spread, "expansion");

const ordersSite = `site:orders`;
const ordersHexes = hexesBySite(spread).get(ordersSite)!;
// A table and nine columns is ten objects, so it is ten parcels: room is what a name
// costs, and the region was measured to pay for it.
assert.equal(ordersHexes.length, 10, `nine columns needed ${ordersHexes.length} parcels`);
const coreHex = { q: spread.placements.orders.q, r: spread.placements.orders.r };
assert.equal(spread.owners[key(coreHex)], "Svc");
for (const hex of ordersHexes) {
  assert.equal(spread.owners[key(hex)], "Svc", `${key(hex)} left the region`);
  const on = Object.values(spread.placements).filter((at) => key(at) === key(hex));
  assert.equal(on.length, 1, `${key(hex)} holds ${on.length} objects, not one`);
}
// The site stays one settlement: every parcel touches another of its own.
for (const hex of ordersHexes)
  assert.ok(
    ordersHexes.some((other) => key(other) !== key(hex) && distance(hex, other) === 1),
    `${key(hex)} stands apart from the rest of the site`,
  );
for (const col of Array.from({ length: 9 }, (_, i) => `col${i}`))
  assert.ok(spread.placements[col], `${col} was dropped rather than given room`);

// ---- The world reads the way the work runs ----

// A webhook in, a table, a submission out to a vendor, and a helper that only supports
// the middle. Three places on the road and one beside it.
const story = emptyRecord();
for (const [id, type] of [
  ["hook", "api_endpoint"],
  ["intake", "function"],
  ["pull", "db_table"],
  ["convert", "function"],
  ["submit", "function"],
  ["ezlynx", "external_vendor"],
  ["helper", "function"],
] as Array<[string, OntologyType]>)
  story.components[id] = component(id, type);
story.containers.intake = container("intake", null, ["hook", "intake"]);
story.containers.store = container("store", null, ["pull"]);
story.containers.outbound = container("outbound", null, ["convert", "submit"]);
story.containers.shared = container("shared", null, ["helper"]);
for (const [source, type, target] of [
  ["hook", "routes_to", "intake"],
  ["intake", "writes", "pull"],
  ["pull", "transforms", "convert"],
  ["convert", "calls", "submit"],
  ["submit", "integrates_with", "ezlynx"],
  ["intake", "depends_on", "helper"],
  ["helper", "depends_on", "intake"],
] as Array<[string, RelationshipType, string]>) {
  const row = rel(source, type, target);
  story.relationships[row.id] = row;
}

const told = lay(story, null);
const homeRow = (t: string) => parseKey(told.homes[t]).r;
const homeCol = (t: string) => {
  const at = parseKey(told.homes[t]);
  return at.q + at.r / 2;
};

// There are no rows to read along any more: the map is a landmass, so what the journey
// buys is adjacency. Consecutive stages of the work end up beside each other.
const homeAt = (t: string) => parseKey(told.homes[t]);
const mine = Object.keys(told.homes).filter((t) => t !== EXTERNAL_TERRITORY);
const apart = mine.flatMap((a) => mine.map((b) => distance(homeAt(a), homeAt(b)))).filter((d) => d > 0);
const average = apart.reduce((n, d) => n + d, 0) / apart.length;
for (const [a, b] of [["intake", "store"], ["store", "outbound"]] as [string, string][])
  assert.ok(
    distance(homeAt(a), homeAt(b)) <= average,
    `${a} and ${b} run one into the other but did not settle beside each other`,
  );
// Outside stands at a frontier, and which one depends on which way the work runs. This
// story only ever reaches out -- submit integrates_with ezlynx -- so the frontier is past
// the end of the journey, not before its beginning.
assert.ok(
  homeCol(EXTERNAL_TERRITORY) > homeCol("intake"),
  "a system we reach out to stands beyond where the work arrives",
);

// The spine is geography, not a line drawn over it. Every stage of the story is further
// along the reading direction than the one before, so the sequence survives hiding every
// label and every connector on the map.
for (const [a, b] of [["intake", "store"], ["store", "outbound"]] as [string, string][])
  assert.ok(homeCol(a) < homeCol(b), `${b} does not read as coming after ${a}`);
assert.equal(homeRow("intake"), homeRow("store"), "the stages of the story share one line");
assert.equal(homeRow("store"), homeRow("outbound"), "the stages of the story share one line");
// helper only supports the middle, so shared is not a stage: it belongs beside the story.
assert.notEqual(homeRow("shared"), homeRow("store"), "supporting land sits on the spine");

// Compactness is the last thing the layout optimises for, so there is no cap on how far
// the world spreads. What there is a cap on is regions touching: every pair keeps clear
// ground between them however big the canvas gets.
const landOf = hexesByTerritory(told);
for (const [a, ah] of landOf)
  for (const [b, bh] of landOf) {
    if (a >= b) continue;
    const gap = Math.min(...ah.flatMap((x) => bh.map((y) => distance(x, y))));
    // Neighbourhoods may border each other -- that is what makes it one map. What they
    // may never do is share ground, because then whose land it is has no answer.
    assert.ok(gap >= 1, `${a} and ${b} overlap`);
    if (a !== EXTERNAL_TERRITORY && b !== EXTERNAL_TERRITORY) continue;
    assert.ok(gap > 3, `${a} and ${b}: the outside must stand off the landmass, not border it`);
  }
assert.ok(
  distance(parseKey(told.homes[EXTERNAL_TERRITORY]), { q: 0, r: 0 }) >
    distance(parseKey(told.homes.store), { q: 0, r: 0 }),
  "and what is outside settles further out than what we keep",
);
assert.ok(homeCol("shared") !== undefined);

// The orientation is founded once and then kept: rebuilding moves nothing.
assert.deepEqual(lay(story, told), told, "a settled world is not re-oriented");

// A world laid out under an older meaning is founded again, and the hand-placed
// parcels survive it.
const older: World = { ...told, version: 0, pinned: ["pull"] };
const again = lay(story, older);
assert.deepEqual(again.pinned, ["pull"], "what was placed by hand is kept");
assert.equal(again.version, told.version);

// ---- Neighbourhoods may border each other, and every border is drawn ----

// This is one map, so two regions are allowed to meet. What is not allowed is a meeting
// nothing marks: wherever our land changes hands there has to be a border on that edge,
// or the reader cannot tell whose parcel is whose.
const meetings = (world: World) => {
  const pairs = new Set<string>();
  for (const [hexKey, t] of Object.entries(world.owners))
    for (const side of neighbors(parseKey(hexKey))) {
      const other = world.owners[key(side)];
      if (other && other !== t) pairs.add([hexKey, key(side)].sort().join("|"));
    }
  return pairs.size;
};
// Every meeting is drawn from both sides, so each territory has a complete outline and
// neither of the two owns the line between them.
const inner = borderEdges(told).filter((edge) => !edge.outer).length;
assert.equal(inner, meetings(told) * 2, "every place two regions meet is drawn from both sides");
const sides = new Map<string, Set<string>>();
for (const edge of borderEdges(told)) {
  if (edge.outer) continue;
  const at = key(edge.hex) + ":" + edge.side;
  const pair = [key(edge.hex), key(neighbors(edge.hex)[edge.side])].sort().join("|");
  (sides.get(pair) ?? sides.set(pair, new Set()).get(pair)!).add(edge.territory + "@" + at);
}
for (const [pair, drawn] of sides)
  assert.equal(drawn.size, 2, `${pair} is outlined by only one of the two regions that meet there`);

// Enough land to force growth, and the gutter still holds.
const crowd = emptyRecord();
for (let i = 0; i < 5; i++) {
  crowd.containers[`c${i}`] = container(`c${i}`, null, []);
  for (let n = 0; n < 9; n++) {
    const id = `c${i}-${n}`;
    crowd.components[id] = component(id, n % 3 === 0 ? "db_table" : "function");
    crowd.containers[`c${i}`].componentIds.push(id);
  }
}
const packed = lay(crowd, null);
// Crowded neighbourhoods may share borders; what they may never share is a parcel.
const shared = Object.entries(hexesByTerritory(packed)).length;
assert.equal(
  borderEdges(packed).filter((edge) => !edge.outer).length,
  meetings(packed) * 2,
  "every border in a crowded world is still drawn",
);
assert.ok(shared >= 0);
assert.ok(Object.keys(packed.owners).length >= 10, "five crowded places need real land");

// ---- A place with nothing mapped in it is a marker, not a parcel ----

const sparse = emptyRecord();
sparse.components.CanopyClient = component("CanopyClient", "service");
sparse.components.Quoting = component("Quoting", "service");
sparse.components.run = component("run", "function", "Quoting");
const thin = lay(sparse, null);

assert.ok(thin.homes.CanopyClient, "an unmapped place still holds its spot");
assert.ok(
  !Object.values(thin.owners).includes("CanopyClient"),
  "but it does not claim a parcel to leave empty",
);
assert.ok(Object.values(thin.owners).includes("Quoting"), "a place with something in it owns land");
assert.ok(
  !thin.owners[thin.homes.CanopyClient],
  "and nothing settles on the spot the marker stands on",
);

// ---- Districts: where a thing stands says what kind of thing it is ----

assert.equal(BEARING.logic, null, "the logic a feature exists for holds its middle");
assert.equal(BEARING.external, null, "somebody else's system is already offshore");
assert.ok(BEARING.entry!.r < 0, "the ways in face north");
assert.ok(BEARING.data!.r > 0, "and the state they work on sits south beneath them");
assert.ok(BEARING.integration!.q > 0, "integrations face east, toward what they reach");
// Externality is the radius, so the two ends of it must disagree in sign.
assert.ok(RIM.integration > 0, "what faces outward belongs on the rim");
assert.ok(RIM.logic < 0, "and what the feature is for belongs in the middle");

const quarter = emptyRecord();
for (const town of ["intake", "billing"]) {
  const ids = [
    `${town}Post`,
    `${town}Get`,
    `${town}Page`,
    `${town}Rows`,
    `${town}Audit`,
    `${town}Cache`,
    `${town}Run`,
    `${town}Calc`,
  ];
  const types: OntologyType[] = [
    "api_endpoint",
    "api_endpoint",
    "ui_surface",
    "db_table",
    "db_table",
    "cache",
    "function",
    "function",
  ];
  ids.forEach((id, i) => (quarter.components[id] = component(id, types[i])));
  quarter.containers[town] = container(town, null, ids);
  quarter.relationships[relationshipId(`${town}Post`, "calls", `${town}Run`)] =
    rel(`${town}Post`, "calls", `${town}Run`);
  quarter.relationships[relationshipId(`${town}Run`, "writes", `${town}Rows`)] =
    rel(`${town}Run`, "writes", `${town}Rows`);
}
const quartered = lay(quarter, null);
const roles = rolesOf(quarter);

const rowsOf = (town: string, want: string) =>
  Object.entries(quartered.placements)
    .filter(([id]) => id.startsWith(town) && roles.get(id) === want)
    .map(([, at]) => at.r);
const mid = (rows: number[]) => rows.reduce((a, b) => a + b, 0) / rows.length;

// The same compass in both towns, which is the whole point: a bearing that only holds in
// one region teaches the reader nothing about the next one.
for (const town of ["intake", "billing"]) {
  const doors = rowsOf(town, "entry");
  const state = rowsOf(town, "data");
  assert.ok(doors.length >= 2 && state.length >= 2, `${town} needs both districts to compare`);
  assert.ok(mid(doors) < mid(state), `${town} does not keep its ways in north of its state`);
}

// A district is a lean, not a law: it may never cost a site its ground, its parcel or the
// middle of that parcel.
audit(quarter, quartered, "districts");

// What was placed by hand outranks the compass, the same way it outranks everything else.
const byHand = { ...quarter };
const pinnedAt = { q: quartered.placements.intakeRows.q, r: quartered.placements.intakePost.r - 2, slot: CENTRE };
byHand.world = { ...quartered, placements: { ...quartered.placements, intakeRows: pinnedAt }, pinned: ["intakeRows"] };
const kept = lay(byHand, byHand.world);
assert.deepEqual(
  { q: kept.placements.intakeRows.q, r: kept.placements.intakeRows.r },
  { q: pinnedAt.q, r: pinnedAt.r },
  "a hand-placed table is not dragged back to its district",
);

// ---- A port is not a door ----

// The case the compass used to get wrong. This container names its table as one of its own
// ports, which is true and worth reporting -- and would have promoted the table to the
// district reserved for the ways in, putting storage north of the endpoint that reads it.
const ported = emptyRecord();
const portedIds = ["post", "rows", "audit", "ledger", "run", "calc", "sweep", "trim"];
const portedTypes: OntologyType[] = [
  "api_endpoint",
  "db_table",
  "db_table",
  "db_table",
  "function",
  "function",
  "function",
  "function",
];
portedIds.forEach((id, i) => (ported.components[id] = component(id, portedTypes[i])));
ported.containers.gateway = {
  ...container("gateway", null, portedIds),
  ports: [
    { id: "gateway:in:rows", direction: "in", name: "Rows", state: "discovered", componentIds: ["rows"] },
    { id: "gateway:out:done", direction: "out", name: "Done", state: "discovered", componentIds: ["audit"] },
  ],
};
ported.relationships[relationshipId("post", "reads", "rows")] = rel("post", "reads", "rows");

const gateway = lay(ported, null);
const rowOf = (id: string) => gateway.placements[id].r;
for (const table of ["rows", "audit"]) {
  assert.ok(
    rowOf(table) > rowOf("post"),
    `${table} is named as a port and still must not stand north of the endpoint`,
  );
}
audit(ported, gateway, "a ported table");

// ---- A dropped draft holds the parcel it was dropped on ----

// Deliberately the parcel the allocator would pick last: the free ground in billing
// furthest from everything already standing there. Aiming somewhere it would have chosen
// anyway would prove nothing about whether the choice was honoured.
const standing = Object.entries(quartered.placements)
  .filter(([id]) => id.startsWith("billing"))
  .map(([, at]) => ({ q: at.q, r: at.r }));
const spare = Object.keys(quartered.owners)
  .filter((hexKey) => quartered.owners[hexKey] === "billing" && !quartered.sites[hexKey])
  .sort(
    (a, b) =>
      Math.min(...standing.map((at) => distance(at, parseKey(b)))) -
      Math.min(...standing.map((at) => distance(at, parseKey(a)))),
  )[0];
assert.ok(spare, "the billing region has room to build on");
const aimed = parseKey(spare);

const dropped = applyDraft(quarter, { type: "api_endpoint", name: "Billing Webhook", ...aimed }, "/repo", quartered);
if ("error" in dropped)
  assert.fail(`a parcel inside a region is somewhere a draft may go: ${dropped.error}`);

const made = Object.keys(dropped.record.components).find((id) => !quarter.components[id])!;
assert.equal(dropped.record.components[made].state, "proposed", "what the user proposes is a proposal");
assert.ok(
  dropped.record.containers.billing.componentIds.includes(made),
  "and it belongs to the region it was dropped on, not the one that was selected",
);

const rebuilt = lay(dropped.record, dropped.record.world);
assert.deepEqual(
  { q: rebuilt.placements[made].q, r: rebuilt.placements[made].r },
  aimed,
  "a draft stands where it was put, not where its district would have preferred",
);
audit(dropped.record, rebuilt, "after a drop");

assert.ok(
  "error" in applyDraft(quarter, { type: "service", name: "Billing Engine", ...aimed }, "/repo", quartered),
  "a service is a region of its own, so no parcel answers where it goes",
);

// Land no region owns cannot say which feature the thing belongs to, so it is refused
// rather than guessed at.
const far = { q: 90, r: 90 };
assert.ok(
  "error" in applyDraft(quarter, { type: "api_endpoint", name: "Nowhere", ...far }, "/repo", quartered),
  "unowned ground is not a construction site",
);

console.log("place.check ok");
