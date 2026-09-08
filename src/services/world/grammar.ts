import type { OntologyRecord, OntologyType, Relationship, RelationshipType } from "../ontology/types";
import { naming } from "./naming";

// What kind of thing a type is on the map, which is not what family it belongs to. A hex
// has to mean something: it is ground, and only the things that are somewhere stand on it.
//
//   place       a thing that is somewhere -- an entity, a table, a function, a screen
//   transition  something that happens between two places, drawn on the run between them
//   port        a way in or out, which belongs to a boundary rather than to open ground
export type Grammar = "place" | "transition" | "port";

export const TYPE_ROLE: Record<OntologyType, Grammar> = {
  domain: "place",
  capability: "place",
  workflow: "place",
  business_entity: "place",
  service: "place",
  function: "place",
  queue: "place",
  scheduled_job: "place",
  worker: "place",
  ui_surface: "place",
  database: "place",
  db_table: "place",
  db_column: "place",
  model: "place",
  variable: "place",
  cache: "place",
  file: "place",
  external_vendor: "place",
  config: "place",
  infrastructure: "place",

  // Happens, rather than is. An event is the moment between two things and a rule is the
  // condition on getting from one to the other; neither is anywhere.
  event: "transition",
  business_rule: "transition",
  trigger: "transition",

  // Where the work crosses a boundary.
  api_endpoint: "port",
  external_api: "port",
};

export const roleOf = (type: OntologyType): Grammar => TYPE_ROLE[type] ?? "place";

// A transition earns its place on a run only if it has one: something before it and
// something after it, neither of them a transition itself. One that dangles has nothing
// to be drawn between, so it keeps ground of its own rather than being lost.
export function bridgeable(record: OntologyRecord): Set<string> {
  const out = new Set<string>();
  const isTransition = (id: string) => {
    const component = record.components[id];
    return !!component && roleOf(component.type) === "transition";
  };
  const rels = Object.values(record.relationships);
  for (const component of Object.values(record.components)) {
    if (roleOf(component.type) !== "transition") continue;
    const before = rels.some((r) => r.target === component.id && !isTransition(r.source));
    const after = rels.some((r) => r.source === component.id && !isTransition(r.target));
    if (before && after) out.add(component.id);
  }
  return out;
}

export type Crossing = { rel: Relationship; members: Relationship[]; via: string | null };

// Every run worth drawing, with the transitions folded onto the runs they describe. A
// pair "x produces PERMIT_ISSUED" and "PERMIT_ISSUED triggers y" becomes one run from x
// to y that says PERMIT_ISSUED on it.
export function crossings(record: OntologyRecord): Crossing[] {
  const folded = bridgeable(record);
  const rels = Object.values(record.relationships).sort((a, b) => (a.id < b.id ? -1 : 1));
  const out: Crossing[] = [];

  for (const rel of rels)
    if (!folded.has(rel.source) && !folded.has(rel.target))
      out.push({ rel, members: [rel], via: null });

  for (const id of [...folded].sort()) {
    const component = record.components[id];
    const before = rels.filter((r) => r.target === id && !folded.has(r.source));
    const after = rels.filter((r) => r.source === id && !folded.has(r.target));
    for (const into of before)
      for (const away of after) {
        if (into.source === away.target) continue;
        out.push({
          rel: { ...away, id: `${into.source}|${id}|${away.target}`, source: into.source, target: away.target },
          members: [into, away],
          via: naming(component).display,
        });
      }
  }
  return out;
}

// Which end of a relationship the thing on the wire actually ends up at. A relationship is
// declared from whoever wrote the line, and that is not always the way the work moves: "A
// reads B" is declared A to B and the data goes B to A. Drawing the arrow off the
// declaration pointed half the reads and every dependency backwards.
//
// journey.ts keeps its own AGAINST for a different question -- which of two things runs
// later -- and deliberately ignores reads and depends_on there, because leaning on a
// catalog is not a stage of the work. Both are true; they are not the same list.
export const CARRIES_TO: Record<RelationshipType, "target" | "source"> = {
  calls: "target",
  writes: "target",
  sends: "target",
  triggers: "target",
  schedules: "target",
  routes_to: "target",
  produces: "target",
  transforms: "target",
  stores: "target",
  implements: "target",
  validates: "target",
  represents: "target",
  integrates_with: "target",
  contains: "target",

  // The source is asking for something, so what moves comes back the other way.
  reads: "source",
  receives: "source",
  consumes: "source",
  depends_on: "source",
};

// Who puts something on the wire, and who takes it off.
export const provider = (rel: Relationship): string =>
  CARRIES_TO[rel.type] === "source" ? rel.target : rel.source;

export const receiver = (rel: Relationship): string =>
  CARRIES_TO[rel.type] === "source" ? rel.source : rel.target;

// Does the run have to be drawn the other way round from how it was declared?
export const upstream = (type: RelationshipType): boolean => CARRIES_TO[type] === "source";
