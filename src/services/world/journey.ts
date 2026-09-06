import { LAND_TYPES } from "./capacity";
import { EXTERNAL_TERRITORY, type Territory } from "./types";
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

// The journey as geography rather than as a set of edges. The trunk is the dominant run
// of work through the territories: where it enters, the places it actually travels, where
// it ends. Everything else on the landmass -- a catalog read from everywhere, a log
// written to from everywhere, shared infrastructure -- stands beside that story, and the
// map is arranged so a reader can tell the two apart before reading a single name.
export type Spine = {
  trunk: string[];
  aside: Set<string>;
  entries: Set<string>;
  terminals: Set<string>;
  inflow: Map<string, number>;
  outflow: Map<string, number>;
};

export function spineOf(
  record: OntologyRecord,
  journey: Journey,
  territoryOf: Map<string, string>,
  terr: Map<string, Territory>,
): Spine {
  const placeOf = (id: string): string | null =>
    territoryOf.get(id) ?? (terr.has(id) ? id : null);

  const inflow = new Map<string, number>();
  const outflow = new Map<string, number>();
  const bump = (at: Map<string, number>, id: string) => at.set(id, (at.get(id) ?? 0) + 1);

  for (const id of journey.spine) {
    const rel = record.relationships[id];
    if (!rel) continue;
    const from = placeOf(rel.source);
    const to = placeOf(rel.target);
    if (!from || !to || from === to) continue;
    if (from === EXTERNAL_TERRITORY || to === EXTERNAL_TERRITORY) continue;
    bump(outflow, from);
    bump(inflow, to);
  }

  const entries = new Set<string>();
  const terminals = new Set<string>();
  for (const id of journey.gates) {
    const place = placeOf(id);
    if (!place || place === EXTERNAL_TERRITORY) continue;
    if (journey.roles.get(id) === "entry") entries.add(place);
    else terminals.add(place);
  }

  // How much work each place hands to each other place, read off the spine. Two places
  // that hand work both ways keep only the heavier direction: a retry is not a stage.
  const traffic = new Map<string, Map<string, number>>();
  const at = (id: string) => journey.territoryOrder.get(id) ?? 1;
  const bumpEdge = (from: string, to: string) => {
    const edges = traffic.get(from) ?? new Map<string, number>();
    edges.set(to, (edges.get(to) ?? 0) + 1);
    traffic.set(from, edges);
  };
  for (const id of journey.spine) {
    const rel = record.relationships[id];
    if (!rel) continue;
    const from = placeOf(rel.source);
    const to = placeOf(rel.target);
    if (!from || !to || from === to) continue;
    if (from === EXTERNAL_TERRITORY || to === EXTERNAL_TERRITORY) continue;
    bumpEdge(from, to);
  }

  const places = new Set<string>([...inflow.keys(), ...outflow.keys(), ...terr.keys()]);

  const forward = new Map<string, Map<string, number>>();
  for (const [from, edges] of traffic)
    for (const [to, weight] of edges) {
      const back = traffic.get(to)?.get(from) ?? 0;
      if (back > weight || (back === weight && to < from)) continue;
      const kept = forward.get(from) ?? new Map<string, number>();
      kept.set(to, weight);
      forward.set(from, kept);
    }

  // Where most of the map drains and nothing carries on: a log, a metrics store, an audit
  // trail. Work does arrive there, but arriving there is not a step of the story, so it
  // cannot be a stage of it -- it is shared ground beside the journey.
  const feeders = new Map<string, Set<string>>();
  for (const [from, edges] of traffic)
    for (const to of edges.keys())
      (feeders.get(to) ?? feeders.set(to, new Set<string>()).get(to)!).add(from);
  const drain = (id: string) => {
    const fed = feeders.get(id)?.size ?? 0;
    return !forward.get(id)?.size && fed >= 2 && fed * 2 > traffic.size;
  };

  const nodes = [...places]
    .filter((id) => id !== EXTERNAL_TERRITORY && !drain(id))
    .sort((a, b) => at(a) - at(b) || (a < b ? -1 : 1));

  // The dominant journey is the heaviest run from somewhere work enters to somewhere it
  // ends -- not every place work happens to pass through. A catalog read from everywhere
  // and a log written to from everywhere both carry traffic; neither is a stage.
  const heaviest = (starts: Set<string>): string[] => {
    const best = new Map<string, number>();
    const cameFrom = new Map<string, string | null>();
    for (const id of nodes) {
      best.set(id, starts.has(id) ? 0 : -Infinity);
      cameFrom.set(id, null);
    }
    for (let pass = 0; pass < nodes.length; pass++) {
      let moved = false;
      for (const from of nodes) {
        const standing = best.get(from)!;
        if (standing === -Infinity) continue;
        for (const [to, weight] of forward.get(from) ?? []) {
          if (!best.has(to)) continue;
          // A stage is worth more than a busy edge: the spine is the sequence of places
          // the work passes through, and traffic only settles which of two runs is it.
          const run = standing + 1 + Math.min(weight, 12) * 0.05;
          const held = best.get(to)!;
          if (run > held || (run === held && cameFrom.get(to) !== null && from < cameFrom.get(to)!)) {
            best.set(to, run);
            cameFrom.set(to, from);
            moved = true;
          }
        }
      }
      if (!moved) break;
    }

    let last: string | null = null;
    let top = -Infinity;
    for (const id of nodes) {
      const reach = best.get(id)!;
      if (reach === -Infinity) continue;
      const score = reach + (terminals.has(id) ? 1 : 0);
      if (score > top || (score === top && last !== null && at(id) > at(last))) {
        top = score;
        last = id;
      }
    }

    const run: string[] = [];
    for (let step = last; step; step = cameFrom.get(step) ?? null) {
      if (run.includes(step)) break;
      run.unshift(step);
    }
    return run;
  };

  // Where the work gets in is where the story starts. A model with no entry at all is
  // read from wherever the heaviest run happens to begin.
  let trunk = heaviest(entries.size ? entries : new Set(nodes));
  if (trunk.length < 2) trunk = heaviest(new Set(nodes));
  // Nothing carries work anywhere, so there is no story to read. The model's own stages,
  // in order, are the closest honest thing to one.
  if (trunk.length < 2) trunk = nodes.filter((id) => journey.stages.includes(id));

  const on = new Set(trunk);
  const aside = new Set(
    [...places].filter((id) => id !== EXTERNAL_TERRITORY && !on.has(id)),
  );
  return { trunk, aside, entries, terminals, inflow, outflow };
}
