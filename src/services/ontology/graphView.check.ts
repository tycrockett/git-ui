// npx esbuild src/services/ontology/graphView.check.ts --bundle --platform=node --outfile=/tmp/gv.cjs && node /tmp/gv.cjs
import assert from "node:assert/strict";
import { buildView, drawsRelationship, hiddenInside, type ViewEdge } from "./graphView";
import {
  emptyRecord,
  relationshipId,
  type Component,
  type Container,
  type OntologyRecord,
  type OntologyType,
  type Port,
  type PortDirection,
  type Relationship,
  type RelationshipType,
} from "./types";

const port = (containerId: string, direction: PortDirection, name: string, componentIds: string[]): Port => ({
  id: `${containerId}:${direction}:${name}`,
  direction,
  name,
  state: "discovered",
  componentIds,
});

const container = (
  id: string,
  parentId: string | null,
  componentIds: string[],
  ports: Port[] = [],
): Container => ({
  id,
  name: id,
  parentId,
  componentIds,
  ports,
  state: "discovered",
  sessionId: null,
  updatedAt: 0,
});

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

const rel = (source: string, type: RelationshipType, target: string): Relationship => ({
  id: relationshipId(source, type, target),
  source,
  target,
  type,
  state: "discovered",
  sessionId: null,
});

const record: OntologyRecord = {
  ...emptyRecord(),
  containers: {
    quoting: container("quoting", null, []),
    intake: container("intake", "quoting", ["intake_fn"], [port("intake", "out", "quote-request", ["intake_fn"])]),
    submission: container(
      "submission",
      "quoting",
      ["worker", "submitquote", "carrier_quotes"],
      [
        port("submission", "in", "quote-request", ["worker"]),
        port("submission", "out", "quote-received", ["submitquote"]),
      ],
    ),
  },
  components: {
    intake_fn: component("intake_fn", "function"),
    worker: component("worker", "worker"),
    submitquote: component("submitquote", "function"),
    carrier_quotes: component("carrier_quotes", "db_table"),
    quote_id: component("quote_id", "db_column", "carrier_quotes"),
    feature_flag: component("feature_flag", "config"),
  },
  relationships: Object.fromEntries(
    [
      rel("intake_fn", "sends", "worker"),
      rel("worker", "calls", "submitquote"),
      rel("submitquote", "writes", "carrier_quotes"),
      rel("submitquote", "reads", "carrier_quotes"),
      rel("quote_id", "reads", "feature_flag"),
    ].map((r) => [r.id, r]),
  ),
};

const ids = (view: { nodes: { id: string }[] }) => view.nodes.map((n) => n.id).sort();
const edge = (edges: ViewEdge[], source: string, target: string) =>
  edges.find((e) => e.source === source && e.target === target);

// ---- nothing expanded: the domain speaks for everything under it ----

const top = buildView(record, []);
assert.deepEqual(ids(top), ["feature_flag", "quoting"], "a collapsed container hides its children");
// An interaction wholly inside the collapsed domain is internal detail, not a line.
assert.equal(edge(top.edges, "quoting", "quoting"), undefined);
// One that leaves it still leaves it, lifted to the outermost visible box.
assert.ok(edge(top.edges, "quoting", "feature_flag"));
assert.equal(edge(top.edges, "quoting", "feature_flag")!.sourceHandle, undefined, "quoting declares no ports, so the edge lands on the box");
assert.equal(hiddenInside(record, "quoting"), 2);
assert.equal(hiddenInside(record, "submission"), 3);

// ---- one level down: containers wired through their ports ----

const level1 = buildView(record, ["quoting"]);
assert.deepEqual(ids(level1), ["feature_flag", "intake", "quoting", "submission"]);
assert.equal(level1.nodes.find((n) => n.id === "intake")!.parentId, "quoting", "a visible child sits inside its parent box");
assert.equal(level1.nodes.find((n) => n.id === "quoting")!.expanded, true);
assert.equal(level1.nodes.find((n) => n.id === "feature_flag")!.unassigned, true);

const crossing = edge(level1.edges, "intake", "submission");
assert.ok(crossing, "a relationship between two collapsed containers becomes one container edge");
assert.equal(crossing!.sourceHandle, "intake:out:quote-request");
assert.equal(crossing!.targetHandle, "submission:in:quote-request");
assert.deepEqual(crossing!.types, ["sends"]);
// submission's three internal relationships stay inside it.
assert.equal(level1.edges.filter((e) => e.source === "submission" && e.target === "submission").length, 0);

// ---- opening one container leaves its sibling shut ----

const level2 = buildView(record, ["quoting", "submission"]);
assert.deepEqual(ids(level2), [
  "carrier_quotes",
  "feature_flag",
  "intake",
  "quote_id",
  "quoting",
  "submission",
  "submitquote",
  "worker",
]);
assert.equal(level2.nodes.find((n) => n.id === "worker")!.parentId, "submission");
assert.equal(level2.nodes.find((n) => n.id === "quote_id")!.parentId, "carrier_quotes", "at the deepest tier a column sits inside its table");
assert.equal(level2.nodes.find((n) => n.id === "carrier_quotes")!.expanded, true, "a landmark holding something drawn is a frame");
assert.equal(level2.nodes.find((n) => n.id === "intake_fn"), undefined, "intake is still collapsed");

// The crossing edge now has one collapsed end and one open one.
const half = edge(level2.edges, "intake", "worker");
assert.ok(half);
assert.equal(half!.sourceHandle, "intake:out:quote-request");
assert.equal(half!.targetHandle, undefined, "an open component is its own endpoint, ports are for boxes");

// Two typed relationships over one pair fold into a single line that says both.
const folded = edge(level2.edges, "submitquote", "carrier_quotes");
assert.ok(folded);
assert.equal(folded!.count, 2);
assert.deepEqual(folded!.types.sort(), ["reads", "writes"]);
assert.equal(folded!.relationshipIds.length, 2);

// Drawn in its own right at this tier, so it speaks for itself.
assert.ok(edge(level2.edges, "quote_id", "feature_flag"));

// ---- expanding a container whose parent is shut changes nothing ----

const orphaned = buildView(record, ["submission"]);
assert.deepEqual(ids(orphaned), ["feature_flag", "quoting"], "expansion only counts when the whole chain above it is open");

// ---- ports are directional ----

const outbound = buildView(
  { ...record, relationships: Object.fromEntries([rel("submitquote", "sends", "intake_fn")].map((r) => [r.id, r])) },
  ["quoting"],
);
const leaving = edge(outbound.edges, "submission", "intake");
assert.ok(leaving);
assert.equal(leaving!.sourceHandle, "submission:out:quote-received", "submitquote is what that out port names");
assert.equal(leaving!.targetHandle, undefined, "intake declares no in port, so the edge lands on the box");

// worker is named by submission's *in* port, so an outgoing edge must not borrow it.
const wrongWay = buildView(
  { ...record, relationships: Object.fromEntries([rel("worker", "sends", "intake_fn")].map((r) => [r.id, r])) },
  ["quoting"],
);
assert.equal(edge(wrongWay.edges, "submission", "intake")!.sourceHandle, undefined);

// ---- a fold only keeps a state its members agree on ----

const mixed: OntologyRecord = {
  ...record,
  relationships: {
    a: { ...rel("submitquote", "writes", "carrier_quotes"), state: "proposed" },
    b: { ...rel("submitquote", "reads", "carrier_quotes"), state: "proposed" },
  },
};
assert.equal(edge(buildView(mixed, ["quoting", "submission"]).edges, "submitquote", "carrier_quotes")!.state, "proposed");
const disagreeing: OntologyRecord = {
  ...mixed,
  relationships: { ...mixed.relationships, b: { ...mixed.relationships.b, state: "implemented" } },
};
assert.equal(edge(buildView(disagreeing, ["quoting", "submission"]).edges, "submitquote", "carrier_quotes")!.state, "discovered");

// ---- tier is the floor: below it, a thing folds into what holds it ----

const open = ["quoting", "submission", "intake"];

const world = buildView(record, open, "world");
assert.deepEqual(ids(world), ["intake", "quoting", "submission"], "at world zoom only territory remains");
// Districts still talk to each other -- that is the whole point of standing this far
// back. What is gone is every line between the things inside them.
assert.equal(world.edges.length, 1);
assert.equal(world.edges[0].sourceHandle, "intake:out:quote-request");
assert.equal(world.edges[0].targetHandle, "submission:in:quote-request");

const district = buildView(record, open, "district");
assert.deepEqual(ids(district), ["intake", "quoting", "submission"], "a worker and a table are building-tier");

const building = buildView(record, open, "building");
assert.deepEqual(ids(building), [
  "carrier_quotes",
  "intake",
  "quoting",
  "submission",
  "worker",
]);
assert.equal(building.nodes.find((n) => n.id === "quote_id"), undefined, "a column is implementation detail");
assert.equal(building.nodes.find((n) => n.id === "submitquote"), undefined, "so is a function");
assert.equal(building.nodes.find((n) => n.id === "feature_flag"), undefined, "an unassigned config folds away too");

// submitquote is folded into submission, so its write to the table leaves the box.
const folded_write = edge(building.edges, "submission", "carrier_quotes");
assert.ok(folded_write, "a hidden function's write is drawn from the container that stands for it");
assert.deepEqual(folded_write!.types.sort(), ["reads", "writes"]);

// A column's read is drawn against the table it belongs to once the column is folded.
const bumped = buildView(
  { ...record, relationships: Object.fromEntries([rel("quote_id", "sends", "worker")].map((r) => [r.id, r])) },
  open,
  "building",
);
assert.ok(edge(bumped.edges, "carrier_quotes", "worker"), "a folded column speaks through its table");

// ---- opening one landmark by hand lifts the floor for its contents alone ----

const entered = buildView(record, [...open, "carrier_quotes"], "district");
assert.ok(ids(entered).includes("quote_id"), "entering a table reveals its columns at district zoom");
assert.equal(entered.nodes.find((n) => n.id === "quote_id")!.parentId, "carrier_quotes");
assert.equal(entered.nodes.find((n) => n.id === "submitquote"), undefined, "and only its own contents");

// ---- edges say architecture from far off and implementation up close ----

assert.ok(drawsRelationship("depends_on", "world"));
assert.ok(!drawsRelationship("calls", "world"));
assert.ok(!drawsRelationship("calls", "district"));
assert.ok(drawsRelationship("calls", "building"));
assert.ok(drawsRelationship("reads", "implementation"));

const wired = buildView(record, open, "district");
assert.equal(
  wired.edges.filter((e) => e.types.includes("calls") || e.types.includes("reads")).length,
  0,
  "a call is not an architectural fact",
);

console.log("graphView.check ok");
