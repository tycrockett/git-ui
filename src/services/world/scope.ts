import type { OntologyRecord, Relationship } from "../ontology/types";
import { crossings, provider, receiver, type Crossing } from "./grammar";
import type { Journey } from "./journey";
import { EXTERNAL_TERRITORY, type Territory } from "./types";

// What a relationship is allowed to cost the map. Existence is the model's business;
// this is the only thing that decides whether a road gets laid for it at all.
export type Scope = "internal" | "flow" | "boundary";

// Which way a revealed run travels relative to the thing that was asked about, and
// whether that thing is actually on the run or the run is only there to explain a
// neighbour. Set by the selection view; a resting band has neither.
export type Way = "in" | "out";
export type Reach = "direct" | "context";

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
  way?: Way;
  reach?: Reach;
};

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

// What a selection is owed: this node's immediate directed flow, and nothing else. One
// hop by default -- the predecessors that feed it and the successors it feeds -- because
// the whole transitive graph is what makes the map unreadable. Further hops are asked for
// deliberately and arrive marked as context, so they never compete with the direct runs.

export type Depth = { up: number; down: number };
export type Pick = {
  anchors: Set<string>;
  traceSteps: Map<string, number> | null;
  depth: Depth;
};

// More runs than this around one node stops being an explanation and starts being a mesh.
// Direct runs are laid first, so what is dropped is always the furthest context.
export const FLOW_BUDGET = 48;

type Member = { rel: Relationship; band: Band };

export function flowBands(bands: Band[], pick: Pick): Band[] {
  const { anchors, traceSteps, depth } = pick;

  const all: Member[] = [];
  for (const band of bands) for (const rel of band.members) all.push({ rel, band });

  const out: Band[] = [];
  const seen = new Set<string>();
  // A member is drawn between its own two ends, so it carries its own verb rather than
  // the folded run's name: "calls", not the event the bundle was named after.
  const push = (m: Member, way: Way, reach: Reach) => {
    if (seen.has(m.rel.id) || out.length >= FLOW_BUDGET) return;
    seen.add(m.rel.id);
    out.push({ ...m.band, rel: m.rel, members: [m.rel], via: null, way, reach });
  };

  if (traceSteps) {
    for (const m of all) {
      const from = traceSteps.get(provider(m.rel));
      const to = traceSteps.get(receiver(m.rel));
      if (from === undefined || to === undefined) continue;
      push(m, to >= from ? "out" : "in", "direct");
    }
    return out;
  }
  if (!anchors.size) return [];

  // Indexed by where the work actually moves, not by how the line was declared: what
  // "downstream" means is what this thing hands on, and a read hands nothing on.
  const gives = new Map<string, Member[]>();
  const takes = new Map<string, Member[]>();
  for (const m of all) {
    const from = provider(m.rel);
    const to = receiver(m.rel);
    (gives.get(from) ?? gives.set(from, []).get(from)!).push(m);
    (takes.get(to) ?? takes.set(to, []).get(to)!).push(m);
  }

  // One sweep outward per hop, downstream and upstream kept apart so the first hop of
  // each is laid before any second hop can claim a run as context.
  const sweep = (way: Way, hops: number): Set<string>[] => {
    const index = way === "out" ? gives : takes;
    const onward = (rel: Relationship) => (way === "out" ? receiver(rel) : provider(rel));
    const rings: Set<string>[] = [];
    let frontier = new Set(anchors);
    for (let step = 0; step < hops; step++) {
      const next = new Set<string>();
      for (const id of frontier)
        for (const m of index.get(id) ?? []) {
          if (onward(m.rel) === id) continue;
          next.add(onward(m.rel));
        }
      rings.push(next);
      frontier = next;
    }
    return rings;
  };

  const lay = (way: Way, from: Set<string>[], reach: Reach, step: number) => {
    const index = way === "out" ? gives : takes;
    const onward = (rel: Relationship) => (way === "out" ? receiver(rel) : provider(rel));
    for (const id of from[step] ?? [])
      for (const m of index.get(id) ?? []) {
        if (onward(m.rel) === id) continue;
        push(m, way, reach);
      }
  };

  const start = [new Set(anchors)];
  lay("out", start, "direct", 0);
  lay("in", start, "direct", 0);

  const downstream = sweep("out", Math.max(0, depth.down - 1));
  const upstream = sweep("in", Math.max(0, depth.up - 1));
  for (let step = 0; step < Math.max(downstream.length, upstream.length); step++) {
    lay("out", downstream, "context", step);
    lay("in", upstream, "context", step);
  }

  return out;
}

export const asRecord = (record: OntologyRecord, bands: Band[]): OntologyRecord => ({
  ...record,
  relationships: Object.fromEntries(bands.map((b) => [b.rel.id, b.rel])),
});
