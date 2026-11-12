import { atom, getDefaultStore } from "jotai";
import Fuse from "fuse.js";
import {
  claudePidOf,
  columnsStateAtom,
  focusedTerminalAtom,
  moveTabToGroupAtom,
  openFileAtLineAtom,
  openFileAtom,
  openTerminalAtom,
  terminalStatusAtom,
} from "./editorStore";
import { settingsAtom } from "./directoryStore";
import { getChangedFiles, type FileChange } from "../services/git/gitStatusOperations";
import { bracketedPaste, buildAskPrompt, forkCommand } from "../services/ontology/prompt";
import { TYPE_FAMILY, type Family } from "../services/ontology/visuals";
import { flowGaps, flowOf, type Flow } from "../services/world/flow";
import { layersOf } from "../services/world/gravity";
import { journeyOf, spineOf } from "../services/world/journey";
import { hexesByTerritory, ownerOf, pin, placeWorld, territories, withOutside } from "../services/world/place";
import { formSites, type Sites } from "../services/world/site";
import { portGates, routeAll, type Gate } from "../services/world/route";
import {
  asRecord,
  bandsOf,
  flowBands,
  type Depth,
} from "../services/world/scope";
import { emptyWorld, type World } from "../services/world/types";
import {
  applyComponents,
  applyContainers,
  applyDraft,
  applyRelationships,
  containsRows,
  removeComponentsFrom,
  removeContainersFrom,
  removeRelationshipsFrom,
  reviveRecord,
  toRepoRelative,
  trimSlash,
  type Applied,
} from "../services/ontology/normalize";
import {
  TYPE_LABELS,
  emptyRecord,
  type CodeReference,
  type Component,
  type Container,
  type LifecycleState,
  type OntologyRecord,
  type OntologyType,
  type Viewport,
  type XY,
} from "../services/ontology/types";

// The model belongs to the repo, not to the session that drew it: a plan written by
// one claude is the same model the next one implements. Session identity survives
// only as attribution on each object.

export const ontologyByDirectoryAtom = atom<Record<string, OntologyRecord>>({});

export const ontologyDirectoryAtom = atom((get) => trimSlash(get(settingsAtom).directory));

export const ontologyAtom = atom<OntologyRecord | null>((get) => {
  const dir = get(ontologyDirectoryAtom);
  return dir ? get(ontologyByDirectoryAtom)[dir] ?? null : null;
});

// Picking something rewrites the record, so the map's whole derivation -- sites, ground,
// doors, roads -- would be recomputed on every click. Selection changes none of the
// values those are built from, and a record write keeps the maps it did not touch, so
// identical maps mean the last answer still stands.
let lastShape: OntologyRecord | null = null;

export const ontologyShapeAtom = atom<OntologyRecord | null>((get) => {
  const record = get(ontologyAtom);
  if (!record) return null;
  if (
    lastShape &&
    lastShape.containers === record.containers &&
    lastShape.components === record.components &&
    lastShape.relationships === record.relationships &&
    lastShape.world === record.world
  )
    return lastShape;
  lastShape = record;
  return record;
});

export const ontologyErrorAtom = atom<string | null>(null);

function writeAt(directory: string, patch: (rec: OntologyRecord) => OntologyRecord) {
  const store = getDefaultStore();
  const all = store.get(ontologyByDirectoryAtom);
  const current = all[directory] ?? emptyRecord();
  const next = patch(current);
  // A write that changes nothing still invalidates every derived atom, and a listener
  // that writes back on each render turns that into an unbounded re-render loop.
  if (next === current) return;
  store.set(ontologyByDirectoryAtom, { ...all, [directory]: next });
  debouncedSaveOntology();
}

function writeHere(get: (a: typeof ontologyDirectoryAtom) => string, patch: (rec: OntologyRecord) => OntologyRecord) {
  const directory = get(ontologyDirectoryAtom);
  if (!directory) return;
  writeAt(directory, patch);
}

// ---- Writes from the MCP ----

export type WriteResult = { error: string } | { applied: number; notes: string[] };

function runWrite(directory: unknown, run: (rec: OntologyRecord) => Applied): WriteResult {
  const dir = trimSlash(directory);
  if (!dir) return { error: "cwd is required: it is which repo's model this is." };
  const store = getDefaultStore();
  const result = run(store.get(ontologyByDirectoryAtom)[dir] ?? emptyRecord());
  if ("error" in result) return result;
  writeAt(dir, () => result.record);
  return { applied: result.applied, notes: result.notes };
}

type Write<T> = { directory: unknown; sessionId: string | null } & T;

export const applyContainersAtom = atom(
  null,
  (_get, _set, p: Write<{ containers: unknown }>): WriteResult =>
    runWrite(p.directory, (rec) => applyContainers(rec, p.containers, p.sessionId)),
);

export const applyComponentsAtom = atom(
  null,
  (_get, _set, p: Write<{ components: unknown }>): WriteResult =>
    runWrite(p.directory, (rec) => applyComponents(rec, p.components, trimSlash(p.directory), p.sessionId)),
);

export const applyRelationshipsAtom = atom(
  null,
  (_get, _set, p: Write<{ relationships: unknown }>): WriteResult =>
    runWrite(p.directory, (rec) => applyRelationships(rec, p.relationships, p.sessionId)),
);

export const removeContainersAtom = atom(
  null,
  (_get, _set, p: { directory: unknown; ids: unknown; withComponents?: boolean }): WriteResult =>
    runWrite(p.directory, (rec) => removeContainersFrom(rec, p.ids, !!p.withComponents)),
);

export const removeComponentsAtom = atom(
  null,
  (_get, _set, p: { directory: unknown; ids: unknown }): WriteResult =>
    runWrite(p.directory, (rec) => removeComponentsFrom(rec, p.ids)),
);

export const removeRelationshipsAtom = atom(
  null,
  (_get, _set, p: { directory: unknown; relationships: unknown }): WriteResult =>
    runWrite(p.directory, (rec) => removeRelationshipsFrom(rec, p.relationships)),
);

// What a read hands back: the stored graph, the contains rows the hierarchy stands for
// so a caller that diffs its writes against a read sees no difference, and the sites the
// graph forms -- which repo the question is about, not which one is on screen.
export function readOntology(directory: unknown) {
  const dir = trimSlash(directory);
  const store = getDefaultStore();
  const record = store.get(ontologyByDirectoryAtom)[dir] ?? null;
  return {
    directory: dir,
    record,
    containsRows: record ? containsRows(record) : [],
    sites: record ? formSites(record, ownerOf(record), record.world) : null,
    layers: record ? layersOf(record) : null,
    flow: record ? flowOf(record, journeyOf(record)) : null,
  };
}

// ---- Derived views ----

export const containersAtom = atom((get) => get(ontologyAtom)?.containers ?? {});
export const componentsAtom = atom((get) => get(ontologyAtom)?.components ?? {});
export const relationshipsAtom = atom((get) => get(ontologyAtom)?.relationships ?? {});
export const expandedAtom = atom((get) => get(ontologyAtom)?.expanded ?? []);

export const isEmptyAtom = atom((get) => {
  const record = get(ontologyAtom);
  return !record || (!Object.keys(record.containers).length && !Object.keys(record.components).length);
});

// ---- The world ----
// Placement is incremental: it is handed the world the repo already has and only finds
// ground for what has none. Deterministic, so recomputing it never moves anything.

// What each place is about, decided before anything is laid out. The placer, the
// renderer, the inspector and the MCP all read this one value, so "why is this object
// here?" has exactly one answer.
export const sitesAtom = atom<Sites>((get) => {
  const record = get(ontologyShapeAtom);
  return record
    ? formSites(record, get(territoryOfAtom), record.world)
    : { sites: [], of: new Map(), unplaced: new Map(), refused: new Map() };
});

export const siteOfAtom = atom((get) => get(sitesAtom).of);

// What the model cannot yet say about why each thing runs. Read, never enforced: a gap
// is a question for whoever is building the model, not something the map papers over.
export const flowAtom = atom((get) => {
  const record = get(ontologyAtom);
  return record ? flowOf(record, journeyOf(record)) : new Map<string, Flow>();
});

export const flowGapsAtom = atom((get) => flowGaps(get(flowAtom)));

export const worldAtom = atom<World>((get) => {
  const record = get(ontologyShapeAtom);
  return record ? placeWorld(record, record.world, get(sitesAtom)) : emptyWorld();
});

const sameWorld = (a: World | null, b: World): boolean => {
  if (!a) return false;
  const placements = Object.keys(b.placements);
  if (Object.keys(a.placements).length !== placements.length) return false;
  if (Object.keys(a.owners).length !== Object.keys(b.owners).length) return false;
  for (const id of placements) {
    const was = a.placements[id];
    const now = b.placements[id];
    if (!was || was.q !== now.q || was.r !== now.r || was.slot !== now.slot) return false;
  }
  for (const [hex, owner] of Object.entries(b.owners)) if (a.owners[hex] !== owner) return false;
  if (Object.keys(a.sites ?? {}).length !== Object.keys(b.sites).length) return false;
  for (const [hex, site] of Object.entries(b.sites)) if (a.sites?.[hex] !== site) return false;
  return true;
};

// Ground the allocator just handed out has to survive the session that saw it.
export const persistWorldAtom = atom(null, (get) => {
  const world = get(worldAtom);
  writeHere(get, (rec) => (sameWorld(rec.world, world) ? rec : { ...rec, world }));
});

export const territoriesAtom = atom((get) => {
  const record = get(ontologyShapeAtom);
  return record
    ? withOutside(territories(record), get(territoryOfAtom))
    : new Map<string, ReturnType<typeof territories> extends Map<string, infer T> ? T : never>();
});

export const territoryOfAtom = atom((get) => {
  const record = get(ontologyShapeAtom);
  return record ? ownerOf(record) : new Map<string, string>();
});

export const territoryHexesAtom = atom((get) => hexesByTerritory(get(worldAtom)));

// Where each container's declared ways in and out stand on the ground. Crossings are
// laid through these, so the gates have to be known before the roads are.
export const gatesAtom = atom((get) => {
  const record = get(ontologyShapeAtom);
  return record ? portGates(record, get(worldAtom)) : new Map<string, Gate>();
});

// Every relationship, classified and bundled. Existence, not visibility: nothing is
// dropped here, and no road is laid yet.
export const bandsAtom = atom((get) => {
  const record = get(ontologyShapeAtom);
  return record
    ? bandsOf(record, get(territoryOfAtom), get(territoriesAtom), get(journeyAtom))
    : [];
});

// How far out from what is picked the map is willing to explain. One hop each way is the
// answer to "what flows through this"; anything further is asked for on purpose.
export const reachAtom = atom<Depth>({ up: 1, down: 1 });

// Moving an object by hand makes it authoritative; the allocator never overrules it.
export const pinPlacementAtom = atom(
  null,
  (get, _set, payload: { id: string; q: number; r: number; slot: number }) => {
    const world = get(worldAtom);
    writeHere(get, (rec) => ({
      ...rec,
      world: pin(world, payload.id, payload.q, payload.r, payload.slot),
    }));
  },
);

// ---- Draft: architecture the user proposes by hand ----

// What the next click on the map would put down. Arming this changes nothing that
// renders: the map only moves when something is actually placed on it.
export const draftAtom = atom<{ type: OntologyType; name: string } | null>(null);

// A drop is one write, not three. The component, the container that now holds it and the
// pin that makes the chosen parcel authoritative all have to land before the world is
// laid out again -- site formation reads the pin to decide the thing is its own anchor,
// so a pin arriving after the rebuild would be a hex too late.
export const dropDraftAtom = atom(
  null,
  (get, _set, payload: { type: OntologyType; name: string; q: number; r: number }): WriteResult => {
    const directory = get(ontologyDirectoryAtom);
    const world = get(worldAtom);
    return runWrite(directory, (rec) => applyDraft(rec, payload, trimSlash(directory), world));
  },
);

// ---- Trace: the same world, with one run through it lit up ----

export type Trace = { rootId: string; depth: number };

// Where the software begins, what happens next, and where it ends. Derived from the
// relationships every time the model changes -- never authored, never stored.
export const journeyAtom = atom((get) => {
  const record = get(ontologyShapeAtom);
  return record ? journeyOf(record) : null;
});

// The journey read as geography: which territories the story runs through, in order,
// and which stand beside it. The map's visual hierarchy is built on this.
export const spineAtom = atom((get) => {
  const record = get(ontologyShapeAtom);
  const journey = get(journeyAtom);
  if (!record || !journey) return null;
  return spineOf(record, journey, get(territoryOfAtom), get(territoriesAtom));
});

// The overlay. The world does not move for it: it is the same map, read as a story.
export const journeyModeAtom = atom(false);

export const traceAtom = atom<Trace | null>(null);

export const traceStepsAtom = atom((get) => {
  const trace = get(traceAtom);
  const record = get(ontologyAtom);
  if (!trace || !record) return null;
  // One graph hop at a time, following direction, so the user walks the route rather
  // than being handed the whole neighbourhood.
  const reach = new Map<string, number>([[trace.rootId, 0]]);
  let frontier = [trace.rootId];
  for (let hop = 1; hop <= trace.depth; hop++) {
    const next: string[] = [];
    for (const rel of Object.values(record.relationships)) {
      if (frontier.includes(rel.source) && !reach.has(rel.target)) {
        reach.set(rel.target, hop);
        next.push(rel.target);
      }
      if (frontier.includes(rel.target) && !reach.has(rel.source)) {
        reach.set(rel.source, hop);
        next.push(rel.source);
      }
    }
    if (!next.length) break;
    frontier = next;
  }
  return reach;
});

// The exact runs the current selection is owed, un-aggregated and off the resting map.
// A handful of edges, so routing them on every selection change stays cheap.
// What the pointer is resting on. Hover asks "what is this"; the map answers by lighting
// the thing and what it works with. Written on a short delay so travelling across the
// world does not route a road per frame.
export const hoveredIdAtom = atom<string | null>(null);

// What is picked, as things that stand on the map. Picking a region is picking everything
// in it, so a region explains its own flow the way a single structure does.
export const flowAnchorsAtom = atom((get) => {
  const asked = get(askedIdsAtom);
  if (!asked.size) return asked;
  const owner = get(territoryOfAtom);
  const out = new Set(asked);
  for (const [id, place] of owner) if (asked.has(place)) out.add(id);
  return out;
});

export const detailBandsAtom = atom((get) =>
  flowBands(get(bandsAtom), {
    anchors: get(flowAnchorsAtom),
    traceSteps: get(traceStepsAtom),
    depth: get(reachAtom),
  }),
);

export const detailRoutesAtom = atom((get) => {
  const record = get(ontologyShapeAtom);
  const detail = get(detailBandsAtom);
  if (!record || !detail.length) return [];
  // The doors stay the full record's doors, so nothing pops in and out as the selection
  // moves, and a revealed run leaves by the same gate it would have anyway.
  return routeAll(asRecord(record, detail), get(worldAtom), get(sitesAtom), get(gatesAtom));
});

// ---- What is drawn, which is never what exists ----

export const hiddenFamiliesAtom = atom<Set<Family>>(new Set<Family>());

export const hiddenIdsAtom = atom((get) => {
  const hidden = get(hiddenFamiliesAtom);
  const record = get(ontologyAtom);
  if (!hidden.size || !record) return new Set<string>();
  const out = new Set<string>();
  for (const component of Object.values(record.components))
    if (hidden.has(TYPE_FAMILY[component.type])) out.add(component.id);
  return out;
});

// Where the camera has been asked to go. Search and reveal both write it; nothing here
// changes a coordinate, only what is looked at.
export const cameraTargetAtom = atom<{ id: string; at: number } | null>(null);

export const rootContainersAtom = atom((get) =>
  Object.values(get(containersAtom))
    .filter((c) => !c.parentId)
    .sort((a, b) => a.name.localeCompare(b.name)),
);

export const childContainersAtom = atom((get) => {
  const byParent = new Map<string, Container[]>();
  for (const c of Object.values(get(containersAtom))) {
    if (!c.parentId) continue;
    const list = byParent.get(c.parentId) ?? [];
    list.push(c);
    byParent.set(c.parentId, list);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return byParent;
});

export const unassignedComponentsAtom = atom((get) => {
  const owned = new Set(Object.values(get(containersAtom)).flatMap((c) => c.componentIds));
  return Object.values(get(componentsAtom)).filter((c) => !owned.has(c.id) && !c.parentId);
});

// ---- Selection ----

export const selectedIdsAtom = atom((get) => new Set(get(ontologyAtom)?.selected ?? []));

// What the user has asked about, however they asked: picked, or simply pointed at.
export const askedIdsAtom = atom((get) => {
  const asked = new Set(get(selectedIdsAtom));
  const hovered = get(hoveredIdAtom);
  if (hovered) asked.add(hovered);
  return asked;
});

export type Picked =
  | { kind: "container"; container: Container }
  | { kind: "component"; component: Component };

export const selectedObjectsAtom = atom<Picked[]>((get) => {
  const record = get(ontologyAtom);
  if (!record) return [];
  return record.selected.flatMap((id): Picked[] => {
    const container = record.containers[id];
    if (container) return [{ kind: "container", container }];
    const component = record.components[id];
    return component ? [{ kind: "component", component }] : [];
  });
});

export const selectNodeAtom = atom(
  null,
  (get, _set, payload: { id: string; additive?: boolean }) => {
    writeHere(get, (rec) => {
      const has = rec.selected.includes(payload.id);
      const selected = payload.additive
        ? has
          ? rec.selected.filter((id) => id !== payload.id)
          : [...rec.selected, payload.id]
        : has && rec.selected.length === 1
          ? []
          : [payload.id];
      return { ...rec, selected };
    });
  },
);

// Which repo's selection, not which repo is on screen: pointing at something in a model
// nobody is looking at still has to land in that model rather than in this one.
export const selectNodesAtom = atom(
  null,
  (get, _set, payload: { ids: string[]; directory?: string }) => {
    const directory = trimSlash(payload.directory) || get(ontologyDirectoryAtom);
    if (!directory) return;
    writeAt(directory, (rec) => {
      const next = [...new Set(payload.ids)];
      const held = new Set(rec.selected);
      return next.length === held.size && next.every((id) => held.has(id))
        ? rec
        : { ...rec, selected: next };
    });
  },
);

export const clearSelectionAtom = atom(null, (get) => {
  writeHere(get, (rec) => (rec.selected.length ? { ...rec, selected: [] } : rec));
});

// The panel's tree still opens and closes. Nothing on the map does: land does not fold.
export const toggleExpandedAtom = atom(null, (get, _set, id: string) => {
  writeHere(get, (rec) => ({
    ...rec,
    expanded: rec.expanded.includes(id)
      ? rec.expanded.filter((x) => x !== id)
      : [...rec.expanded, id],
  }));
});

export const changeExpandedAtom = atom(
  null,
  (get, _set, payload: { expand?: string[]; collapse?: string[]; directory?: string }) => {
    const directory = trimSlash(payload.directory) || get(ontologyDirectoryAtom);
    if (!directory) return;
    writeAt(directory, (rec) => {
      const next = new Set(rec.expanded);
      for (const id of payload.expand ?? []) if (rec.containers[id] || rec.components[id]) next.add(id);
      for (const id of payload.collapse ?? []) next.delete(id);
      return { ...rec, expanded: [...next] };
    });
  },
);

// Opening a container whose parent is shut shows nothing, so opening one opens the
// whole chain above it -- the alternative is a click that appears to do nothing.
export const revealAtom = atom(null, (get, _set, id: string) => {
  const record = get(ontologyAtom);
  if (!record) return;
  const chain: string[] = [];
  // A component's own ancestors are landmarks you have to be inside before you can see
  // it -- a column is only reachable through its table.
  let component: string | null = record.components[id] ? id : null;
  const walked = new Set<string>();
  while (component && !walked.has(component)) {
    walked.add(component);
    const parent = record.components[component]?.parentId ?? null;
    component = parent && record.components[parent] ? parent : null;
    if (component) chain.push(component);
  }
  let at: string | null = record.containers[id] ? id : findOwner(record, id);
  const seen = new Set<string>();
  while (at && !seen.has(at)) {
    seen.add(at);
    chain.push(at);
    at = record.containers[at]?.parentId ?? null;
  }
  writeHere(get, (rec) => ({ ...rec, expanded: [...new Set([...rec.expanded, ...chain])] }));
});

export const expandAllAtom = atom(null, (get) => {
  writeHere(get, (rec) => ({ ...rec, expanded: Object.keys(rec.containers) }));
});

export const collapseAllAtom = atom(null, (get) => {
  writeHere(get, (rec) => ({ ...rec, expanded: [] }));
});

function findOwner(record: OntologyRecord, componentId: string): string | null {
  let at: string | null = componentId;
  const seen = new Set<string>();
  while (at && !seen.has(at)) {
    seen.add(at);
    const owner = Object.values(record.containers).find((c) => c.componentIds.includes(at!));
    if (owner) return owner.id;
    at = record.components[at]?.parentId ?? null;
  }
  return null;
}

export { findOwner as ownerOfComponent };

// ---- Camera and hand-placed nodes ----

export const viewportAtom = atom(
  (get) => get(ontologyAtom)?.viewport ?? null,
  (get, _set, viewport: Viewport) => {
    // An empty canvas's camera is not worth keeping: it would hand the next graph a
    // viewpoint framing nothing.
    if (get(isEmptyAtom)) return;
    writeHere(get, (rec) => ({ ...rec, viewport }));
  },
);

export const nodePositionsAtom = atom(
  (get) => get(ontologyAtom)?.positions ?? null,
  (get, _set, positions: Record<string, XY>) => {
    writeHere(get, (rec) => ({ ...rec, positions: { ...(rec.positions ?? {}), ...positions } }));
  },
);

export const clearPositionsAtom = atom(null, (get) => {
  writeHere(get, (rec) => ({ ...rec, positions: null }));
});

// ---- Search and filters ----

export const searchQueryAtom = atom("");
export const stateFilterAtom = atom<Set<LifecycleState>>(new Set<LifecycleState>());
export const sessionFilterAtom = atom<string | null>(null);

export const searchIndexAtom = atom((get) => {
  const record = get(ontologyAtom);
  if (!record) return null;
  const records = [
    ...Object.values(record.containers).map((c) => ({
      id: c.id,
      name: c.name,
      prose: [c.purpose, c.description, c.reasoning].filter(Boolean).join(" "),
      kind: "container",
      code: c.ports.map((p) => p.name).join(" "),
    })),
    ...Object.values(record.components).map((c) => ({
      id: c.id,
      name: c.name,
      prose: c.description ?? "",
      kind: TYPE_LABELS[c.type],
      code: c.codeReferences.map((r) => r.path).join(" "),
    })),
  ];
  return new Fuse(records, {
    includeScore: false,
    threshold: 0.35,
    ignoreLocation: true,
    keys: [
      { name: "name", weight: 3 },
      // The type is how you find a thing you remember by its mechanism rather than
      // by its name -- "every worker", "the cron".
      { name: "kind", weight: 2 },
      { name: "prose", weight: 1 },
      { name: "code", weight: 1 },
    ],
  });
});

// null means nothing is filtering: the canvas draws everything at full strength.
export const filteredIdsAtom = atom<Set<string> | null>((get) => {
  const record = get(ontologyAtom);
  if (!record) return null;
  const query = get(searchQueryAtom).trim();
  const states = get(stateFilterAtom);
  const session = get(sessionFilterAtom);
  if (!query && !states.size && !session) return null;

  let ids: Set<string> | null = null;
  if (query) {
    const index = get(searchIndexAtom);
    ids = new Set(index ? index.search(query).map((hit) => hit.item.id) : []);
  }

  const keep = (id: string) => {
    if (ids && !ids.has(id)) return false;
    const container = record.containers[id];
    const component = record.components[id];
    if (states.size && !states.has((container ?? component)!.state)) return false;
    if (session && (container ?? component)!.sessionId !== session) return false;
    return true;
  };

  const out = new Set<string>();
  for (const id of [...Object.keys(record.containers), ...Object.keys(record.components)])
    if (keep(id)) out.add(id);
  return out;
});

// ---- Claude's pointer ----

export type Highlight = { directory: string; ids: string[]; note: string | null };

export const highlightAtom = atom<Highlight | null>(null);

const activeHighlightAtom = atom((get) => {
  const highlight = get(highlightAtom);
  return highlight && highlight.directory === get(ontologyDirectoryAtom) ? highlight : null;
});

export const highlightedIdsAtom = atom((get) => new Set(get(activeHighlightAtom)?.ids ?? []));
export const highlightNoteAtom = atom((get) => get(activeHighlightAtom)?.note ?? null);

// ---- What the branch changes ----
// Not persisted: it is a read of the working tree, stale the moment it is saved.

export const changedFilesAtom = atom<Record<string, FileChange>>({});

export const refreshChangedFilesAtom = atom(null, async (get, set) => {
  set(changedFilesAtom, await getChangedFiles(get(ontologyDirectoryAtom)));
});

// A component made entirely of files this branch adds is new work; one that touches
// a file that already existed is a change to something. Files the branch leaves
// alone say nothing either way, so they do not count against it.
export function componentChange(
  refs: CodeReference[],
  changed: Record<string, FileChange>,
): FileChange | null {
  let sawNew = false;
  for (const ref of refs) {
    const change = changed[ref.path];
    if (change === "changed") return "changed";
    if (change === "new") sawNew = true;
  }
  return sawNew ? "new" : null;
}

// Code references are stored repo-relative for display; main.js resolves a relative
// path against wherever Electron was launched, which is rarely the repo.
export const openCodeRefAtom = atom(
  null,
  (get, set, payload: { ref: CodeReference; background?: boolean }) => {
    const dir = get(ontologyDirectoryAtom);
    const path = payload.ref.path;
    const filePath = !dir || path.startsWith("/") ? path : `${dir}/${path}`;
    if (payload.ref.line)
      return set(openFileAtLineAtom, { filePath, line: payload.ref.line, column: 1 });
    return set(openFileAtom, { filePath, background: !!payload.background });
  },
);

export { toRepoRelative };

// ---- Asking about the selection ----

export const liveSessionsAtom = atom<ClaudeSession[]>([]);

export const activeSessionAtom = atom<ClaudeSession | null>((get) => {
  const live = get(liveSessionsAtom);
  const terminal = get(focusedTerminalAtom);
  const pid = terminal ? claudePidOf(get(terminalStatusAtom)[terminal]) : null;
  const focused = pid ? live.find((s) => s.pid === pid) : null;
  if (focused) return focused;
  const here = get(ontologyDirectoryAtom);
  const inRepo = live.filter((s) => trimSlash(s.cwd) === here);
  return inRepo.length === 1 ? inRepo[0] : null;
});

// The Bolt terminal running the active session, if Bolt is hosting it at all. pid
// comes from the live listing, never one captured earlier: a resumed claude keeps
// its sessionId and gets a new process.
export const hostTerminalAtom = atom((get) => {
  const active = get(activeSessionAtom);
  if (!active) return null;
  const hit = Object.entries(get(terminalStatusAtom)).find(
    ([, info]) => claudePidOf(info) === active.pid,
  );
  return hit ? { sessionId: hit[0], busy: hit[1].status === "agent" } : null;
});

export type AskMode = "same" | "fork";

// Not persisted: the choice is per-question, and "same" is the right default to come
// back to. Kept in an atom only so the toggle survives a re-render.
export const askModeAtom = atom<AskMode>("same");

function findTerminalTab(
  state: { groups: { id: string; tabs: { terminalSessionId?: string }[] }[] },
  sessionId: string,
): { groupId: string; index: number } | null {
  for (const group of state.groups) {
    const index = group.tabs.findIndex((t) => t.terminalSessionId === sessionId);
    if (index !== -1) return { groupId: group.id, index };
  }
  return null;
}

export const askAboutAtom = atom(
  null,
  async (get, set, payload: { ids: string[]; question: string; mode: AskMode }) => {
    const record = get(ontologyAtom);
    const active = get(activeSessionAtom);
    const host = get(hostTerminalAtom);
    const directory = get(ontologyDirectoryAtom);
    if (!record || !active || !host || !directory || !payload.question.trim()) return false;

    const prompt = buildAskPrompt(record, payload.ids, payload.question, get(sitesAtom));

    // Same session: type it into the terminal already running it. No new tab, no
    // snapshot -- the answer lands in the conversation holding the model.
    if (payload.mode === "same") {
      window.pty.write(host.sessionId, bracketedPaste(prompt) + "\r");
      return true;
    }

    const sessionId = await set(openTerminalAtom, directory);

    // Land it beside the terminal running the parent session rather than wherever
    // the active group happens to be. Two ptys cannot share one tab.
    const state = get(columnsStateAtom);
    const from = findTerminalTab(state, sessionId);
    const to = findTerminalTab(state, host.sessionId);
    if (from && to && from.groupId !== to.groupId) {
      set(moveTabToGroupAtom, {
        fromGroupId: from.groupId,
        tabIndex: from.index,
        toGroupId: to.groupId,
        insertIndex: to.index + 1,
      });
    }

    window.pty.write(sessionId, forkCommand(active.sessionId, prompt) + "\r");
    return true;
  },
);

// ---- Persistence ----

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let ready = false;

export function flushOntologySave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!ready) return;
  window.store.write("bolt.json", { records: getDefaultStore().get(ontologyByDirectoryAtom) });
}

export function debouncedSaveOntology() {
  if (!ready) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushOntologySave, 500);
}

export function initOntologyListeners() {
  window.addEventListener("beforeunload", flushOntologySave);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushOntologySave();
  });
}

export const loadOntologyAtom = atom(null, async (_get, set) => {
  try {
    const saved = await window.store.read("bolt.json");
    const records = saved?.records;
    if (records && typeof records === "object") {
      const kept: Record<string, OntologyRecord> = {};
      for (const [dir, raw] of Object.entries(records as Record<string, unknown>))
        kept[dir] = reviveRecord(raw);
      set(ontologyByDirectoryAtom, kept);
    }
  } catch {
    // A corrupt or missing file just means no model yet.
  }
  ready = true;
});
