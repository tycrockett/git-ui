// npx esbuild src/services/world/scope.check.ts --bundle --platform=node --outfile=/tmp/scope.cjs && node /tmp/scope.cjs
import assert from "node:assert/strict";
import { ownerOf, territories } from "./place";
import { journeyOf } from "./journey";
import { FLOW_BUDGET, asRecord, bandsOf, flowBands } from "./scope";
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

assert.ok(
  bands.some((b) => b.scope === "internal"),
  "internal runs are still in the model",
);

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

// ---- Selection is one hop, and it is directed ----

// A node with something feeding it and two things it feeds. Picking it should answer
// exactly that and stop.
const chain = build(
  [
    component("door", "api_endpoint"),
    component("middle", "function"),
    component("store", "db_table"),
    component("notify", "function"),
    component("far", "function"),
    component("aside", "function"),
    component("config", "config"),
  ],
  [
    container("In", ["door"]),
    container("Mid", ["middle"]),
    container("Out", ["store", "notify"]),
    container("Far", ["far"]),
    container("Side", ["aside"]),
    container("Cfg", ["config"]),
  ],
  [
    rel("door", "calls", "middle"),
    rel("middle", "writes", "store"),
    rel("middle", "calls", "notify"),
    rel("notify", "calls", "far"),
    rel("door", "calls", "aside"),
    rel("middle", "reads", "config"),
  ],
);
const chainBands = bandsFor(chain);
const one = { up: 1, down: 1 };
const around = flowBands(chainBands, {
  anchors: new Set(["middle"]),
  traceSteps: null,
  depth: one,
});
const ids = new Set(around.map((b) => b.rel.id));

assert.equal(around.length, 4, "one hop is what feeds it and what it feeds, and no more");
assert.ok(ids.has(relationshipId("door", "calls", "middle")), "its predecessor is revealed");
assert.ok(ids.has(relationshipId("middle", "writes", "store")), "its successors are revealed");
assert.ok(ids.has(relationshipId("middle", "calls", "notify")));
// This is the spaghetti: notify -> far is two hops away, and door -> aside never touches
// the selection at all. Neither may appear on the strength of a click.
assert.ok(!ids.has(relationshipId("notify", "calls", "far")), "two hops is not one hop");
assert.ok(!ids.has(relationshipId("door", "calls", "aside")), "a sibling of a neighbour is not flow");

const wayOf = (id: string) => around.find((b) => b.rel.id === id)!.way;
assert.equal(wayOf(relationshipId("door", "calls", "middle")), "in", "what feeds it comes in");
assert.equal(wayOf(relationshipId("middle", "writes", "store")), "out", "what it feeds goes out");
// A read is declared from the reader and the data comes back the other way, so it is
// something feeding this node, not something it feeds. Drawing it "out" pointed every
// dependency and every lookup on the map backwards.
assert.equal(
  wayOf(relationshipId("middle", "reads", "config")),
  "in",
  "a read is declared outward and travels inward",
);
assert.ok(around.every((b) => b.reach === "direct"), "every run at one hop is direct");
assert.ok(around.every((b) => b.members.length === 1), "revealed runs are exact, never bundled");
assert.ok(
  around.every((b) => b.rel.source === "middle" || b.rel.target === "middle"),
  "every visible run has the selection on one of its ends",
);

// Asking for depth brings the next hop, and it arrives marked as context so it can never
// be drawn like the thing that was actually clicked.
const deeper = flowBands(chainBands, {
  anchors: new Set(["middle"]),
  traceSteps: null,
  depth: { up: 1, down: 2 },
});
// Depth follows the work too: what config reads from is upstream of middle, never
// downstream of it, however the two lines happen to be written.
assert.ok(
  !deeper.some((b) => b.rel.source === "config" || b.rel.target === "config" ? b.way === "out" : false),
  "asking downstream must not walk back up a read",
);
const far = deeper.find((b) => b.rel.id === relationshipId("notify", "calls", "far"));
assert.ok(far, "asking downstream reaches the next hop");
assert.equal(far!.reach, "context", "and it is context, not a direct run");
assert.equal(far!.way, "out", "travelling the way it was reached");
assert.equal(
  deeper.filter((b) => b.reach === "direct").length,
  4,
  "the direct runs are unchanged by asking for more",
);
assert.ok(
  !deeper.some((b) => b.rel.id === relationshipId("door", "calls", "aside")),
  "depth downstream does not open upstream",
);

assert.equal(
  flowBands(chainBands, { anchors: new Set(), traceSteps: null, depth: one }).length,
  0,
  "nothing picked reveals nothing",
);

// Trace is the other question, and it is answered from the trace's own steps.
const traced = flowBands(chainBands, {
  anchors: new Set(),
  traceSteps: new Map([["middle", 0], ["store", 1]]),
  depth: one,
});
assert.equal(traced.length, 1, "a trace shows the runs between its own steps");
assert.equal(traced[0].rel.id, relationshipId("middle", "writes", "store"));

// A star cannot flood the map however many runs it has.
const star = build(
  [component("hub", "function"), ...Array.from({ length: 80 }, (_, i) => component(`leaf${i}`, "db_table"))],
  [
    container("Hub", ["hub"]),
    ...Array.from({ length: 80 }, (_, i) => container(`Leaf${i}`, [`leaf${i}`])),
  ],
  Array.from({ length: 80 }, (_, i) => rel("hub", "writes", `leaf${i}`)),
);
assert.equal(
  flowBands(bandsFor(star), { anchors: new Set(["hub"]), traceSteps: null, depth: one }).length,
  FLOW_BUDGET,
  "past the budget an explanation is a mesh, so it stops",
);

// ---- What the router is handed ----

assert.deepEqual(
  Object.keys(asRecord(base, around)).sort(),
  Object.keys(base).sort(),
  "the routed record is the same shape, only thinner",
);
assert.equal(
  Object.keys(asRecord(chain, around).relationships).length,
  around.length,
  "the router sees exactly the visible representatives",
);

console.log("scope.check ok");
