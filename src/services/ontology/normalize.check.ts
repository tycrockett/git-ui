// npx esbuild src/services/ontology/normalize.check.ts --bundle --platform=node --outfile=/tmp/on.cjs && node /tmp/on.cjs
import assert from "node:assert/strict";
import { emptyRecord, type OntologyRecord } from "./types";
import {
  applyComponents,
  applyContainers,
  applyRelationships,
  containsRows,
  ownerOf,
  removeComponentsFrom,
  removeContainersFrom,
  removeRelationshipsFrom,
  reviveRecord,
  slug,
  sweep,
  toRepoRelative,
  type Applied,
  type ApplyOk,
} from "./normalize";

const DIR = "/repo";

function must(result: Applied): ApplyOk {
  assert.ok(!("error" in result), "error" in result ? result.error : "");
  return result as ApplyOk;
}

function failure(result: Applied): string {
  assert.ok("error" in result, "expected a rejection");
  return (result as { error: string }).error;
}

// ---- helpers ----

assert.equal(slug("Carrier Submission"), "carrier-submission");
assert.equal(slug("///"), "item");
assert.equal(toRepoRelative("file:///repo/src/a.ts", DIR), "src/a.ts");
assert.equal(toRepoRelative("./src/a.ts", DIR), "src/a.ts");

// ---- components ----

let record: OntologyRecord = emptyRecord();

// A name with no id is slugged, and a second one with the same name is renamed
// rather than dropped -- losing a component to a collision is invisible.
record = must(
  applyComponents(
    record,
    [
      { type: "function", name: "submitQuote()" },
      { type: "function", name: "submitQuote()" },
    ],
    DIR,
    "s1",
  ),
).record;
assert.deepEqual(Object.keys(record.components).sort(), ["submitquote", "submitquote-2"]);
assert.equal(record.components.submitquote.state, "discovered");
assert.equal(record.components.submitquote.sessionId, "s1");

// An unknown type is a rejection naming the valid ones, not a silent coercion.
assert.match(
  failure(applyComponents(record, [{ id: "x", type: "widget", name: "X" }], DIR, null)),
  /No such ontology type: widget.*business_rule/s,
);
assert.match(
  failure(applyComponents(record, [{ id: "x", name: "X" }], DIR, null)),
  /needs a type/,
);

// An unknown state defaults rather than rejecting: it is styling, not meaning.
record = must(
  applyComponents(record, [{ id: "carrier_quotes", type: "db_table", name: "carrier_quotes", state: "nonsense" }], DIR, null),
).record;
assert.equal(record.components.carrier_quotes.state, "discovered");

// Presence of the key is the gesture: omitted leaves alone, given sets, [] clears.
record = must(
  applyComponents(
    record,
    [{ id: "submitquote", description: "Posts the quote", codeReferences: ["/repo/src/quote.ts:42", { path: "src/b.ts", symbol: "helper" }] }],
    DIR,
    null,
  ),
).record;
assert.deepEqual(record.components.submitquote.codeReferences, [
  { path: "src/quote.ts", line: 42 },
  { path: "src/b.ts", symbol: "helper" },
]);
record = must(applyComponents(record, [{ id: "submitquote", state: "implemented" }], DIR, null)).record;
assert.equal(record.components.submitquote.description, "Posts the quote", "omitted key must leave prose alone");
assert.equal(record.components.submitquote.codeReferences.length, 2);
record = must(applyComponents(record, [{ id: "submitquote", codeReferences: [] }], DIR, null)).record;
assert.deepEqual(record.components.submitquote.codeReferences, [], "an empty list is how a caller clears one");

// A component cannot parent itself, and a cycle is rejected before it is written.
assert.match(failure(applyComponents(record, [{ id: "submitquote", parentId: "submitquote" }], DIR, null)), /own parent/);
assert.match(failure(applyComponents(record, [{ id: "submitquote", parentId: "nope" }], DIR, null)), /No such component to be the parent/);

// ---- containers ----

record = must(
  applyContainers(
    record,
    [
      { name: "Quoting" },
      { name: "Carrier Submission", purpose: "Get a quote to a carrier", componentIds: ["submitquote", "carrier_quotes"] },
    ],
    "s1",
  ),
).record;
assert.deepEqual(Object.keys(record.containers).sort(), ["carrier-submission", "quoting"]);
assert.deepEqual(record.containers["carrier-submission"].componentIds, ["submitquote", "carrier_quotes"]);

// Membership is exclusive. Two containers claiming one component in a single call is
// ambiguous and rejected; a later call moves it and says so.
assert.match(
  failure(
    applyContainers(
      record,
      [
        { id: "a", name: "A", componentIds: ["submitquote"] },
        { id: "b", name: "B", componentIds: ["submitquote"] },
      ],
      null,
    ),
  ),
  /claimed by both/,
);
const moved = must(applyContainers(record, [{ name: "Quote Storage", componentIds: ["carrier_quotes"] }], null));
assert.ok(moved.notes.some((n) => /carrier_quotes moved from carrier-submission to quote-storage/.test(n)));
assert.deepEqual(moved.record.containers["carrier-submission"].componentIds, ["submitquote"]);

// A membership claim on a component that is not there names it rather than dropping it.
assert.match(failure(applyContainers(record, [{ id: "quoting", componentIds: ["ghost"] }], null)), /No such component: ghost/);

// Ports arrive either as one list with directions or as the two named lists.
record = must(
  applyContainers(
    record,
    [
      {
        id: "carrier-submission",
        parentId: "quoting",
        inputPorts: ["Quote Request", { name: "Eligible Carriers", componentIds: ["submitquote"] }],
        outputPorts: [{ name: "Quote Received", state: "proposed" }],
      },
    ],
    null,
  ),
).record;
const ports = record.containers["carrier-submission"].ports;
assert.deepEqual(
  ports.map((p) => [p.direction, p.name]),
  [["in", "Quote Request"], ["in", "Eligible Carriers"], ["out", "Quote Received"]],
);
assert.equal(ports[0].id, "carrier-submission:in:quote-request");
assert.deepEqual(ports[1].componentIds, ["submitquote"]);
assert.equal(record.containers["carrier-submission"].parentId, "quoting");

// A container cycle is rejected, self-parenthood included.
assert.match(failure(applyContainers(record, [{ id: "quoting", parentId: "quoting" }], null)), /cannot contain itself/);
assert.match(failure(applyContainers(record, [{ id: "quoting", parentId: "ghost" }], null)), /No such container to be the parent/);

// parentId: null is how a container is made a root again, so the key's presence has
// to be the signal.
const rooted = must(applyContainers(record, [{ id: "carrier-submission", parentId: null }], null)).record;
assert.equal(rooted.containers["carrier-submission"].parentId, null);

// ---- relationships ----

record = must(
  applyRelationships(
    record,
    [
      { source: "submitquote", target: "carrier_quotes", type: "writes" },
      { source: "submitquote", target: "carrier_quotes", type: "reads" },
    ],
    "s1",
  ),
).record;
assert.deepEqual(Object.keys(record.relationships).sort(), [
  "submitquote|reads|carrier_quotes",
  "submitquote|writes|carrier_quotes",
]);

assert.match(failure(applyRelationships(record, [{ source: "submitquote", target: "ghost", type: "calls" }], null)), /does not exist: ghost/);
assert.match(failure(applyRelationships(record, [{ source: "submitquote", target: "carrier_quotes", type: "phones" }], null)), /No such relationship type/);
assert.match(failure(applyRelationships(record, [{ source: "submitquote", target: "submitquote", type: "calls" }], null)), /point at itself/);

// contains is hierarchy, translated at all three levels and never stored as an edge.
const nested = must(applyRelationships(record, [{ source: "quoting", target: "carrier-submission", type: "contains" }], null)).record;
assert.equal(nested.containers["carrier-submission"].parentId, "quoting");
assert.equal(Object.keys(nested.relationships).length, 2, "contains must not become a relationship row");

const claimed = must(applyRelationships(record, [{ source: "quoting", target: "submitquote", type: "contains" }], null));
assert.ok(claimed.record.containers.quoting.componentIds.includes("submitquote"));
assert.ok(!claimed.record.containers["carrier-submission"].componentIds.includes("submitquote"));
assert.ok(claimed.notes.some((n) => /moved from carrier-submission to quoting/.test(n)));

const child = must(
  applyComponents(record, [{ id: "quote_id", type: "db_column", name: "quote_id" }], DIR, null),
).record;
const columned = must(applyRelationships(child, [{ source: "carrier_quotes", target: "quote_id", type: "contains" }], null)).record;
assert.equal(columned.components.quote_id.parentId, "carrier_quotes");

// A read hands the hierarchy back as the contains rows the caller wrote, so a caller
// that diffs its writes against a read sees no phantom difference.
const rows = containsRows(columned);
assert.ok(rows.some((r) => r.id === "carrier_quotes|contains|quote_id"));
assert.ok(rows.some((r) => r.id === "carrier-submission|contains|submitquote"));

// And removing one of those synthesised rows is defined, or the caller is handed an
// id it can build and can never delete.
const uncontained = must(
  removeRelationshipsFrom(columned, [{ source: "carrier_quotes", target: "quote_id", type: "contains" }]),
).record;
assert.equal(uncontained.components.quote_id.parentId, null);
const unnested = must(
  removeRelationshipsFrom(columned, [{ source: "carrier-submission", target: "submitquote", type: "contains" }]),
).record;
assert.deepEqual(unnested.containers["carrier-submission"].componentIds, ["carrier_quotes"]);
assert.equal(must(removeRelationshipsFrom(columned, [{ source: "submitquote", target: "carrier_quotes", type: "writes" }])).applied, 1);

// ---- membership lookup ----

assert.equal(ownerOf(columned, "submitquote"), "carrier-submission");
// A nested component inherits its ancestor's container rather than owning one.
assert.equal(ownerOf(columned, "quote_id"), "carrier-submission");

// ---- removal cascades ----

let full: OntologyRecord = {
  ...columned,
  positions: { submitquote: { x: 1, y: 2 }, carrier_quotes: { x: 3, y: 4 } },
  selected: ["submitquote", "carrier_quotes"],
  expanded: ["carrier-submission"],
};
full = must(
  applyContainers(
    full,
    [
      { id: "carrier-submission", componentIds: ["submitquote"], inputPorts: [{ name: "Quote Request", componentIds: ["submitquote"] }] },
      { id: "quote-storage", name: "Quote Storage", componentIds: ["carrier_quotes"] },
    ],
    null,
  ),
).record;

const gone = must(removeComponentsFrom(full, ["submitquote"])).record;
assert.equal(gone.components.submitquote, undefined);
assert.deepEqual(gone.containers["carrier-submission"].componentIds, []);
assert.deepEqual(gone.containers["carrier-submission"].ports[0].componentIds, [], "a port cannot cite a component that is gone");
assert.deepEqual(Object.keys(gone.relationships), [], "relationships touching a removed component go with it");
assert.deepEqual(Object.keys(gone.positions ?? {}), ["carrier_quotes"]);
assert.deepEqual(gone.selected, ["carrier_quotes"]);

// A child of a removed component is reparented, not orphaned into invisibility.
const tableGone = must(removeComponentsFrom(full, ["carrier_quotes"])).record;
assert.equal(tableGone.components.quote_id.parentId, null);

assert.match(failure(removeComponentsFrom(full, ["ghost"])), /No such component: ghost/);

// Removing a container releases its components by default and takes them when asked.
const released = must(removeContainersFrom(full, ["carrier-submission"], false)).record;
assert.equal(released.containers["carrier-submission"], undefined);
assert.ok(released.components.submitquote, "a dissolved container must not take its members with it");
assert.deepEqual(released.expanded, [], "a container that is gone cannot still be expanded");

const razed = must(removeContainersFrom(full, ["carrier-submission"], true)).record;
assert.equal(razed.components.submitquote, undefined);
assert.ok(razed.components.carrier_quotes, "only the removed container's own members go");

// A nested container reparents rather than stranding its children.
const withChild = must(applyContainers(full, [{ id: "sub", name: "Sub", parentId: "carrier-submission" }], null)).record;
const dissolved = must(removeContainersFrom(withChild, ["carrier-submission"], false)).record;
assert.equal(dissolved.containers.sub.parentId, "quoting", "a nested container rises to its grandparent");

// ---- sweep is the safety net ----

const rotten: OntologyRecord = {
  ...emptyRecord(),
  containers: {
    a: { id: "a", name: "A", parentId: "b", componentIds: ["x", "ghost"], ports: [], state: "discovered", sessionId: null, updatedAt: 0 },
    b: { id: "b", name: "B", parentId: "a", componentIds: ["x"], ports: [], state: "discovered", sessionId: null, updatedAt: 0 },
  },
  components: {
    x: { id: "x", type: "function", name: "X", state: "discovered", parentId: "ghost", codeReferences: [], metadata: {}, sessionId: null, updatedAt: 0 },
  },
  relationships: {
    "x|calls|ghost": { id: "x|calls|ghost", source: "x", target: "ghost", type: "calls", state: "discovered", sessionId: null },
  },
  expanded: ["ghost"],
  positions: { ghost: { x: 0, y: 0 } },
  selected: ["ghost", "x"],
};
const clean = sweep(rotten);
assert.deepEqual(clean.containers.a.componentIds, ["x"]);
assert.deepEqual(clean.containers.b.componentIds, [], "one component, one owner");
assert.equal(clean.components.x.parentId, null);
assert.deepEqual(Object.keys(clean.relationships), []);
assert.deepEqual(clean.expanded, []);
assert.equal(clean.positions, null);
assert.deepEqual(clean.selected, ["x"]);
assert.ok(clean.containers.a.parentId === null || clean.containers.b.parentId === null, "a parent cycle must be broken");

// ---- reviving a saved file ----

// A hand-edited or half-written bolt.json degrades to a smaller graph, never a
// crash and never a blank page.
const revived = reviveRecord({
  containers: { a: { name: "A", componentIds: ["good", "ghost"], ports: [{ name: "In" }, { direction: "out" }] } },
  components: {
    good: { type: "service", name: "Good", codeReferences: ["src/a.ts:3"], metadata: { k: 1 } },
    untyped: { name: "No type" },
    bogus: { type: "widget", name: "Bogus" },
  },
  relationships: {
    keep: { source: "good", target: "good2", type: "calls" },
    junk: { source: "good", target: "ghost", type: "calls" },
    typeless: { source: "good", target: "good" },
  },
  expanded: ["a", 7],
  positions: { good: { x: 1, y: 2 }, bad: { x: "nope", y: 2 } },
  viewport: { x: 0, y: 0, zoom: 1 },
  selected: ["good", "ghost"],
});
assert.deepEqual(Object.keys(revived.components), ["good"], "a component with no valid type was never a component");
assert.deepEqual(revived.containers.a.componentIds, ["good"]);
assert.deepEqual(revived.containers.a.ports.map((p) => p.name), ["In"], "a port with no name has nothing to say");
assert.deepEqual(revived.components.good.codeReferences, [{ path: "src/a.ts", line: 3 }]);
assert.deepEqual(revived.components.good.metadata, { k: "1" });
assert.deepEqual(Object.keys(revived.relationships), [], "an endpoint that is not there takes the edge with it");
assert.deepEqual(revived.expanded, ["a"]);
assert.deepEqual(Object.keys(revived.positions ?? {}), ["good"]);
assert.deepEqual(revived.selected, ["good"]);
assert.deepEqual(reviveRecord(undefined).containers, {});
assert.deepEqual(reviveRecord("nonsense").components, {});

console.log("normalize.check ok");
