import type { OntologyType } from "./types";

// How the world draws software truth. The ontology says what a thing is; this says what
// colour family it reads as and what silhouette carries its category before the label
// does. Ownership colour is not in here -- that belongs to the land, not the thing.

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
