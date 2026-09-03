// npx esbuild src/services/world/journey.check.ts --bundle --platform=node --outfile=/tmp/j.cjs && node /tmp/j.cjs
import assert from "node:assert/strict";
import { journeyOf } from "./journey";
import type { Component, Container, OntologyRecord, Relationship } from "../ontology/types";

let n = 0;
const comp = (id: string, type: Component["type"], parentId: string | null = null): Component => ({
  id,
  name: id,
  type,
  state: "discovered",
  parentId,
  codeReferences: [],
  metadata: {},
  sessionId: null,
  updatedAt: 0,
});
const rel = (source: string, target: string, type: Relationship["type"]): Relationship => ({
  id: `r${++n}`,
  source,
  target,
  type,
  state: "discovered",
  sessionId: null,
});
const box = (id: string, componentIds: string[]): Container => ({
  id,
  name: id,
  parentId: null,
  componentIds,
  ports: [],
  state: "discovered",
  sessionId: null,
  updatedAt: 0,
});

const record = (
  components: Component[],
  relationships: Relationship[],
  containers: Container[] = [],
): OntologyRecord => ({
  containers: Object.fromEntries(containers.map((c) => [c.id, c])),
  components: Object.fromEntries(components.map((c) => [c.id, c])),
  relationships: Object.fromEntries(relationships.map((r) => [r.id, r])),
  expanded: [],
  positions: null,
  viewport: null,
  selected: [],
  world: null,
});

// A webhook in, work through the middle, a submission out to a vendor.
const flow = record(
  [
    comp("webhook", "api_endpoint"),
    comp("intake", "function"),
    comp("pull", "db_table"),
    comp("quote", "function"),
    comp("submit", "function"),
    comp("ezlynx", "external_vendor"),
    comp("util", "function"),
    comp("cron", "scheduled_job"),
  ],
  [
    rel("webhook", "intake", "routes_to"),
    rel("intake", "pull", "writes"),
    rel("pull", "quote", "transforms"),
    rel("quote", "submit", "calls"),
    rel("submit", "ezlynx", "integrates_with"),
    rel("cron", "intake", "triggers"),
    rel("intake", "util", "depends_on"),
  ],
);

const j = journeyOf(flow);

// Beginnings are read from what a thing is, never from how few callers it has.
assert.equal(j.roles.get("webhook"), "entry");
assert.equal(j.roles.get("cron"), "entry", "a schedule is its own beginning");
assert.equal(j.order.get("webhook"), 0);
assert.equal(j.order.get("cron"), 0);

// A function with no incoming flow is support, not a start.
assert.equal(j.roles.get("util"), "supporting", "depends_on is not the work moving");
assert.ok(!j.order.has("util"));

// The end is where work leaves the system.
assert.equal(j.roles.get("submit"), "exit");
assert.equal(j.order.get("submit"), 1);

// And the middle really is in the middle.
for (const [a, b] of [
  ["webhook", "intake"],
  ["intake", "pull"],
  ["pull", "quote"],
  ["quote", "submit"],
] as const)
  assert.ok(
    (j.order.get(b) ?? 0) > (j.order.get(a) ?? 0),
    `${b} should sit further along than ${a}`,
  );
assert.equal(j.roles.get("intake"), "early");
assert.equal(j.roles.get("quote"), "late");

// The road is the run of forward steps, and support is not on it.
assert.equal(j.spine.size, 5, [...j.spine].join(","));
assert.ok(![...j.spine].some((id) => flow.relationships[id].type === "depends_on"));

// An outside system that feeds us stands at the start; one we submit to stands at the end.
assert.equal(j.roles.get("ezlynx"), "exit");
assert.equal(j.order.get("ezlynx"), 1);

// ---- Terminal states ----

const branching = record(
  [
    comp("api", "api_endpoint"),
    comp("run", "function"),
    comp("done", "event"),
    comp("failed", "event"),
  ],
  [
    rel("api", "run", "routes_to"),
    rel("run", "done", "produces"),
    rel("run", "failed", "produces"),
  ],
);
const b = journeyOf(branching);
assert.equal(b.roles.get("done"), "outcome");
assert.equal(b.roles.get("failed"), "outcome", "a journey may end more than one way");
assert.ok((b.order.get("done") ?? 0) >= 0.85);

// ---- Territories inherit the position of what stands on them ----

const world = record(
  [
    comp("hook", "api_endpoint"),
    comp("first", "function"),
    comp("last", "function"),
    comp("vendor", "external_vendor"),
    comp("helper", "function"),
  ],
  [
    rel("hook", "first", "routes_to"),
    rel("first", "last", "calls"),
    rel("last", "vendor", "sends"),
  ],
  [box("intake", ["hook", "first"]), box("outbound", ["last"]), box("shared", ["helper"])],
);
const w = journeyOf(world);
assert.ok(
  (w.territoryOrder.get("intake") ?? 1) < (w.territoryOrder.get("outbound") ?? 0),
  "the place work arrives in sits before the place it leaves from",
);
assert.deepEqual(w.stages, ["intake", "outbound"]);
assert.ok(w.supporting.has("shared"), "a place with nothing in the flow stands aside");
assert.ok(!w.territoryOrder.has("hook"), "a place is land, not everything standing on it");

console.log("journey.check ok");
