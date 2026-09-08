// npx esbuild src/services/world/gravity.check.ts --bundle --platform=node --outfile=/tmp/gravity.cjs && node /tmp/gravity.cjs
import assert from "node:assert/strict";
import { LAND_TYPES } from "./capacity";
import { LAYER_BAND, LAYER_PRIOR, PERSISTENCE, TRANSPORT, isOutside, layersOf, territoryBands } from "./gravity";
import { ownerOf } from "./place";
import { EXTERNAL_TERRITORY } from "./types";
import {
  LAYERS,
  ONTOLOGY_TYPES,
  emptyRecord,
  relationshipId,
  type Component,
  type Container,
  type Layer,
  type OntologyRecord,
  type OntologyType,
  type Port,
  type RelationshipType,
} from "../ontology/types";

const component = (
  id: string,
  type: OntologyType,
  parentId: string | null = null,
  layer?: Layer,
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
  ...(layer ? { layer } : {}),
});

const container = (id: string, componentIds: string[], ports: Port[] = []): Container => ({
  id,
  name: id,
  parentId: null,
  componentIds,
  ports,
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

const layersFor = (record: OntologyRecord) => layersOf(record);

// ---- Every type belongs somewhere, and the bands run outward ----

for (const type of ONTOLOGY_TYPES) assert.ok(LAYER_PRIOR[type], `${type} has no layer`);
for (const layer of LAYERS) assert.equal(typeof LAYER_BAND[layer], "number");
assert.ok(LAYER_BAND.core < LAYER_BAND.inner, "the middle is why the software exists");
assert.ok(LAYER_BAND.inner < LAYER_BAND.boundary, "implementation sits inside its doors");
assert.ok(LAYER_BAND.boundary < LAYER_BAND.external, "and our doors sit inside somebody else's system");
assert.equal(LAYER_BAND.core, 0, "core gravity is the middle of the world");
// Bands are spaced wider than one parcel, because a territory is founded with its whole
// neighbourhood clear and adjacent bands would otherwise collapse together.
for (let i = 1; i < LAYERS.length; i++)
  assert.ok(
    LAYER_BAND[LAYERS[i]] - LAYER_BAND[LAYERS[i - 1]] >= 1,
    `${LAYERS[i]} is not far enough out from ${LAYERS[i - 1]}`,
  );

// What the spec asks for, type by type.
assert.equal(LAYER_PRIOR.business_rule, "core");
assert.equal(LAYER_PRIOR.workflow, "core");
assert.equal(LAYER_PRIOR.business_entity, "core");
assert.equal(LAYER_PRIOR.service, "inner");
assert.equal(LAYER_PRIOR.db_table, "inner", "persistence stays with what owns it, not in a band of its own");
assert.equal(LAYER_PRIOR.api_endpoint, "boundary", "an endpoint is a door");
assert.equal(LAYER_PRIOR.ui_surface, "boundary");
assert.equal(LAYER_PRIOR.external_vendor, "external");
assert.equal(LAYER_PRIOR.external_api, "external");
// Land is ground, and the ground's band comes from what stands on it.
for (const type of LAND_TYPES) assert.ok(LAYER_PRIOR[type], `${type} still needs a prior`);

// ---- Outside is decided on the type alone, before any graph exists ----

assert.ok(isOutside({ type: "external_vendor" }), "a vendor is not ours");
assert.ok(isOutside({ type: "external_api" }));
assert.ok(!isOutside({ type: "function" }));
assert.ok(isOutside({ type: "function", layer: "external" }), "and an analysis may say so outright");
assert.ok(!isOutside({ type: "external_vendor", layer: "inner" }), "or say the opposite");

// ---- The evidence moves a thing to the edge, whatever its type says ----

const adapters = emptyRecord();
for (const [id, type] of [
  ["Svc", "service"],
  ["EZLynx", "external_vendor"],
  ["submitQuote", "function"],
  ["formatQuote", "function"],
  ["POST /quote", "api_endpoint"],
  ["price", "business_rule"],
] as Array<[string, OntologyType]>)
  adapters.components[id] = component(id, type, type === "service" ? null : "Svc");
adapters.components.EZLynx = component("EZLynx", "external_vendor");
adapters.containers.quoting = container("quoting", ["Svc", "EZLynx"]);
for (const [a, t, b] of [
  ["submitQuote", "integrates_with", "EZLynx"],
  ["formatQuote", "calls", "submitQuote"],
  ["price", "validates", "formatQuote"],
] as Array<[string, RelationshipType, string]>)
  adapters.relationships[rel(a, t, b).id] = rel(a, t, b);

const layer = layersFor(adapters);
assert.equal(
  layer.get("submitQuote"),
  "boundary",
  "talking straight to somebody else's system is what makes a function an adapter",
);
assert.equal(layer.get("formatQuote"), "inner", "and the function beside it stays internal");
assert.equal(layer.get("price"), "core", "the rule it all exists for stays in the middle");
assert.equal(layer.get("EZLynx"), "external");

// A container naming a component as its own port is the model's word for a door.
const ported = emptyRecord();
ported.components.intake = component("intake", "function");
ported.components.helper = component("helper", "function");
ported.containers.edge = container("edge", ["intake", "helper"], [
  { id: "edge:in:quote", direction: "in", name: "Quote Request", state: "discovered", componentIds: ["intake"] },
]);
const portLayers = layersFor(ported);
assert.equal(portLayers.get("intake"), "boundary", "a port names where the container is reached");
assert.equal(portLayers.get("helper"), "inner");

// Geography asks a stricter question. A well-ported model names most of its internals, so
// the reported answer and the one the compass reads are pinned apart on purpose.
const strict = layersOf(ported, { ports: false });
assert.equal(strict.get("intake"), "inner", "what a container calls a port is not a door");
assert.equal(strict.get("helper"), "inner");
const stillOut = layersOf(adapters, { ports: false });
assert.equal(
  stillOut.get("submitQuote"),
  "boundary",
  "reaching somebody else's system is a door on either reading",
);
assert.equal(stillOut.get("EZLynx"), "external", "and theirs is still theirs");

// An authored layer is never overwritten by the evidence.
const authored: OntologyRecord = {
  ...adapters,
  components: {
    ...adapters.components,
    submitQuote: component("submitQuote", "function", "Svc", "inner"),
  },
};
assert.equal(
  layersFor(authored).get("submitQuote"),
  "inner",
  "an authored layer outranks what the graph would have said",
);

// ---- Outside land ----

const owner = ownerOf(adapters);
assert.equal(owner.get("EZLynx"), EXTERNAL_TERRITORY, "somebody else's system stands outside ours");
assert.equal(owner.get("submitQuote"), "Svc", "and our adapter stays on our own land");

// ---- A territory leans on the mean of what stands on it ----

const bands = territoryBands(adapters, owner, layer);
assert.ok(bands.has("Svc"));
assert.ok(
  bands.get(EXTERNAL_TERRITORY)! > bands.get("Svc")!,
  "outside leans further out than the service holding our code",
);

// A container of doors is a frontage; a container of rules is an interior.
const split = emptyRecord();
for (const [id, type] of [
  ["POST /a", "api_endpoint"],
  ["POST /b", "api_endpoint"],
  ["eligibility", "business_rule"],
  ["pricing", "business_rule"],
] as Array<[string, OntologyType]>)
  split.components[id] = component(id, type);
split.containers.front = container("front", ["POST /a", "POST /b"]);
split.containers.rules = container("rules", ["eligibility", "pricing"]);
const splitBands = territoryBands(split, ownerOf(split), layersFor(split));
assert.ok(
  splitBands.get("front")! > splitBands.get("rules")!,
  "a container of endpoints settles further out than a container of rules",
);
assert.equal(splitBands.get("rules"), LAYER_BAND.core);

// A territory nothing stands on yet still leans somewhere, rather than nowhere.
const bare = emptyRecord();
bare.containers.empty = container("empty", []);
assert.equal(territoryBands(bare, ownerOf(bare), layersFor(bare)).get("empty"), LAYER_BAND.inner);

// ---- The two local tendencies name real types ----

for (const type of PERSISTENCE) assert.ok(ONTOLOGY_TYPES.includes(type), `${type} is not a type`);
for (const type of TRANSPORT) assert.ok(ONTOLOGY_TYPES.includes(type), `${type} is not a type`);
assert.ok(PERSISTENCE.has("db_table"));
assert.ok(TRANSPORT.has("queue"), "a queue belongs between its producer and its consumer");
assert.ok(TRANSPORT.has("event"));

console.log("gravity.check ok");
