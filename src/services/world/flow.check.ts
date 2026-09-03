// npx esbuild src/services/world/flow.check.ts --bundle --platform=node --outfile=/tmp/flow.cjs && node /tmp/flow.cjs
import assert from "node:assert/strict";
import { FLOW_TYPES, flowGaps, flowOf } from "./flow";
import { journeyOf } from "./journey";
import {
  RELATIONSHIP_TYPES,
  emptyRecord,
  relationshipId,
  type Component,
  type LifecycleState,
  type OntologyRecord,
  type OntologyType,
  type RelationshipType,
} from "../ontology/types";

const component = (id: string, type: OntologyType, state: LifecycleState = "discovered"): Component => ({
  id,
  type,
  name: id,
  state,
  parentId: null,
  codeReferences: [],
  metadata: {},
  sessionId: null,
  updatedAt: 0,
});

function build(
  specs: Array<[string, OntologyType, LifecycleState?]>,
  rels: Array<[string, RelationshipType, string]>,
): OntologyRecord {
  const record = emptyRecord();
  for (const [id, type, state] of specs) record.components[id] = component(id, type, state);
  for (const [a, t, b] of rels)
    record.relationships[relationshipId(a, t, b)] = {
      id: relationshipId(a, t, b),
      source: a,
      target: b,
      type: t,
      state: "discovered",
      sessionId: null,
    };
  return record;
}

const read = (record: OntologyRecord) => flowOf(record, journeyOf(record));

// ---- Flow is execution and data movement, not structure ----

for (const type of FLOW_TYPES) assert.ok(RELATIONSHIP_TYPES.includes(type), `${type} is not a relationship type`);
for (const type of ["triggers", "sends", "receives", "consumes", "produces", "routes_to", "schedules", "transforms", "reads", "writes", "calls"] as const)
  assert.ok(FLOW_TYPES.has(type), `${type} should count as flow`);
// Structure is a different question, and a gap here is never about it.
for (const type of ["contains", "implements", "represents", "depends_on", "validates", "integrates_with"] as const)
  assert.ok(!FLOW_TYPES.has(type), `${type} is structure, not flow`);

// ---- The spec's own journey, end to end ----

const journey = build(
  [
    ["Canopy", "external_vendor"],
    ["canopy_pull_event", "event"],
    ["CanopyWebhookHandler", "function"],
    ["pull_lifecycle_event", "event"],
    ["updatePull", "function"],
    ["canopy_pull", "db_table"],
  ],
  [
    ["Canopy", "produces", "canopy_pull_event"],
    ["canopy_pull_event", "triggers", "CanopyWebhookHandler"],
    ["CanopyWebhookHandler", "produces", "pull_lifecycle_event"],
    ["pull_lifecycle_event", "consumes", "updatePull"],
    ["updatePull", "writes", "canopy_pull"],
  ],
);
const told = read(journey);
assert.deepEqual(flowGaps(told), [], "a journey wired end to end leaves nothing to ask");
for (const id of ["canopy_pull_event", "CanopyWebhookHandler", "pull_lifecycle_event", "updatePull"])
  assert.equal(told.get(id)!.standing, "connected", `${id} should be part of the flow`);
assert.equal(told.get("Canopy")!.standing, "entry", "an outside system begins the flow");
assert.equal(told.get("canopy_pull")!.standing, "outcome", "and the table it lands in ends it");
assert.equal(told.get("canopy_pull_event")!.inbound, 1, "an event knows what produces it");
assert.equal(told.get("canopy_pull_event")!.outbound, 1, "and what consumes it");

// ---- A handler nothing runs is a question, not a quiet component ----

const orphaned = build(
  [
    ["canopy_pull_event", "event"],
    ["CanopyWebhookHandler", "function"],
    ["canopy_pull", "db_table"],
  ],
  [["CanopyWebhookHandler", "writes", "canopy_pull"]],
);
const asked = read(orphaned);
assert.equal(asked.get("CanopyWebhookHandler")!.standing, "isolated");
assert.match(
  asked.get("CanopyWebhookHandler")!.question!,
  /triggers it/,
  "the question names what is missing, in the words it would be answered in",
);
// The event nobody produces or consumes is the other half of the same gap.
assert.equal(asked.get("canopy_pull_event")!.standing, "isolated");
const gaps = flowGaps(asked);
assert.deepEqual(
  gaps.map((g) => g.id),
  ["CanopyWebhookHandler", "canopy_pull_event"],
  "every gap is reported, in a stable order",
);

// Adding the relationship the code shows closes it, and nothing else has to change.
const wired: OntologyRecord = {
  ...orphaned,
  relationships: {
    ...orphaned.relationships,
    [relationshipId("canopy_pull_event", "triggers", "CanopyWebhookHandler")]: {
      id: relationshipId("canopy_pull_event", "triggers", "CanopyWebhookHandler"),
      source: "canopy_pull_event",
      target: "CanopyWebhookHandler",
      type: "triggers",
      state: "discovered",
      sessionId: null,
    },
  },
};
assert.equal(read(wired).get("CanopyWebhookHandler")!.standing, "connected");
assert.deepEqual(
  flowGaps(read(wired)).map((g) => g.id),
  ["canopy_pull_event"],
  "closing one gap does not close another",
);

// ---- Things that legitimately begin and end flows are not gaps ----

const ends = build(
  [
    ["POST /quote", "api_endpoint"],
    ["QuoteScreen", "ui_surface"],
    ["nightlySync", "scheduled_job"],
    ["createQuote", "function"],
    ["quote_requests", "db_table"],
  ],
  [
    ["POST /quote", "routes_to", "createQuote"],
    ["QuoteScreen", "routes_to", "createQuote"],
    ["nightlySync", "schedules", "createQuote"],
    ["createQuote", "writes", "quote_requests"],
  ],
);
const legit = read(ends);
assert.deepEqual(flowGaps(legit), [], "a request, a click and a clock are beginnings, not gaps");
for (const id of ["POST /quote", "QuoteScreen", "nightlySync"])
  assert.equal(legit.get(id)!.standing, "entry", `${id} begins a flow`);
assert.equal(legit.get("quote_requests")!.standing, "outcome");

// A plain function with nothing either side of it is a gap; saying so outright is not.
const floating = build([["parseCode", "function"]], []);
assert.equal(read(floating).get("parseCode")!.standing, "isolated");
assert.ok(read(floating).get("parseCode")!.question, "and it is asked about");
const admitted = build([["parseCode", "function", "uncertain"]], []);
assert.equal(
  read(admitted).get("parseCode")!.question,
  null,
  "a model that says outright it could not place this is not silently incomplete",
);

// ---- Ground does not run ----

const land = build([["Quoting", "capability"], ["Billing", "domain"], ["Svc", "service"]], []);
const ground = read(land);
for (const id of ["Quoting", "Billing", "Svc"])
  assert.ok(!ground.has(id), `${id} is ground, and ground has no flow to explain`);

// ---- Structure alone does not count as flow ----

const structural = build(
  [["Applicant", "business_entity"], ["applicants", "db_table"]],
  [["applicants", "represents", "Applicant"]],
);
assert.ok(
  read(structural).get("Applicant")!.question,
  "representing something is not what makes a thing run",
);

console.log("flow.check ok");
