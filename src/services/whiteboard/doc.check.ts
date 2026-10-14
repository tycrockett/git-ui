// npx esbuild src/services/whiteboard/doc.check.ts --bundle --platform=node --format=esm --outfile=/tmp/wbdoc.mjs && node /tmp/wbdoc.mjs
import assert from "node:assert/strict";
import { migrateDoc, migrateIndex, pushRevision, repoKey, docPath, codeLink, parseCodeLink, type Revision } from "./doc";

const v0 = migrateDoc({ type: "excalidraw", elements: [{ id: "a" }], appState: { scrollX: 5, scrollY: 6, zoom: { value: 2 } } });
assert.equal(v0.schemaVersion, 1);
assert.deepEqual(v0.viewport, { scrollX: 5, scrollY: 6, zoom: 2 });
assert.equal(v0.elements.length, 1);

const v1 = migrateDoc({ schemaVersion: 1, elements: [], viewport: { scrollX: 1, scrollY: 2, zoom: 1 }, files: { f: {} } });
assert.deepEqual(v1.viewport, { scrollX: 1, scrollY: 2, zoom: 1 });
assert.ok(v1.files.f);

assert.deepEqual(migrateDoc(null).elements, []);
assert.deepEqual(migrateDoc("junk").elements, []);
assert.deepEqual(migrateIndex({ boards: [{ id: "x", name: "X", updatedAt: 1 }, { id: 3 }, null] }).map((b) => b.id), ["x"]);

let revs: Revision[] = [{ ts: 0, name: "keep", elements: [] }];
for (let i = 1; i <= 25; i++) revs = pushRevision(revs, { ts: i, elements: [] }, 20);
assert.equal(revs.length, 21);
assert.equal(revs[0].name, "keep");
assert.equal(revs[1].ts, 6);

assert.notEqual(repoKey("/a/b-c"), repoKey("/a/b_c"));
assert.equal(repoKey("/a/b/"), repoKey("/a/b"));
assert.ok(!docPath("/x/../y", "id").includes(".."));

assert.deepEqual(parseCodeLink(codeLink({ path: "src/a b.ts", line: 12 })), { path: "src/a b.ts", line: 12 });
assert.deepEqual(parseCodeLink(codeLink({ path: "README.md" })), { path: "README.md" });
assert.equal(parseCodeLink("https://x.com"), null);

console.log("doc.check ok");
