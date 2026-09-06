// npx esbuild src/services/world/region.check.ts --bundle --platform=node --outfile=/tmp/region.cjs && node /tmp/region.cjs
import assert from "node:assert/strict";
import { distance, key } from "./hex";
import { journeyOf, spineOf } from "./journey";
import { ownerOf, territories } from "./place";
import { affinity, layoutRegions, measure, separation } from "./region";
import { formSites } from "./site";
import { EXTERNAL_TERRITORY } from "./types";
import {
  emptyRecord,
  relationshipId,
  type Component,
  type Container,
  type OntologyRecord,
  type OntologyType,
  type RelationshipType,
} from "../ontology/types";

const CORRIDOR_MAX = 2;

const component = (id: string, type: OntologyType, parentId: string | null = null): Component => ({
  id, type, name: id, state: "discovered", parentId,
  codeReferences: [], metadata: {}, sessionId: null, updatedAt: 0,
});
const container = (id: string, componentIds: string[]): Container => ({
  id, name: id, parentId: null, componentIds, ports: [],
  state: "discovered", sessionId: null, updatedAt: 0,
});
const rel = (source: string, type: RelationshipType, target: string) => ({
  id: relationshipId(source, type, target),
  source, target, type, state: "discovered" as const, sessionId: null,
});

// A journey of five regions, one support region beside it, and a vendor outside.
const components: Component[] = [component("vendor", "external_vendor")];
const containers: Container[] = [];
const rels: ReturnType<typeof rel>[] = [];
const STAGES = ["intake", "resolve", "eligible", "assemble", "pay"];
STAGES.forEach((name, i) => {
  components.push(component(`${name}Fn`, i === 0 ? "api_endpoint" : "function"));
  components.push(component(`${name}Row`, "db_table"));
  containers.push(container(name, [`${name}Fn`, `${name}Row`]));
  rels.push(rel(`${name}Fn`, "writes", `${name}Row`));
  if (i > 0) rels.push(rel(`${STAGES[i - 1]}Fn`, "calls", `${name}Fn`));
});
components.push(component("helper", "function"), component("helperCfg", "config"));
containers.push(container("support", ["helper", "helperCfg"]), container("outsiders", ["vendor"]));
rels.push(rel("helper", "depends_on", "helperCfg"), rel("payFn", "integrates_with", "vendor"));

const record: OntologyRecord = emptyRecord();
for (const c of components) record.components[c.id] = c;
for (const c of containers) record.containers[c.id] = c;
for (const r of rels) record.relationships[r.id] = r;

const owner = ownerOf(record);
const sites = formSites(record, owner, null);
const terr = territories(record);
const spine = spineOf(record, journeyOf(record), owner, terr);
const regions = layoutRegions(terr, sites, journeyOf(record), affinity(record, owner), spine);

// ---- A region is big enough for what it holds ----

const need = measure(sites);
for (const [id, region] of regions) {
  assert.equal(region.need, need.get(id), `${id} measured differently than it was laid out`);
  assert.ok(region.cells.length >= region.need, `${id} has ${region.cells.length} parcels for ${region.need}`);
}

// ---- A: zero region overlap, and clear ground between ----

const all = [...regions.values()];
assert.ok(all.length >= 6, `expected every region laid out, got ${all.length}`);
for (let i = 0; i < all.length; i++)
  for (let j = i + 1; j < all.length; j++) {
    assert.ok(
      separation(all[i], all[j]) >= 1,
      `${all[i].id} and ${all[j].id} are ${separation(all[i], all[j])} apart`,
    );
  }

const taken = new Map<string, string>();
for (const region of all)
  for (const cell of region.cells) {
    const held = taken.get(key(cell));
    assert.equal(held, undefined, `${key(cell)} is claimed by ${held} and ${region.id}`);
    taken.set(key(cell), region.id);
  }

// ---- B: one landmass, not a scatter of islands ----

const home = all.filter((r) => r.id !== EXTERNAL_TERRITORY);
for (const region of home) {
  const touches = home.some(
    (other) => other.id !== region.id && separation(region, other) <= CORRIDOR_MAX,
  );
  assert.ok(touches, `${region.id} is an internal island: nothing borders it`);
}

// Every region is reachable from every other over those borders: one continent.
const seen = new Set([home[0].id]);
const queue = [home[0]];
while (queue.length) {
  const at = queue.shift()!;
  for (const other of home)
    if (!seen.has(other.id) && separation(at, other) <= CORRIDOR_MAX) {
      seen.add(other.id);
      queue.push(other);
    }
}
assert.equal(seen.size, home.length, "our own regions must form one connected landmass");

// ---- C: what works together ends up together ----

const journey = journeyOf(record);
const stages = journey.stages.filter((id) => regions.has(id));
assert.ok(stages.length >= 4, `expected a journey to lay out, got ${stages.length}`);
const linked = affinity(record, owner);
for (const id of stages) {
  const mine = regions.get(id)!;
  const partners = [...(linked.get(id) ?? [])].filter(([other]) => regions.has(other));
  if (partners.length < 2) continue;
  const strongest = partners.sort((a, b) => b[1] - a[1])[0][0];
  const spread = home.map((r) => distance(mine.centre, r.centre)).filter((d) => d > 0);
  const average = spread.reduce((n, d) => n + d, 0) / spread.length;
  assert.ok(
    distance(mine.centre, regions.get(strongest)!.centre) <= average,
    `${id} settled further than average from ${strongest}, the region it works with most`,
  );
}

// ---- D: the story is the geography ----

// Hide every label and every connector and the sequence is still readable: the stages
// run one way along one line, and what only supports them stands off that line.
assert.deepEqual(spine.trunk, STAGES, "the trunk is not the run of work the model describes");
const along = (id: string) => regions.get(id)!.centre.q + regions.get(id)!.centre.r / 2;
for (let i = 1; i < STAGES.length; i++)
  assert.ok(
    along(STAGES[i - 1]) < along(STAGES[i]),
    `${STAGES[i]} does not read as coming after ${STAGES[i - 1]}`,
  );
const line = regions.get(STAGES[0])!.centre.r;
for (const id of STAGES)
  assert.equal(regions.get(id)!.centre.r, line, `${id} wandered off the line the story runs on`);
assert.ok(spine.aside.has("support"), "helper supports the work rather than carrying it");
assert.notEqual(regions.get("support")!.centre.r, line, "supporting land sits on the spine");

// ---- E: the outside is an island, and ours are not ----

const outside = regions.get(EXTERNAL_TERRITORY);
if (outside) {
  const nearest = Math.min(...home.map((r) => separation(outside, r)));
  assert.ok(nearest > CORRIDOR_MAX, `the outside is only ${nearest} off the coast`);
}

// ---- Regions are decided by the model, not by what happened last time ----

const again = layoutRegions(terr, formSites(record, owner, null), journeyOf(record), affinity(record, owner), spine);
for (const [id, region] of regions)
  assert.deepEqual(again.get(id)!.centre, region.centre, `${id} moved between two identical runs`);

console.log("region.check ok");
