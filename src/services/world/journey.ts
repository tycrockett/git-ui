import { LAND_TYPES } from "./capacity";
import type { OntologyRecord, OntologyType, RelationshipType } from "../ontology/types";

// Where the software begins, what it does next, and where it ends up.
//
// This is a reading of the graph, not a second graph. It says only: which things the
// world enters through, roughly how far along the work each thing sits, and which
// territories the main road runs through. The renderer uses it to orient the map and
// the allocator uses it to found new land; neither replaces what the relationships say.
//
// Nothing here is stored in the ontology. A component's type is what it is; its place in
// the journey is derived, and is derived again whenever the model changes.

export type JourneyRole =
  | "entry"
  | "early"
  | "processing"
  | "late"
  | "outcome"
  | "exit"
  | "supporting";

export type Journey = {
  roles: Map<string, JourneyRole>;
  order: Map<string, number>;
  territoryOrder: Map<string, number>;
  stages: string[];
  supporting: Set<string>;
  spine: Set<string>;
  // The beginnings and endings worth marking on the map. Every entry is a beginning;
  // only the ones work actually flows out of are a gate into the world.
  gates: Set<string>;
};

// Invoked from outside the system rather than by other code in it. A function with no
// callers is not an entry; a webhook with a hundred is.
const ENTRY_TYPES = new Set<OntologyType>([
  "api_endpoint",
  "scheduled_job",
  "trigger",
  "ui_surface",
  "worker",
]);

// Not ours. Something arriving from here begins a journey; something leaving to here
// ends one.
const OUTSIDE = new Set<OntologyType>(["external_vendor", "external_api"]);

// Relationships that carry the work forward. `depends_on` is deliberately absent: a
// utility everything leans on is support, not a late stage.
const FLOW = new Set<RelationshipType>([
  "calls",
  "routes_to",
  "triggers",
  "schedules",
  "sends",
  "produces",
  "transforms",
  "writes",
  "stores",
  "integrates_with",
]);

// Read the other way round: the consumer runs after the thing it consumes.
const AGAINST = new Set<RelationshipType>(["consumes", "receives"]);

type Edge = { from: string; to: string; id: string };

function flowEdges(record: OntologyRecord): Edge[] {
  const out: Edge[] = [];
  for (const rel of Object.values(record.relationships)) {
    if (!record.components[rel.source] || !record.components[rel.target]) continue;
    if (FLOW.has(rel.type)) out.push({ from: rel.source, to: rel.target, id: rel.id });
    else if (AGAINST.has(rel.type)) out.push({ from: rel.target, to: rel.source, id: rel.id });
  }
  return out;
}

export function journeyOf(record: OntologyRecord): Journey {
  const edges = flowEdges(record);
  const roles = new Map<string, JourneyRole>();
  const order = new Map<string, number>();
  const spine = new Set<string>();

  const outgoing = new Map<string, Edge[]>();
  const incoming = new Map<string, Edge[]>();
  for (const edge of edges) {
    (outgoing.get(edge.from) ?? outgoing.set(edge.from, []).get(edge.from)!).push(edge);
    (incoming.get(edge.to) ?? incoming.set(edge.to, []).get(edge.to)!).push(edge);
  }

  const type = (id: string) => record.components[id]?.type;
  const outside = (id: string) => {
    const t = type(id);
    return !!t && OUTSIDE.has(t);
  };

  // Beginnings, on evidence: a thing outsiders invoke, or a thing something outside the
  // system hands work to.
  const entries = new Set<string>();
  for (const component of Object.values(record.components)) {
    if (outside(component.id)) continue;
    if (ENTRY_TYPES.has(component.type)) entries.add(component.id);
    else if ((incoming.get(component.id) ?? []).some((e) => outside(e.from)))
      entries.add(component.id);
  }

  // Endings, on evidence: work leaving the system, and states nothing carries further.
  const exits = new Set<string>();
  const outcomes = new Set<string>();
  for (const component of Object.values(record.components)) {
    if (outside(component.id)) continue;
    const leaves = outgoing.get(component.id) ?? [];
    if (leaves.some((e) => outside(e.to))) exits.add(component.id);
    else if (component.type === "event") outcomes.add(component.id);
  }

  // How far along each thing sits: the longest run of work that reaches it. Relaxed
  // rather than sorted, because a real system has cycles -- a retry is not a paradox.
  const depth = new Map<string, number>();
  for (const id of entries) depth.set(id, 0);
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (const edge of edges) {
      const from = depth.get(edge.from);
      if (from === undefined || outside(edge.to)) continue;
      const next = from + 1;
      if (next > (depth.get(edge.to) ?? -1)) {
        depth.set(edge.to, next);
        moved = true;
      }
    }
    if (!moved) break;
  }

  // Nothing carries work here: a terminal state, whatever its type.
  for (const [id] of depth)
    if (!outside(id) && !entries.has(id) && !exits.has(id))
      if (!(outgoing.get(id) ?? []).some((e) => !outside(e.to) && depth.has(e.to)))
        outcomes.add(id);

  const deepest = Math.max(1, ...[...depth.values()]);
  for (const [id, at] of depth) order.set(id, at / deepest);
  for (const id of entries) order.set(id, 0);
  for (const id of outcomes) order.set(id, Math.max(order.get(id) ?? 0.85, 0.85));
  for (const id of exits) order.set(id, 1);

  for (const component of Object.values(record.components)) {
    const id = component.id;
    const at = order.get(id);
    if (outside(id)) {
      // Outside systems sit at the end they belong to: a source at the start, a
      // destination at the finish.
      const feeds = (outgoing.get(id) ?? []).length > 0;
      order.set(id, feeds ? 0 : 1);
      roles.set(id, feeds ? "entry" : "exit");
      continue;
    }
    if (at === undefined) {
      roles.set(id, "supporting");
      continue;
    }
    if (entries.has(id)) roles.set(id, "entry");
    else if (exits.has(id)) roles.set(id, "exit");
    else if (outcomes.has(id)) roles.set(id, "outcome");
    else if (at < 0.3) roles.set(id, "early");
    else if (at < 0.65) roles.set(id, "processing");
    else roles.set(id, "late");
  }

  // The main road: the runs of work that actually carry a journey forward. Sideways
  // calls and support are still drawn, just not as the road.
  for (const edge of edges) {
    if (roles.get(edge.from) === "supporting" || roles.get(edge.to) === "supporting") continue;
    if ((order.get(edge.to) ?? 0) > (order.get(edge.from) ?? 0)) spine.add(edge.id);
  }

  const gates = new Set<string>();
  for (const [id, role] of roles) {
    if (outside(id)) continue;
    const leads = (outgoing.get(id) ?? []).some((e) => !outside(e.to));
    const ends = !(outgoing.get(id) ?? []).some((e) => !outside(e.to));
    if (role === "entry" && leads) gates.add(id);
    if ((role === "exit" || role === "outcome") && ends) gates.add(id);
  }

  return { roles, order, spine, gates, ...places(record, roles, order) };
}

// A territory sits where its contents sit. Weighted by how much of the parcel each
// thing takes, so a table decides more than the columns under it.
function places(
  record: OntologyRecord,
  roles: Map<string, JourneyRole>,
  order: Map<string, number>,
): Pick<Journey, "territoryOrder" | "stages" | "supporting"> {
  const sum = new Map<string, number>();
  const weight = new Map<string, number>();
  const add = (place: string | null, id: string) => {
    if (!place) return;
    const at = order.get(id);
    if (at === undefined || roles.get(id) === "supporting") return;
    const w = 1 + (record.components[id]?.codeReferences.length ?? 0);
    sum.set(place, (sum.get(place) ?? 0) + at * w);
    weight.set(place, (weight.get(place) ?? 0) + w);
  };

  const held = new Map<string, string>();
  for (const container of Object.values(record.containers))
    for (const member of container.componentIds) held.set(member, container.id);

  for (const component of Object.values(record.components)) {
    add(held.get(component.id) ?? null, component.id);
    let at: string | null = component.parentId;
    const seen = new Set<string>();
    while (at && !seen.has(at)) {
      seen.add(at);
      add(at, component.id);
      at = record.components[at]?.parentId ?? null;
    }
  }
  // A place is also read from what it is: a service standing in the flow carries its
  // own position even when nothing inside it does.
  for (const component of Object.values(record.components)) add(component.id, component.id);

  // Only land has a journey position. A function has one too, but it is not a place.
  const land = new Set<string>(Object.keys(record.containers));
  for (const component of Object.values(record.components))
    if (LAND_TYPES.has(component.type)) land.add(component.id);

  const territoryOrder = new Map<string, number>();
  for (const [place, total] of sum)
    if (land.has(place)) territoryOrder.set(place, total / (weight.get(place) || 1));

  const supporting = new Set<string>();
  for (const id of land) if (!territoryOrder.has(id)) supporting.add(id);

  const stages = [...territoryOrder.entries()]
    .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))
    .map(([id]) => id);

  return { territoryOrder, stages, supporting };
}
