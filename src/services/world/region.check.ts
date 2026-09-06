// npx esbuild src/services/world/region.check.ts --bundle --platform=node --outfile=/tmp/region.cjs && node /tmp/region.cjs
import assert from "node:assert/strict";
import { key } from "./hex";
import { journeyOf } from "./journey";
import { ownerOf, territories } from "./place";
import { layoutRegions, measure, separation } from "./region";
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
const regions = layoutRegions(territories(record), sites, journeyOf(record));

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

// ---- B: the process reads in order ----

const journey = journeyOf(record);
const stages = journey.stages.filter((id) => regions.has(id));
assert.ok(stages.length >= 4, `expected a journey to lay out, got ${stages.length}`);
const rows = stages.map((id) => regions.get(id)!.centre.r);
for (let i = 1; i < rows.length; i++)
  assert.ok(rows[i] >= rows[i - 1], "the journey never runs back up the map");

// ---- E: the outside is outside ----

const home = all.filter((r) => r.id !== EXTERNAL_TERRITORY);
const outside = regions.get(EXTERNAL_TERRITORY);
if (outside) {
  const last = Math.max(...home.map((r) => r.centre.r));
  assert.ok(outside.centre.r > last, "the outside sits past everything of ours, not among it");
}

// ---- Regions are decided by the model, not by what happened last time ----

const again = layoutRegions(territories(record), formSites(record, owner, null), journeyOf(record));
for (const [id, region] of regions)
  assert.deepEqual(again.get(id)!.centre, region.centre, `${id} moved between two identical runs`);

console.log("region.check ok");
