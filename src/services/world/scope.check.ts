// npx esbuild src/services/world/scope.check.ts --bundle --platform=node --outfile=/tmp/scope.cjs && node /tmp/scope.cjs
import assert from "node:assert/strict";
import { ownerOf, territories } from "./place";
import { journeyOf } from "./journey";
import { EDGE_BUDGET, asRecord, bandsOf, defaultRoads, detailBands } from "./scope";
import {
  emptyRecord,
  relationshipId,
  type Component,
  type Container,
  type OntologyRecord,
  type OntologyType,
  type Port,
  type RelationshipType,
} from "../ontology/types";

const component = (id: string, type: OntologyType, parentId: string | null = null): Component => ({
  id, type, name: id, state: "discovered", parentId,
  codeReferences: [], metadata: {}, sessionId: null, updatedAt: 0,
});

const container = (id: string, componentIds: string[], ports: Port[] = []): Container => ({
  id, name: id, parentId: null, componentIds, ports,
  state: "discovered", sessionId: null, updatedAt: 0,
});

const rel = (source: string, type: RelationshipType, target: string) => ({
  id: relationshipId(source, type, target),
  source, target, type, state: "discovered" as const, sessionId: null,
});

const build = (
  components: Component[],
  containers: Container[],
  rels: ReturnType<typeof rel>[],
): OntologyRecord => {
  const record = emptyRecord();
  for (const c of components) record.components[c.id] = c;
  for (const c of containers) record.containers[c.id] = c;
  for (const r of rels) record.relationships[r.id] = r;
  return record;
};

const bandsFor = (record: OntologyRecord) =>
  bandsOf(record, ownerOf(record), territories(record), journeyOf(record));

// ---- Scope classification ----

const base = build(
  [
    component("intake", "api_endpoint"),
    component("intakeLog", "db_table"),
    component("quote", "function"),
    component("quoteRow", "db_table"),
    component("EZLynx", "external_vendor"),
  ],
  [
    container("PullIntake", ["intake", "intakeLog"]),
    container("QuoteJob", ["quote", "quoteRow"]),
    container("Outside", ["EZLynx"]),
  ],
  [
    rel("intake", "writes", "intakeLog"),
    rel("intake", "calls", "quote"),
    rel("quote", "writes", "quoteRow"),
    rel("quote", "integrates_with", "EZLynx"),
  ],
);

const bands = bandsFor(base);
const scopeOf = (source: string, target: string) =>
  bands.find((b) => b.members.some((m) => m.source === source && m.target === target))?.scope;

assert.equal(scopeOf("intake", "intakeLog"), "internal", "same container is internal");
assert.equal(scopeOf("quote", "quoteRow"), "internal", "same container is internal");
assert.equal(scopeOf("intake", "quote"), "flow", "across containers is a flow");
assert.equal(scopeOf("quote", "EZLynx"), "boundary", "an external end is a boundary");

const roads = defaultRoads(bands);
// The resting map is the journey. Everything else exists and waits to be asked for.
assert.ok(
  roads.every((b) => b.spine),
  "only the journey is drawn at rest",
);
assert.ok(
  bands.some((b) => b.scope === "internal"),
  "internal runs are still in the model",
);
// The fix: a run inside one region can be the main road. intake writes intakeLog never
// leaves Pull Intake, and it is still how the work gets from the door to the log.
const inside = bands.find((b) => b.scope === "internal" && b.rel.target === "intakeLog")!;
assert.ok(inside.spine, "a forward run inside one region is on the journey");
assert.ok(roads.includes(inside), "and it is drawn at rest, not left as a hairline");

// ---- Aggregation ----

const many = build(
  [
    component("a1", "function"),
    component("a2", "api_endpoint"),
    component("a3", "function"),
    component("b1", "function"),
  ],
  [container("A", ["a1", "a2", "a3"]), container("B", ["b1"])],
  [rel("a1", "calls", "b1"), rel("a2", "calls", "b1"), rel("a3", "calls", "b1")],
);

const manyBands = bandsFor(many);
const flows = manyBands.filter((b) => b.scope === "flow");
assert.equal(flows.length, 1, "three runs between the same two territories are one band");
assert.equal(flows[0].members.length, 3, "the band keeps every member");
assert.equal(flows[0].from, "A");
assert.equal(flows[0].to, "B");

// Only a2 is reachable from an entry, so only its run is on the spine.
const manySpine = journeyOf(many).spine;
assert.equal(
  manyBands.filter((b) => b.scope === "flow")[0].members.filter((m) => manySpine.has(m.id)).length,
  1,
  "the fixture has exactly one spine member to prefer",
);
assert.ok(manySpine.has(flows[0].rel.id), "the representative is the spine member");
assert.equal(flows[0].rel.source, "a2", "the spine member is the one drawn");
assert.ok(flows[0].spine, "the band reads as spine because a member is");

// A declared door beats an arbitrary member when no member is on the spine.
const doored = build(
  [component("d1", "db_table"), component("d2", "db_table"), component("e1", "db_table")],
  [
    container("D", ["d1", "d2"], [
      { id: "D:out", direction: "out", name: "Out", state: "discovered", componentIds: ["d2"] },
    ]),
    container("E", ["e1"]),
  ],
  [rel("d1", "represents", "e1"), rel("d2", "represents", "e1")],
);
const dooredFlow = bandsFor(doored).filter((b) => b.scope === "flow");
assert.equal(dooredFlow.length, 1);
assert.equal(dooredFlow[0].rel.source, "d2", "the member leaving by a declared door is drawn");

// ---- Edge budget ----

const hub = build(
  [component("hub", "function"), ...Array.from({ length: 9 }, (_, i) => component(`leaf${i}`, "db_table"))],
  [
    container("Hub", ["hub"]),
    ...Array.from({ length: 9 }, (_, i) => container(`Leaf${i}`, [`leaf${i}`])),
  ],
  Array.from({ length: 9 }, (_, i) => rel("hub", "writes", `leaf${i}`)),
);

const hubBands = bandsFor(hub);
const hubFlows = hubBands.filter((b) => b.scope === "flow");
assert.equal(hubFlows.length, 9, "every pair is still a band: the model keeps all of them");
// Nothing here is on a journey -- no entry, so no spine -- so the resting map is bare.
assert.equal(defaultRoads(hubBands).length, 0, "a model with no journey draws no roads");

// With an entry the hub's runs become the journey, and the budget still caps the star.
const hubJourneyed = build(
  [component("hub", "api_endpoint"), ...Array.from({ length: 9 }, (_, i) => component(`leaf${i}`, "db_table"))],
  [
    container("Hub", ["hub"]),
    ...Array.from({ length: 9 }, (_, i) => container(`Leaf${i}`, [`leaf${i}`])),
  ],
  Array.from({ length: 9 }, (_, i) => rel("hub", "writes", `leaf${i}`)),
);
const jBands = bandsFor(hubJourneyed);
assert.equal(jBands.filter((b) => b.spine).length, 9, "every run carries the work forward");
const hubRoads = defaultRoads(jBands);
assert.equal(
  hubRoads.length,
  EDGE_BUDGET,
  `only ${EDGE_BUDGET} of nine leave the hub in the resting view`,
);

// ---- Selection reveals what the budget dropped ----

const dropped = jBands.filter((b) => b.spine).find((b) => !hubRoads.includes(b))!;
const revealed = detailBands(jBands, hubRoads, {
  selected: new Set([dropped.to]),
  traceSteps: null,
});
assert.ok(
  revealed.some((b) => b.rel.id === dropped.rel.id),
  "selecting the far container brings a dropped flow back",
);
assert.equal(
  detailBands(jBands, hubRoads, { selected: new Set(), traceSteps: null }).length,
  0,
  "nothing selected reveals nothing",
);
assert.ok(
  revealed.every((b) => b.members.length === 1),
  "revealed runs are exact, never bundled",
);

// A band already on the resting map is not routed twice.
const kept = hubRoads[0];
assert.ok(
  !detailBands(jBands, hubRoads, {
    selected: new Set([kept.to]),
    traceSteps: null,
  }).some((b) => b.rel.id === kept.rel.id),
  "a run already drawn is not added again by selection",
);

// ---- What the router is handed ----

assert.deepEqual(
  Object.keys(asRecord(base, roads)).sort(),
  Object.keys(base).sort(),
  "the routed record is the same shape, only thinner",
);
assert.equal(
  Object.keys(asRecord(base, roads).relationships).length,
  roads.length,
  "the router sees exactly the visible representatives",
);

console.log("scope.check ok");
