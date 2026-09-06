// npx esbuild src/services/world/grammar.check.ts --bundle --platform=node --outfile=/tmp/grammar.cjs && node /tmp/grammar.cjs
import assert from "node:assert/strict";
import { TYPE_ROLE, bridgeable, crossings, roleOf } from "./grammar";
import {
  ONTOLOGY_TYPES,
  emptyRecord,
  relationshipId,
  type Component,
  type OntologyRecord,
  type OntologyType,
  type RelationshipType,
} from "../ontology/types";

const component = (id: string, type: OntologyType): Component => ({
  id, type, name: id, state: "discovered", parentId: null,
  codeReferences: [], metadata: {}, sessionId: null, updatedAt: 0,
});
const rel = (source: string, type: RelationshipType, target: string) => ({
  id: relationshipId(source, type, target),
  source, target, type, state: "discovered" as const, sessionId: null,
});

// Every type says what kind of thing it is, or the map has to guess where to draw it.
for (const type of ONTOLOGY_TYPES) assert.ok(TYPE_ROLE[type], `${type} has no visual grammar`);
assert.equal(roleOf("business_entity"), "place", "a thing is somewhere");
assert.equal(roleOf("event"), "transition", "an event happens between things");
assert.equal(roleOf("business_rule"), "transition", "a condition gates a path");
assert.equal(roleOf("api_endpoint"), "port", "a way in is a boundary");

const record: OntologyRecord = emptyRecord();
for (const c of [
  component("engine", "function"),
  component("form", "ui_surface"),
  component("PERMIT_ISSUED", "event"),
  component("dangling", "event"),
  component("doc", "business_entity"),
])
  record.components[c.id] = c;
for (const r of [
  rel("engine", "produces", "PERMIT_ISSUED"),
  rel("PERMIT_ISSUED", "triggers", "form"),
  rel("engine", "writes", "doc"),
  rel("doc", "produces", "dangling"),
])
  record.relationships[r.id] = r;

// ---- A transition with somewhere to come from and go to is folded onto the run ----

const folded = bridgeable(record);
assert.ok(folded.has("PERMIT_ISSUED"), "an event between two places is drawn on the run");
assert.ok(!folded.has("dangling"), "an event with nothing after it keeps ground of its own");

const rows = crossings(record);
const bridge = rows.find((r) => r.rel.source === "engine" && r.rel.target === "form")!;
assert.ok(bridge, "the two halves became one run");
assert.equal(bridge.via, "PERMIT ISSUED", "and the run says what happens on it");
assert.equal(bridge.members.length, 2, "while still standing for both relationships");

for (const row of rows) {
  assert.notEqual(row.rel.source, "PERMIT_ISSUED", "a folded event is never an end of a run");
  assert.notEqual(row.rel.target, "PERMIT_ISSUED");
}
// What was not folded is untouched.
assert.ok(rows.some((r) => r.rel.source === "engine" && r.rel.target === "doc" && !r.via));
assert.ok(rows.some((r) => r.rel.target === "dangling"), "and a dangling event still connects");

console.log("grammar.check ok");
