import type { OntologyRecord, Relationship } from "../ontology/types";
import { crossings, type Crossing } from "./grammar";
import type { Journey } from "./journey";
import { EXTERNAL_TERRITORY, type Territory } from "./types";

// What a relationship is allowed to cost the map. Existence is the model's business;
// this is the only thing that decides whether a road gets laid for it at all.
export type Scope = "internal" | "flow" | "boundary";

export type Band = {
  // The member actually routed and drawn. Always a real row, never a synthesised edge.
  rel: Relationship;
  scope: Scope;
  from: string;
  to: string;
  members: Relationship[];
  spine: boolean;
  // What happens on this run, when the run is really a transition between two places.
  via: string | null;
};

// A container reads at a glance up to about this many global runs, in and out together.
// Past it the rest are still in the model, just not in the resting view.
export const EDGE_BUDGET = 4;

export const bandTier = (band: Band): "spine" | "flow" | "boundary" =>
  band.scope === "boundary" ? "boundary" : band.spine ? "spine" : "flow";

const byId = (a: Relationship, b: Relationship) => (a.id < b.id ? -1 : 1);

function portComponents(record: OntologyRecord): Set<string> {
  const out = new Set<string>();
  for (const container of Object.values(record.containers))
    for (const port of container.ports) for (const id of port.componentIds) out.add(id);
  return out;
}

export function bandsOf(
  record: OntologyRecord,
  territoryOf: Map<string, string>,
  terr: Map<string, Territory>,
  journey: Journey | null,
): Band[] {
  const spine = journey?.spine ?? new Set<string>();
  const doors = portComponents(record);
  // ownerOf holds what stands on the land, never the land itself, so a container or a
  // capability is its own territory and has to be resolved separately.
  const placeOf = (id: string): string | null =>
    territoryOf.get(id) ?? (terr.has(id) ? id : null);

  const out: Band[] = [];
  const grouped = new Map<string, Crossing[]>();
  const onSpine = (members: Relationship[]) => members.some((m) => spine.has(m.id));

  for (const row of crossings(record)) {
    const from = placeOf(row.rel.source);
    const to = placeOf(row.rel.target);
    if (!from || !to) continue;
    const band = { rel: row.rel, from, to, members: row.members, spine: onSpine(row.members), via: row.via };
    if (from === EXTERNAL_TERRITORY || to === EXTERNAL_TERRITORY) {
      out.push({ ...band, scope: "boundary" });
    } else if (from === to) {
      out.push({ ...band, scope: "internal" });
    } else {
      const at = grouped.get(`${from}>${to}`);
      if (at) at.push(row);
      else grouped.set(`${from}>${to}`, [row]);
    }
  }

  // A run down the spine reads as the journey; one that leaves by a declared door reads
  // as the container talking. Either beats an arbitrary member of the same bundle.
  const rank = (rel: Relationship): number =>
    (spine.has(rel.id) ? 0 : 4) + (doors.has(rel.source) || doors.has(rel.target) ? 0 : 2);

  // The primary journey is read between territories, not between functions: a run is the
  // main road only if it also carries the work to a later stage of the whole system.
  const stage = journey?.territoryOrder ?? new Map<string, number>();
  const onward = (from: string, to: string) => (stage.get(to) ?? 0) > (stage.get(from) ?? 0);

  for (const [pair, rows] of [...grouped].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const [from, to] = pair.split(">");
    const rep = [...rows].sort((a, b) => rank(a.rel) - rank(b.rel) || byId(a.rel, b.rel))[0];
    const members = rows.flatMap((r) => r.members);
    out.push({
      rel: rep.rel,
      scope: "flow",
      from,
      to,
      members,
      spine: onward(from, to) && onSpine(members),
      via: rep.via,
    });
  }

  return out;
}

// The resting map is the journey and nothing else. Every other run exists in the model
// and is drawn when it is asked for -- which is what stops the map being a mesh, and what
// lets a run inside one region be part of the main road instead of a hairline.
export function defaultRoads(bands: Band[]): Band[] {
  const global = bands.filter((b) => b.spine);

  const degree = new Map<string, number>();
  for (const band of global)
    for (const id of [band.from, band.to]) degree.set(id, (degree.get(id) ?? 0) + 1);
  // Dropping a territory's only run draws it as an orphan, which is a worse lie than
  // leaving a busier pair for inspection. Preference only: the budget still decides.
  const sole = (band: Band) => degree.get(band.from) === 1 || degree.get(band.to) === 1;

  // Between two regions first -- that is the journey as an architecture reads it -- then
  // whatever would otherwise be orphaned, then the busiest bundle.
  const ranked = [...global].sort(
    (a, b) =>
      Number(a.scope === "internal") - Number(b.scope === "internal") ||
      Number(sole(b)) - Number(sole(a)) ||
      b.members.length - a.members.length ||
      byId(a.rel, b.rel),
  );

  const out: Band[] = [];
  const used = new Map<string, number>();
  // The outskirts are allowed to be busy: everything not ours stands in the one place,
  // and a fan of vendor lines around the edge is what the perimeter is supposed to be.
  const spent = (id: string) =>
    id !== EXTERNAL_TERRITORY && (used.get(id) ?? 0) >= EDGE_BUDGET;

  for (const band of ranked) {
    // Both ends have to have room. A nine-way star is exactly the mesh the budget is
    // here to stop, so the crowded end decides and the rest wait for inspection.
    if (spent(band.from) || spent(band.to)) continue;
    out.push(band);
    // A run inside one region has both ends in it and is still one run, so it is charged
    // once. Counting it twice was letting a region show half the runs its neighbours do.
    for (const id of new Set([band.from, band.to])) used.set(id, (used.get(id) ?? 0) + 1);
  }
  return out;
}

export type Pick = { selected: Set<string>; traceSteps: Map<string, number> | null };

// What the current selection is owed beyond the resting view: the exact members of every
// bundle it touches, un-aggregated, minus the ones already on the map.
export function detailBands(bands: Band[], roads: Band[], pick: Pick): Band[] {
  const { selected, traceSteps } = pick;
  if (!selected.size && !traceSteps) return [];
  const shown = new Set(roads.map((b) => b.rel.id));

  const touched = (band: Band): boolean => {
    if (traceSteps)
      return band.members.some((m) => traceSteps.has(m.source) && traceSteps.has(m.target));
    if (selected.has(band.from) || selected.has(band.to)) return true;
    return band.members.some((m) => selected.has(m.source) || selected.has(m.target));
  };

  const out: Band[] = [];
  for (const band of bands) {
    if (!touched(band)) continue;
    for (const rel of band.members)
      if (!shown.has(rel.id)) out.push({ ...band, rel, members: [rel] });
  }
  return out;
}

export const asRecord = (record: OntologyRecord, bands: Band[]): OntologyRecord => ({
  ...record,
  relationships: Object.fromEntries(bands.map((b) => [b.rel.id, b.rel])),
});
