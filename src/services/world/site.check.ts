// npx esbuild src/services/world/site.check.ts --bundle --platform=node --outfile=/tmp/site.cjs && node /tmp/site.cjs
import assert from "node:assert/strict";
import { CENTRE } from "./capacity";
import { ownerOf } from "./place";
import { ROLE_PRIOR, SITE_CAPACITY, formSites } from "./site";
import { emptyWorld, type World } from "./types";
import {
  ONTOLOGY_TYPES,
  RELATIONSHIP_TYPES,
  emptyRecord,
  relationshipId,
  type Component,
  type Container,
  type OntologyRecord,
  type OntologyType,
  type RelationshipType,
  type SpatialRole,
} from "../ontology/types";

const component = (
  id: string,
  type: OntologyType,
  parentId: string | null = null,
  extra: Partial<Component> = {},
): Component => ({
  id,
  type,
  name: id,
  state: "discovered",
  parentId,
  codeReferences: [],
  metadata: {},
  sessionId: null,
  updatedAt: 0,
  ...extra,
});

const container = (id: string, componentIds: string[]): Container => ({
  id,
  name: id,
  parentId: null,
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

const form = (record: OntologyRecord, previous: World | null = null) =>
  formSites(record, ownerOf(record), previous);

function build(
  specs: Array<[string, OntologyType, string?, Partial<Component>?]>,
  members: string[],
  rels: Array<[string, RelationshipType, string]> = [],
): OntologyRecord {
  const record = emptyRecord();
  for (const [id, type, parent, extra] of specs)
    record.components[id] = component(id, type, parent ?? null, extra ?? {});
  record.containers.shop = container("shop", members);
  for (const [source, type, target] of rels) {
    const row = rel(source, type, target);
    record.relationships[row.id] = row;
  }
  return record;
}

// ---- Every type has a spatial role, and it is not the same axis as the type ----

for (const type of ONTOLOGY_TYPES)
  assert.ok(ROLE_PRIOR[type], `${type} has no spatial role`);
assert.equal(ROLE_PRIOR.db_table, "anchor", "a table is a place things gather around");
assert.equal(ROLE_PRIOR.db_column, "satellite", "a column is one of the things");
assert.equal(ROLE_PRIOR.external_vendor, "anchor");
assert.equal(ROLE_PRIOR.function, "either", "a function is either, and its use decides");

// ---- The shape of a site ----

const shop = build(
  [
    ["Svc", "service"],
    ["orders", "db_table", "Svc"],
    ["orders.status", "db_column", "orders"],
    ["orders.id", "db_column", "orders"],
    ["submit", "function", "Svc"],
    ["parseCode", "function", "Svc"],
  ],
  ["Svc"],
  [
    ["submit", "writes", "orders.status"],
    ["submit", "calls", "parseCode"],
  ],
);

const sites = form(shop);
const byId = new Map(sites.sites.map((s) => [s.id, s]));

// Deterministic: the same model forms the same sites, every time, with no seed and no
// order dependence. Everything else here rests on this.
assert.deepEqual(form(shop), sites, "site formation must be the same every time");

assert.ok(byId.has("site:orders"), "a table anchors a site");
assert.deepEqual(
  byId.get("site:orders")!.satellites.slice().sort(),
  ["orders.id", "orders.status"],
  "and its columns are what explain it",
);
assert.equal(byId.get("site:orders")!.anchorSource, "derived");

// Exactly one anchor per site, and it is the anchor the site is named for.
for (const site of sites.sites) {
  assert.equal(sites.of.get(site.anchorId)!.role, "anchor", `${site.id} has no anchor`);
  assert.equal(site.id, `site:${site.anchorId}`, "a site is named for its anchor");
  for (const satellite of site.satellites) {
    const membership = sites.of.get(satellite)!;
    assert.equal(membership.role, "satellite");
    assert.equal(membership.anchorId, site.anchorId);
    assert.notEqual(satellite, site.anchorId, "nothing orbits itself");
  }
}

// One object, one home. A function wired to two anchors is not drawn twice.
const homes = new Map<string, string>();
for (const site of sites.sites)
  for (const id of [site.anchorId, ...site.satellites]) {
    assert.ok(!homes.has(id), `${id} belongs to two sites`);
    homes.set(id, site.id);
  }

// ---- Every satellite is there for a reason that names something real ----

const links = new Set<string>([...RELATIONSHIP_TYPES, "parent_of", "child_of"]);
for (const site of sites.sites)
  for (const satellite of site.satellites) {
    const reason = sites.of.get(satellite)!.reason;
    assert.ok(links.has(reason.relationship!), `${satellite} is here for "${reason.relationship}"`);
    assert.ok(reason.targetId, `${satellite} has a reason pointing at nothing`);
    assert.ok(reason.summary.length > 0, `${satellite} has no explanation`);
    // The reason has to be checkable against the model, not just plausible prose.
    if (reason.relationship === "child_of")
      assert.equal(shop.components[satellite].parentId, reason.targetId);
    else if (reason.relationship === "parent_of")
      assert.equal(shop.components[reason.targetId!].parentId, satellite);
    else
      assert.ok(
        shop.relationships[relationshipId(satellite, reason.relationship!, reason.targetId!)] ||
          shop.relationships[relationshipId(reason.targetId!, reason.relationship!, satellite)],
        `${satellite} claims a ${reason.relationship} that is not in the model`,
      );
  }

assert.equal(sites.of.get("orders.status")!.reason.kind, "schema_child");
assert.equal(sites.of.get("orders.status")!.reason.targetId, "orders");

// ---- A place never becomes a detail of another place ----

const twoTables = build(
  [
    ["Svc", "service"],
    ["orders", "db_table", "Svc"],
    ["invoices", "db_table", "Svc"],
  ],
  ["Svc"],
  [["orders", "writes", "invoices"]],
);
const tables = form(twoTables);
assert.equal(tables.sites.length, 2, "two tables are two places, however they are wired");
for (const id of ["orders", "invoices"])
  assert.equal(tables.of.get(id)!.role, "anchor", `${id} was made a detail of the other table`);

// ---- A column or a local never anchors, unless the ontology says outright that it is
// a first-class concept here ----

const stray = build(
  [
    ["Svc", "service"],
    ["loose", "variable", "Svc"],
    ["orphanColumn", "db_column", "Svc"],
  ],
  ["Svc"],
);
const strays = form(stray);
assert.equal(strays.sites.length, 0, "a bare column and a bare local are not places");
for (const id of ["loose", "orphanColumn"]) {
  assert.ok(strays.unplaced.has(id), `${id} should not be drawn at all`);
  assert.ok(strays.unplaced.get(id)!.length > 0, "and the model should say why");
  assert.ok(!strays.of.has(id), `${id} was given a site anyway`);
}

const promoted = build(
  [
    ["Svc", "service"],
    ["tenant_id", "db_column", "Svc", { spatialRole: "anchor" as SpatialRole }],
  ],
  ["Svc"],
);
const lifted = form(promoted);
assert.deepEqual(
  lifted.sites.map((s) => s.anchorId),
  ["tenant_id"],
  "an explicit nomination is the one way a column becomes a place",
);
assert.equal(lifted.sites[0].anchorSource, "ai");

// ---- An object with nothing it can truthfully orbit stands alone ----

// parseCode is called by submit, so it is a satellite. Nothing calls lonely.
const alone = build(
  [
    ["Svc", "service"],
    ["lonely", "function", "Svc"],
  ],
  ["Svc"],
);
const soloSites = form(alone);
assert.deepEqual(soloSites.sites.map((s) => s.anchorId), ["lonely"]);
assert.deepEqual(soloSites.sites[0].satellites, [], "a single-object site has an empty rim");
assert.equal(soloSites.of.get("lonely")!.reason.kind, "sole");
// Never forced into a stranger's rim just because there was room on it.
const roomy = build(
  [
    ["Svc", "service"],
    ["orders", "db_table", "Svc"],
    ["unrelated", "function", "Svc"],
  ],
  ["Svc"],
);
const kept = form(roomy);
assert.equal(kept.sites.length, 2, "an empty rim place is not a reason to invent a bond");
assert.equal(kept.of.get("unrelated")!.role, "anchor");

// ---- A site reaches through its satellites, but distance costs ----

// The vendor's payload is produced by the client that integrates with the vendor. It is
// two hops out and still belongs in the vendor's site, because ownership and production
// reach that far -- and the reason names the object it was drawn in by, not the anchor.
const vendor = build(
  [
    ["Svc", "service"],
    ["Canopy", "external_vendor", "Svc"],
    ["getPull", "function", "Svc"],
    ["PullPayload", "model", "Svc"],
  ],
  ["Svc"],
  [
    ["getPull", "integrates_with", "Canopy"],
    ["getPull", "produces", "PullPayload"],
  ],
);
const reached = form(vendor);
// The vendor stands outside our land, so it is not a candidate to gather our code
// around: the client anchors the site inside, and the payload it produces orbits it.
assert.deepEqual(
  reached.sites.map((s) => s.anchorId).sort(),
  ["Canopy", "getPull"],
  "the vendor and the client that reaches it are two places, on two sides of the edge",
);
assert.equal(reached.of.get("PullPayload")!.anchorId, "getPull");
assert.equal(
  reached.of.get("PullPayload")!.reason.targetId,
  "getPull",
  "and it says it was drawn in by the client that produces it",
);
assert.deepEqual(reached.sites.find((s) => s.anchorId === "Canopy")!.satellites, [], "our code is not the vendor's");

// A rule two things merely depend on is not swallowed by whichever of them was placed
// first: depends_on is the weakest tier and does not survive a hop.
const governed = build(
  [
    ["Svc", "service"],
    ["queue", "queue", "Svc"],
    ["runner", "function", "Svc"],
    ["gates", "business_rule", "Svc"],
    ["validator", "function", "Svc"],
  ],
  ["Svc"],
  [
    ["runner", "sends", "queue"],
    ["runner", "depends_on", "gates"],
    ["validator", "validates", "gates"],
  ],
);
const ruled = form(governed);
assert.deepEqual(
  ruled.sites.map((s) => s.anchorId).sort(),
  ["gates", "queue"],
  "the queue and the rule are two places",
);
assert.equal(ruled.of.get("runner")!.anchorId, "queue", "the runner stands where it sends");
assert.equal(ruled.of.get("validator")!.anchorId, "gates", "and the validator where it governs");

// ---- Precedence: what the user placed, then what was nominated, then what was derived ----

// A graph-shaped answer is not always the semantic one: the busiest node wins on edges
// alone, and the analysis may know the site is really about something quieter.
const contested = build(
  [
    ["Svc", "service"],
    ["getPull", "function", "Svc"],
    ["createPull", "function", "Svc"],
    ["PullPayload", "model", "Svc"],
    ["auth", "config", "Svc"],
  ],
  ["Svc"],
  [
    ["getPull", "produces", "PullPayload"],
    ["getPull", "calls", "createPull"],
    ["getPull", "reads", "auth"],
  ],
);

const derived = form(contested);
assert.equal(
  derived.of.get("getPull")!.source,
  "derived",
  "the busiest node wins on the evidence alone",
);
assert.equal(derived.of.get("getPull")!.role, "anchor");
assert.equal(derived.of.get("PullPayload")!.anchorId, "getPull");
assert.equal(derived.of.get("auth")!.anchorId, "getPull");

// A nomination moves the centre and says so, in the words it was given.
const nominated: OntologyRecord = {
  ...contested,
  components: {
    ...contested.components,
    PullPayload: component("PullPayload", "model", "Svc", {
      spatialRole: "anchor",
      anchorReason: "Everything here exists to build a pull payload.",
    }),
  },
};
const byAi = form(nominated);
assert.equal(byAi.of.get("PullPayload")!.source, "ai");
assert.equal(byAi.of.get("PullPayload")!.role, "anchor");
assert.equal(
  byAi.of.get("PullPayload")!.reason.summary,
  "Everything here exists to build a pull payload.",
  "the reason shown is the one the analysis gave",
);

// And the user's own hand outranks the analysis.
const placed: World = {
  ...emptyWorld(),
  pinned: ["createPull"],
  placements: { createPull: { q: 0, r: 0, slot: CENTRE } },
};
const byHand = form(nominated, placed);
assert.equal(byHand.of.get("createPull")!.source, "manual");
assert.equal(byHand.of.get("createPull")!.role, "anchor");
assert.equal(byHand.of.get("PullPayload")!.source, "ai", "a nomination still stands beside it");

// ---- A nomination naming something the map cannot draw is refused, not half-obeyed ----

const impossible = build(
  [["Svc", "service", undefined, { spatialRole: "anchor" as SpatialRole }], ["run", "function", "Svc"]],
  ["Svc"],
);
const refused = form(impossible);
assert.ok(refused.refused.has("Svc"), "land is a region, not a site");
assert.ok(!refused.of.has("Svc"));
assert.deepEqual(refused.sites.map((s) => s.anchorId), ["run"]);

// ---- A site holds what it can explain, and the tail is dropped on purpose ----

const huge = build(
  [
    ["Svc", "service"],
    ["orders", "db_table", "Svc"],
    ...Array.from(
      { length: SITE_CAPACITY + 4 },
      (_, i) => [`col${String(i).padStart(2, "0")}`, "db_column", "orders"] as [string, OntologyType, string],
    ),
  ],
  ["Svc"],
);
const capped = form(huge);
const ordersSite = capped.sites.find((s) => s.anchorId === "orders")!;
assert.equal(ordersSite.satellites.length, SITE_CAPACITY, "a site holds no more than it can");
assert.equal(capped.unplaced.size, 4, "and the rest are recorded rather than crammed");
for (const [, why] of capped.unplaced)
  assert.match(why, /orders/i, "with what they were left out of");
// Ranked, not arbitrary: the same four are dropped every time.
assert.deepEqual(form(huge).unplaced, capped.unplaced);

console.log("site.check ok");
