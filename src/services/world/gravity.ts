import { LAND_TYPES } from "./capacity";
import type { Layer, OntologyRecord, OntologyType } from "../ontology/types";

// Architectural gravity: how far from the middle of the world a thing belongs.
//
// The centre of the map is the behaviour the application exists for. The further a thing
// is from that -- an implementation, then a door, then somebody else's system -- the
// further out it settles. These are tendencies, not rings: they are one term in the
// score the allocator founds land by, weighed against keeping the country compact and
// against the direction the work runs.
//
// Nothing here is stored. A component's type is what it is; which layer it belongs to is
// read from the type and the evidence, and read again whenever the model changes.

// What a type is until the evidence says otherwise. The centre is why the software
// exists, the middle is what implements it, the edge is where it is reached from, and
// beyond that is what we do not control.
export const LAYER_PRIOR: Record<OntologyType, Layer> = {
  domain: "core",
  capability: "core",
  workflow: "core",
  business_entity: "core",
  business_rule: "core",

  service: "inner",
  function: "inner",
  worker: "inner",
  scheduled_job: "inner",
  event: "inner",
  trigger: "inner",
  queue: "inner",
  model: "inner",
  database: "inner",
  db_table: "inner",
  db_column: "inner",
  cache: "inner",
  variable: "inner",
  file: "inner",
  config: "inner",
  infrastructure: "inner",

  api_endpoint: "boundary",
  ui_surface: "boundary",

  external_vendor: "external",
  human_role: "external",
  external_api: "external",
};

// How far out each layer pulls, in parcels from the middle. Spaced wider than one parcel
// because a territory is founded with its whole neighbourhood clear, so neighbouring
// bands would collapse into each other.
export const LAYER_BAND: Record<Layer, number> = {
  core: 0,
  inner: 2,
  boundary: 3,
  external: 5,
};

// Not ours, whatever a container claims. This is a fact about the type, so it is decided
// without the journey and without the graph -- ownerOf needs it before either exists.
const OUTSIDE = new Set<OntologyType>(["external_vendor", "external_api"]);

export const isOutside = (component: { type: OntologyType; layer?: Layer }): boolean =>
  component.layer === "external" || (!component.layer && OUTSIDE.has(component.type));

// What a persistence site sits below. Data stays with the responsibility that owns it,
// and settles under the behaviour rather than beside it.
export const PERSISTENCE = new Set<OntologyType>(["database", "db_table", "cache"]);

// What belongs between the things it connects rather than on either side of them.
export const TRANSPORT = new Set<OntologyType>(["queue", "event", "trigger"]);

// Which layer everything actually stands in. The prior decides it unless the analysis
// authored one, or the model shows the thing sitting on the application's edge: named as
// a container's own port, or wired straight into something outside us. That is what
// makes an adapter a boundary and leaves the function beside it internal.
//
// Deliberately not read from the journey. A journey outcome is where the work stops --
// a table nothing is written onward from -- which is the deepest interior, not a door.
//
// ports:false asks the stricter question, which is the one geography needs. A container
// naming a table as one of its ports is true and worth reporting, but a well-ported model
// names most of its internals, and a district that half the map belongs to teaches nobody
// where an endpoint lives.
export function layersOf(
  record: OntologyRecord,
  { ports = true }: { ports?: boolean } = {},
): Map<string, Layer> {
  const out = new Map<string, Layer>();
  for (const component of Object.values(record.components))
    out.set(component.id, component.layer ?? LAYER_PRIOR[component.type]);

  const edge = (id: string) => {
    if (record.components[id]?.layer) return;
    const at = out.get(id);
    if (at === "external" || at === "boundary") return;
    out.set(id, "boundary");
  };

  // A container naming a component as one of its ports is the container saying this is
  // where it is reached: the model's own word for a door.
  if (ports)
    for (const container of Object.values(record.containers))
      for (const port of container.ports) for (const id of port.componentIds) edge(id);

  // Talking straight to something outside us is what makes a thing an adapter, whatever
  // its type says.
  for (const rel of Object.values(record.relationships)) {
    const source = record.components[rel.source];
    const target = record.components[rel.target];
    if (!source || !target) continue;
    if (isOutside(target) && !isOutside(source)) edge(rel.source);
    if (isOutside(source) && !isOutside(target)) edge(rel.target);
  }

  return out;
}

// Which band a whole territory leans towards: the mean of what stands on it, because a
// container of business rules is interior and a container of endpoints is a frontage.
// A territory nothing stands on yet leans on its own type.
export function territoryBands(
  record: OntologyRecord,
  owner: Map<string, string>,
  layer: Map<string, Layer>,
): Map<string, number> {
  const total = new Map<string, number>();
  const count = new Map<string, number>();
  for (const [id, territory] of owner) {
    const band = LAYER_BAND[layer.get(id) ?? "inner"];
    total.set(territory, (total.get(territory) ?? 0) + band);
    count.set(territory, (count.get(territory) ?? 0) + 1);
  }

  const out = new Map<string, number>();
  for (const [territory, sum] of total) out.set(territory, sum / count.get(territory)!);

  for (const component of Object.values(record.components)) {
    if (!LAND_TYPES.has(component.type) || out.has(component.id)) continue;
    out.set(component.id, LAYER_BAND[layer.get(component.id) ?? "inner"]);
  }

  // A container nothing stands on leans on what it names anyway. A responsibility whose
  // members all turned out to be somebody else's systems is a frontier, and putting its
  // marker in the middle of our own country would say the opposite.
  for (const container of Object.values(record.containers)) {
    if (out.has(container.id)) continue;
    const named = container.componentIds.filter((id) => record.components[id]);
    const mean = named.length
      ? named.reduce((sum, id) => sum + LAYER_BAND[layer.get(id) ?? "inner"], 0) / named.length
      : LAYER_BAND.inner;
    out.set(container.id, mean);
  }

  return out;
}
