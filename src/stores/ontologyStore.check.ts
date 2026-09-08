// The store reaches editorStore, which reads window.env at module scope, hence the banner:
// npx esbuild src/stores/ontologyStore.check.ts --bundle --platform=node --format=esm --banner:js='globalThis.window={env:{},store:{write:async()=>{},read:async()=>null}};globalThis.document={documentElement:{toggleAttribute(){}},addEventListener(){}};globalThis.addEventListener=()=>{};' --outfile=/tmp/os.mjs && node /tmp/os.mjs
import assert from "node:assert/strict";
import { getDefaultStore } from "jotai";
import { emptyRecord } from "../services/ontology/types";
import { settingsAtom } from "./directoryStore";
import {
  applyComponentsAtom,
  applyContainersAtom,
  applyRelationshipsAtom,
  changeExpandedAtom,
  componentChange,
  isEmptyAtom,
  loadOntologyAtom,
  ontologyAtom,
  ontologyByDirectoryAtom,
  ontologyDirectoryAtom,
  ontologyErrorAtom,
  readOntology,
  persistWorldAtom,
  removeComponentsAtom,
  revealAtom,
  selectNodeAtom,
  selectNodesAtom,
  selectedIdsAtom,
  selectedObjectsAtom,
  territoriesAtom,
  territoryHexesAtom,
  worldAtom,
  type WriteResult,
} from "./ontologyStore";

const store = getDefaultStore();
const DIR = "/repo/quoting";

const applied = (result: WriteResult): number => {
  assert.ok(!("error" in result), "error" in result ? result.error : "");
  return (result as { applied: number }).applied;
};

const rejected = (result: WriteResult): string => {
  assert.ok("error" in result, "expected a rejection");
  return (result as { error: string }).error;
};

// A write for a repo the user is not looking at still lands: the model belongs to the
// directory, not to whatever workspace happens to be open.
assert.equal(store.get(ontologyDirectoryAtom), "");
assert.equal(
  applied(
    store.set(applyComponentsAtom, {
      directory: DIR + "/",
      sessionId: "s1",
      components: [
        { id: "submitquote", type: "function", name: "submitQuote()", codeReferences: ["src/quote.ts:42"] },
        { id: "carrier_quotes", type: "db_table", name: "carrier_quotes" },
      ],
    }),
  ),
  2,
);
// The trailing slash is not a second repo.
assert.ok(store.get(ontologyByDirectoryAtom)[DIR]);
assert.equal(store.get(ontologyAtom), null, "nothing is on screen until a directory is open");

applied(
  store.set(applyContainersAtom, {
    directory: DIR,
    sessionId: "s1",
    containers: [
      { id: "quoting", name: "Quoting" },
      {
        id: "submission",
        name: "Carrier Submission",
        parentId: "quoting",
        componentIds: ["submitquote", "carrier_quotes"],
        outputPorts: [{ name: "Quote Received", componentIds: ["submitquote"] }],
      },
    ],
  }),
);
applied(
  store.set(applyRelationshipsAtom, {
    directory: DIR,
    sessionId: "s1",
    relationships: [{ source: "submitquote", target: "carrier_quotes", type: "writes" }],
  }),
);

// A rejection reaches the canvas as well as the caller, or the user stares at a graph
// with no reason for why it did not change.
store.set(ontologyErrorAtom, null);
assert.match(
  rejected(store.set(applyComponentsAtom, { directory: DIR, sessionId: null, components: [{ id: "x", type: "widget", name: "X" }] })),
  /No such ontology type/,
);
assert.equal(store.get(ontologyErrorAtom), null, "the store does not set the banner; the bridge does");
assert.match(rejected(store.set(applyContainersAtom, { directory: "", sessionId: null, containers: [] })), /cwd is required/);

// Reading hands back the hierarchy as contains rows too.
const read = readOntology(DIR);
assert.ok(read.record);
assert.ok(read.containsRows.some((r) => r.id === "submission|contains|submitquote"));
assert.ok(read.containsRows.some((r) => r.id === "quoting|contains|submission"));

// ---- Now the user opens that repo ----

store.set(settingsAtom, { ...store.get(settingsAtom), directory: DIR });
assert.equal(store.get(ontologyDirectoryAtom), DIR);
assert.equal(store.get(isEmptyAtom), false);

// Everything the model holds has been given ground to stand on, inside the territory
// that owns it.
const world = store.get(worldAtom);
const places = store.get(territoriesAtom);
assert.ok(places.has("quoting"), "a container is territory");
for (const id of ["submitquote", "carrier_quotes"]) {
  const at = world.placements[id];
  assert.ok(at, `${id} was never given a parcel`);
  assert.ok(world.owners[`${at.q},${at.r}`], `${id} stands on unclaimed land`);
}
// The container that holds the work owns the land; the one that only holds containers
// is a grouping, and takes no parcel it would leave empty.
assert.ok(store.get(territoryHexesAtom).get("submission")!.length > 0);
assert.ok(!store.get(territoryHexesAtom).get("quoting"), "a grouping claims no land of its own");
assert.ok(!world.homes.quoting, "and is not marked as a place either");

// The ground survives the session that handed it out.
store.set(persistWorldAtom);
const kept = store.get(ontologyAtom)!.world!;
assert.deepEqual(kept.placements, world.placements, "the world has to be persisted as drawn");

// Rebuilding never moves anything: this is the whole of spatial memory.
assert.deepEqual(store.get(worldAtom).placements, world.placements);

// Selecting a component opens the chain above it in the panel, or the click looks like
// it did nothing.
store.set(changeExpandedAtom, { collapse: ["quoting", "submission"] });
store.set(revealAtom, "submitquote");
assert.deepEqual(store.get(ontologyAtom)!.expanded.sort(), ["quoting", "submission"]);

store.set(selectNodeAtom, { id: "submitquote" });
assert.deepEqual(
  store.get(selectedObjectsAtom).map((p) => (p.kind === "component" ? p.component.id : p.container.id)),
  ["submitquote"],
);
store.set(selectNodeAtom, { id: "submission", additive: true });
assert.equal(store.get(selectedObjectsAtom).length, 2);
store.set(selectNodeAtom, { id: "submission", additive: true });
assert.equal(store.get(selectedObjectsAtom).length, 1, "additive click twice takes it back off");

// Removing a component takes it out of the container, the port and the selection.
applied(store.set(removeComponentsAtom, { directory: DIR, ids: ["submitquote"] }));
const after = store.get(ontologyAtom)!;
assert.equal(after.components.submitquote, undefined);
assert.deepEqual(after.containers.submission.componentIds, ["carrier_quotes"]);
assert.deepEqual(after.containers.submission.ports[0].componentIds, []);
assert.deepEqual(Object.keys(after.relationships), []);
assert.deepEqual(after.selected, []);

// ---- What the branch is touching ----

assert.equal(componentChange([{ path: "src/a.ts" }], { "src/a.ts": "changed" }), "changed");
assert.equal(componentChange([{ path: "src/a.ts" }], { "src/a.ts": "new" }), "new");
assert.equal(componentChange([{ path: "src/a.ts" }], { "src/b.ts": "new" }), null);
assert.equal(componentChange([], {}), null);

// ---- A saved file comes back ----

const saved = { records: { [DIR]: store.get(ontologyByDirectoryAtom)[DIR] } };
store.set(ontologyByDirectoryAtom, {});
(globalThis as any).window.store.read = async () => JSON.parse(JSON.stringify(saved));
await store.set(loadOntologyAtom);
const revived = store.get(ontologyAtom)!;
assert.deepEqual(Object.keys(revived.containers).sort(), ["quoting", "submission"]);
assert.deepEqual(Object.keys(revived.components), ["carrier_quotes"]);
assert.deepEqual(revived.expanded.sort(), ["quoting", "submission"], "the level the user was reading at comes back");

// A file that is not there at all leaves an empty model rather than throwing.
(globalThis as any).window.store.read = async () => null;
store.set(ontologyByDirectoryAtom, {});
await store.set(loadOntologyAtom);
assert.equal(store.get(isEmptyAtom), true);

// ---- Pointing at a model nobody is looking at ----

// The user switches repo while a claude is still working in the one they left. What that
// claude points at has to land in the model it named, not in whichever one is on screen.
const HERE = "/repo/billing";
const there = store.get(ontologyByDirectoryAtom)[DIR];
store.set(ontologyByDirectoryAtom, { [DIR]: { ...there, selected: [] }, [HERE]: emptyRecord() });
store.set(settingsAtom, { ...store.get(settingsAtom), directory: HERE });
assert.equal(store.get(ontologyDirectoryAtom), HERE, "the window is on the other repo");

store.set(selectNodesAtom, { ids: ["carrier_quotes"], directory: DIR });
const apart = store.get(ontologyByDirectoryAtom);
assert.deepEqual(apart[DIR].selected, ["carrier_quotes"], "pointing at a repo selects in that repo");
assert.deepEqual(apart[HERE].selected, [], "and never in the one that happens to be on screen");
// Nothing is queued and nothing expires: the selection belongs to the record, so it is
// simply there when the user switches back.
assert.deepEqual(store.get(selectedIdsAtom), new Set(), "what is on screen is unchanged");
store.set(settingsAtom, { ...store.get(settingsAtom), directory: DIR });
assert.deepEqual(store.get(selectedIdsAtom), new Set(["carrier_quotes"]), "and waiting on arrival");

console.log("ontologyStore.check ok");
