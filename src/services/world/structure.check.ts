// npx esbuild src/services/world/structure.check.ts --bundle --platform=node --outfile=/tmp/st.cjs && node /tmp/st.cjs
import assert from "node:assert/strict";
import { SHAPES, TYPE_SHAPE } from "../ontology/visuals";
import { ONTOLOGY_TYPES } from "../ontology/types";
import { structureShape } from "./structure";

// Every shape the ontology can ask for has an outline, at every size it is drawn at.
for (const shape of SHAPES)
  for (const r of [4, 12, 26, 40]) {
    const outline = structureShape(shape, r);
    assert.ok(outline.body.startsWith("M"), `${shape} has no body`);
    assert.ok(!/NaN|undefined/.test(outline.body), `${shape} body is malformed at r=${r}`);
    if (outline.detail) assert.ok(!/NaN|undefined/.test(outline.detail), `${shape} detail is malformed`);
    // Enough path commands to actually be a shape rather than a dot.
    assert.ok(outline.body.length > 12, `${shape} is too simple to read as a silhouette`);
  }

// And every ontology type maps to one of them, so nothing renders as a blank.
for (const type of ONTOLOGY_TYPES) {
  const shape = TYPE_SHAPE[type];
  assert.ok(SHAPES.includes(shape), `${type} has no shape`);
  assert.ok(structureShape(shape, 20).body, `${type} draws nothing`);
}

// A silhouette has to differ from every other one, or the map reads as one material.
// Detail counts: the bands on a data block are as much of the outline as its edges.
const drawn = SHAPES.map((shape) => {
  const outline = structureShape(shape, 20);
  return `${outline.body}|${outline.detail ?? ""}`;
});
assert.equal(new Set(drawn).size, SHAPES.length, "two shapes draw the same outline");

// And the plain bodies may collide at most where the detail carries the difference.
const bodies = SHAPES.map((shape) => structureShape(shape, 20).body);
assert.ok(
  new Set(bodies).size >= SHAPES.length - 1,
  `${SHAPES.length - new Set(bodies).size} shapes lean entirely on their detail lines`,
);

console.log("structure.check ok");
