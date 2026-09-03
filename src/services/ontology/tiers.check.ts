// npx esbuild src/services/ontology/tiers.check.ts --bundle --platform=node --outfile=/tmp/tiers.cjs && node /tmp/tiers.cjs
import assert from "node:assert/strict";
import {
  FAMILIES,
  SHAPES,
  TYPE_FAMILY,
  TYPE_SHAPE,
  TYPE_TIER,
  TIERS,
  atOrAbove,
  prominence,
  zoomTier,
} from "./tiers";
import { ONTOLOGY_TYPES, emptyRecord, type Component, type OntologyType } from "./types";

// A type with no tier renders as a blank box with no silhouette, which is worse than a
// crash: this is the guard that a new ontology type cannot be added without a look.
for (const type of ONTOLOGY_TYPES) {
  assert.ok(TIERS.includes(TYPE_TIER[type]), `${type} has no tier`);
  assert.ok(FAMILIES.includes(TYPE_FAMILY[type]), `${type} has no family`);
  assert.ok(SHAPES.includes(TYPE_SHAPE[type]), `${type} has no shape`);
}

assert.equal(Object.keys(TYPE_TIER).length, ONTOLOGY_TYPES.length);
assert.equal(Object.keys(TYPE_FAMILY).length, ONTOLOGY_TYPES.length);
assert.equal(Object.keys(TYPE_SHAPE).length, ONTOLOGY_TYPES.length);

// Every shape and family is worth a rule in the stylesheet; one that nothing uses is a
// rule nobody will delete.
for (const shape of SHAPES)
  assert.ok(
    ONTOLOGY_TYPES.some((t) => TYPE_SHAPE[t] === shape),
    `no type uses shape ${shape}`,
  );
for (const family of FAMILIES)
  assert.ok(
    ONTOLOGY_TYPES.some((t) => TYPE_FAMILY[t] === family),
    `no type uses family ${family}`,
  );

// ---- Tier thresholds ----

assert.equal(zoomTier(0.2), "world");
assert.equal(zoomTier(0.54), "world");
assert.equal(zoomTier(0.55), "district");
assert.equal(zoomTier(1.04), "district");
assert.equal(zoomTier(1.05), "building");
assert.equal(zoomTier(1.89), "building");
assert.equal(zoomTier(1.9), "implementation");
assert.equal(zoomTier(3), "implementation");

// Hysteresis: inside the deadband the previous tier holds, past it the map moves.
assert.equal(zoomTier(0.57, "world"), "world");
assert.equal(zoomTier(0.62, "world"), "district");
assert.equal(zoomTier(0.52, "district"), "district");
assert.equal(zoomTier(0.48, "district"), "world");
assert.equal(zoomTier(1.93, "building"), "building");
assert.equal(zoomTier(2.0, "building"), "implementation");
// A previous tier two steps away is not held by a deadband.
assert.equal(zoomTier(2.5, "world"), "implementation");

// ---- Cumulative visibility ----

assert.ok(atOrAbove("domain", "world"));
assert.ok(!atOrAbove("service", "world"));
assert.ok(atOrAbove("service", "district"));
assert.ok(atOrAbove("domain", "implementation"));
assert.ok(!atOrAbove("function", "building"));
assert.ok(atOrAbove("function", "implementation"));

// ---- Prominence ----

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

const record = emptyRecord();
for (const c of [
  component("svc", "service"),
  component("table", "db_table"),
  component("fn", "function", "svc"),
  component("v", "variable", "fn"),
])
  record.components[c.id] = c;

const svc = prominence("svc", record);
const table = prominence("table", record);
const fn = prominence("fn", record);
const variable = prominence("v", record);

assert.ok(svc > table, `service ${svc} should outweigh db_table ${table}`);
assert.ok(table > fn, `db_table ${table} should outweigh function ${fn}`);
assert.ok(fn > variable, `function ${fn} should outweigh variable ${variable}`);
assert.ok(svc <= 1 && variable > 0);

// A well-connected service reads as more important than an isolated one, but never
// outgrows the scale.
const wired = emptyRecord();
wired.components.svc = component("svc", "service");
for (let i = 0; i < 12; i++)
  wired.relationships[`r${i}`] = {
    id: `r${i}`,
    source: "svc",
    target: `other${i}`,
    type: "calls",
    state: "discovered",
    sessionId: null,
  };
assert.ok(prominence("svc", wired) > svc);
assert.ok(prominence("svc", wired) <= 1);

// A container is not scaled by type -- the layout sizes it from what it holds.
assert.equal(prominence("nope", record), 1);

console.log("tiers.check ok");
