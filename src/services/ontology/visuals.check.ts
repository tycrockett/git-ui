// npx esbuild src/services/ontology/visuals.check.ts --bundle --platform=node --outfile=/tmp/visuals.cjs && node /tmp/visuals.cjs
import assert from "node:assert/strict";
import { FAMILIES, SHAPES, TYPE_FAMILY, TYPE_SHAPE } from "./visuals";
import { ONTOLOGY_TYPES } from "./types";

// A type with no family or shape draws as a blank, which is worse than a crash: this is
// the guard that a new ontology type cannot be added without a look.
for (const type of ONTOLOGY_TYPES) {
  assert.ok(FAMILIES.includes(TYPE_FAMILY[type]), `${type} has no family`);
  assert.ok(SHAPES.includes(TYPE_SHAPE[type]), `${type} has no shape`);
}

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

console.log("visuals.check ok");
