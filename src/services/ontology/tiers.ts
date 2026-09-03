import type { OntologyRecord, OntologyType } from "./types";

// How the canvas translates software truth into a world. The ontology says what a
// thing is; this says how far out you can still see it, what colour family it reads
// as, and what silhouette carries its category before the label does.

export const TIERS = ["world", "district", "building", "implementation"] as const;
export type Tier = (typeof TIERS)[number];

const RANK: Record<Tier, number> = { world: 0, district: 1, building: 2, implementation: 3 };

export const tierRank = (tier: Tier): number => RANK[tier];
export const atOrAbove = (type: OntologyType, tier: Tier): boolean =>
  RANK[TYPE_TIER[type]] <= RANK[tier];

export const FAMILIES = [
  "data",
  "compute",
  "external",
  "ingress",
  "automation",
  "policy",
  "messaging",
  "ui",
  "concept",
] as const;
export type Family = (typeof FAMILIES)[number];

export const SHAPES = [
  "slab",
  "cylinder",
  "stacked",
  "hexagon",
  "arch",
  "shield",
  "diamond",
  "dial",
  "cog",
  "window",
  "chute",
  "pill",
  "dot",
] as const;
export type Shape = (typeof SHAPES)[number];

export const TYPE_TIER: Record<OntologyType, Tier> = {
  domain: "world",
  capability: "world",

  workflow: "district",
  service: "district",
  database: "district",
  queue: "district",
  external_vendor: "district",
  external_api: "district",
  human_role: "district",
  ui_surface: "district",
  infrastructure: "district",
  cache: "district",

  api_endpoint: "building",
  db_table: "building",
  scheduled_job: "building",
  worker: "building",
  business_rule: "building",
  event: "building",
  trigger: "building",
  business_entity: "building",
  model: "building",

  function: "implementation",
  variable: "implementation",
  db_column: "implementation",
  config: "implementation",
  file: "implementation",
};

export const TYPE_FAMILY: Record<OntologyType, Family> = {
  database: "data",
  db_table: "data",
  db_column: "data",
  cache: "data",
  model: "data",

  service: "compute",
  worker: "compute",
  function: "compute",
  infrastructure: "compute",

  external_vendor: "external",
  external_api: "external",
  human_role: "external",

  api_endpoint: "ingress",

  scheduled_job: "automation",
  trigger: "automation",
  workflow: "automation",

  business_rule: "policy",

  queue: "messaging",
  event: "messaging",

  ui_surface: "ui",

  domain: "concept",
  capability: "concept",
  business_entity: "concept",
  variable: "concept",
  config: "concept",
  file: "concept",
};

export const TYPE_SHAPE: Record<OntologyType, Shape> = {
  domain: "slab",
  capability: "slab",
  service: "slab",
  model: "slab",
  business_entity: "slab",

  database: "cylinder",
  cache: "cylinder",

  db_table: "stacked",
  infrastructure: "stacked",

  external_vendor: "hexagon",
  external_api: "hexagon",
  human_role: "hexagon",

  api_endpoint: "arch",
  business_rule: "shield",

  event: "diamond",
  trigger: "diamond",

  scheduled_job: "dial",
  workflow: "dial",

  worker: "cog",
  ui_surface: "window",
  queue: "chute",

  function: "pill",
  file: "pill",
  config: "pill",

  db_column: "dot",
  variable: "dot",
};

// Where each tier stops. Read as [floor, ceiling) on the React Flow zoom.
const SPAN: Record<Tier, [number, number]> = {
  world: [-Infinity, 0.55],
  district: [0.55, 1.05],
  building: [1.05, 1.9],
  implementation: [1.9, Infinity],
};

// A trackpad sitting exactly on a boundary would otherwise flip the whole map back and
// forth, so leaving a tier costs more zoom than staying in it.
const DEADBAND = 0.06;

export function zoomTier(zoom: number, previous?: Tier): Tier {
  const plain: Tier =
    zoom < SPAN.world[1]
      ? "world"
      : zoom < SPAN.district[1]
        ? "district"
        : zoom < SPAN.building[1]
          ? "building"
          : "implementation";
  if (!previous || previous === plain) return plain;
  const [floor, ceiling] = SPAN[previous];
  return zoom >= floor - DEADBAND && zoom < ceiling + DEADBAND ? previous : plain;
}

const BASE: Record<Tier, number> = {
  world: 1,
  district: 0.82,
  building: 0.58,
  implementation: 0.36,
};

// How much room a landmark earns. Type sets the floor -- a service outweighs a helper
// whatever else is true of it -- and what hangs off it nudges from there.
export function prominence(id: string, record: OntologyRecord): number {
  const component = record.components[id];
  if (!component) return 1;
  if (TYPE_SHAPE[component.type] === "dot") return 0.22;

  let degree = 0;
  for (const rel of Object.values(record.relationships))
    if (rel.source === id || rel.target === id) degree++;
  let children = 0;
  for (const other of Object.values(record.components)) if (other.parentId === id) children++;

  const score =
    BASE[TYPE_TIER[component.type]] + Math.min(degree, 6) * 0.03 + Math.min(children, 8) * 0.02;
  return Math.min(1, score);
}
