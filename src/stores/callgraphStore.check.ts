// npx esbuild src/stores/callgraphStore.check.ts --bundle --platform=node --outfile=/tmp/c.cjs && node /tmp/c.cjs
import assert from "node:assert/strict";
import { toRepoRelative, buildFlow } from "./callgraphStore";

const DIR = "/Users/me/repo";

assert.equal(toRepoRelative(`${DIR}/src/a.ts`, DIR), "src/a.ts");
assert.equal(toRepoRelative(`file://${DIR}/src/a.ts`, DIR), "src/a.ts");
assert.equal(toRepoRelative("./src/a.ts", DIR), "src/a.ts");
assert.equal(toRepoRelative("src/a.ts", DIR), "src/a.ts");
assert.equal(toRepoRelative("  src/a.ts  ", DIR), "src/a.ts");
assert.equal(toRepoRelative("/elsewhere/x.ts", DIR), "/elsewhere/x.ts");
assert.equal(toRepoRelative(`${DIR}-other/x.ts`, DIR), `${DIR}-other/x.ts`);

const pairs = (f: ReturnType<typeof buildFlow>) =>
  f.edges.map((e) => `${e.source}>${e.target}`).sort();

// Array order is the spine.
const linear = buildFlow(
  [{ label: "One" }, { label: "Two" }, { label: "Three" }],
  DIR,
);
assert.deepEqual(linear.steps.map((s) => s.id), ["step-1", "step-2", "step-3"]);
assert.deepEqual(pairs(linear), ["step-1>step-2", "step-2>step-3"]);

// `next` replaces the spine edge, so a fork does not also fall through.
const forked = buildFlow(
  [
    { id: "check", label: "Check cache", next: ["hit", "miss"] },
    { id: "hit", label: "Serve cached", next: [] },
    { id: "miss", label: "Fetch" },
    { id: "done", label: "Respond" },
  ],
  DIR,
);
assert.deepEqual(pairs(forked), ["check>hit", "check>miss", "miss>done"]);

// Edges to unknown ids are dropped; self-edges and duplicates never appear.
const bogus = buildFlow(
  [
    { id: "a", label: "A", next: ["nope", "a", "b", "b"] },
    { id: "b", label: "B", next: [] },
  ],
  DIR,
);
assert.deepEqual(pairs(bogus), ["a>b"]);

// Unlabelled and duplicate-id steps are dropped, and the spine closes over the gap.
const messy = buildFlow(
  [{ id: "a", label: "A" }, { label: "  " }, { id: "a", label: "Dupe" }, { id: "b", label: "B" }],
  DIR,
);
assert.deepEqual(messy.steps.map((s) => s.id), ["a", "b"]);
assert.deepEqual(pairs(messy), ["a>b"]);

// Files are normalised and non-strings dropped; description is trimmed to undefined.
const withFiles = buildFlow(
  [{ label: "Step", description: "   ", files: [`${DIR}/src/a.ts`, "./src/b.ts", 7 as any, ""] }],
  DIR,
);
assert.deepEqual(withFiles.steps[0].files, ["src/a.ts", "src/b.ts"]);
assert.equal(withFiles.steps[0].description, undefined);

// A single step is a valid flow with no edges.
assert.deepEqual(pairs(buildFlow([{ label: "Only" }], DIR)), []);
assert.deepEqual(buildFlow([], DIR).steps, []);

console.log("callgraphStore checks passed");
