// The ontology every layer agrees on. Pure data and guards: no store, no React, so
// the normaliser, the view builder and their checks bundle this on its own.

import type { World } from "../world/types";

export type { World };

export const ONTOLOGY_TYPES = [
  "domain",
  "capability",
  "workflow",
  "business_entity",
  "business_rule",
  "service",
  "function",
  "api_endpoint",
  "event",
  "queue",
  "trigger",
  "scheduled_job",
  "worker",
  "ui_surface",
  "database",
  "db_table",
  "db_column",
  "model",
  "variable",
  "cache",
  "file",
  "external_vendor",
  "external_api",
  "config",
  "infrastructure",
  "human_role",
] as const;

export type OntologyType = (typeof ONTOLOGY_TYPES)[number];

export const LIFECYCLE_STATES = [
  "discovered",
  "proposed",
  "hardened",
  "implementing",
  "implemented",
  "uncertain",
] as const;

export type LifecycleState = (typeof LIFECYCLE_STATES)[number];

export const RELATIONSHIP_TYPES = [
  "contains",
  "implements",
  "calls",
  "reads",
  "writes",
  "sends",
  "receives",
  "triggers",
  "schedules",
  "depends_on",
  "validates",
  "transforms",
  "routes_to",
  "stores",
  "represents",
  "integrates_with",
  "produces",
  "consumes",
] as const;

export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

// How a thing participates in the map's geography, which is not what the thing is. The
// layout derives this; authoring it is the one narrow override an analysis may take when
// the graph's own answer is semantically wrong.
export const SPATIAL_ROLES = ["anchor", "satellite", "either"] as const;

export type SpatialRole = (typeof SPATIAL_ROLES)[number];

// How far from the middle of the world a thing belongs. The centre is the behaviour the
// application exists for; the edge is where our responsibility ends. Derived from the
// type and the evidence, and authorable when the analysis knows better -- an adapter is
// a function by type and a boundary by role.
export const LAYERS = ["core", "inner", "boundary", "external"] as const;

export type Layer = (typeof LAYERS)[number];

export const TYPE_LABELS: Record<OntologyType, string> = {
  domain: "Domain",
  capability: "Capability",
  workflow: "Workflow",
  business_entity: "Business Entity",
  business_rule: "Business Rule",
  service: "Service",
  function: "Function",
  api_endpoint: "API Endpoint",
  event: "Event",
  queue: "Queue",
  trigger: "Trigger",
  scheduled_job: "Scheduled Job",
  worker: "Worker",
  ui_surface: "UI Surface",
  database: "Database",
  db_table: "DB Table",
  db_column: "DB Column",
  model: "Model",
  variable: "Variable",
  cache: "Cache",
  file: "File",
  external_vendor: "External Vendor",
  external_api: "External API",
  config: "Configuration",
  infrastructure: "Infrastructure",
  human_role: "Human Role",
};

const ROLES = new Set<string>(SPATIAL_ROLES);
const LAYER_NAMES = new Set<string>(LAYERS);
const TYPES = new Set<string>(ONTOLOGY_TYPES);
const STATES = new Set<string>(LIFECYCLE_STATES);
const RELATIONS = new Set<string>(RELATIONSHIP_TYPES);

export const isOntologyType = (v: unknown): v is OntologyType =>
  typeof v === "string" && TYPES.has(v);

export const isLifecycleState = (v: unknown): v is LifecycleState =>
  typeof v === "string" && STATES.has(v);

export const isRelationshipType = (v: unknown): v is RelationshipType =>
  typeof v === "string" && RELATIONS.has(v);

export const isSpatialRole = (v: unknown): v is SpatialRole =>
  typeof v === "string" && ROLES.has(v);

export const isLayer = (v: unknown): v is Layer =>
  typeof v === "string" && LAYER_NAMES.has(v);

export type CodeReference = { path: string; line?: number; symbol?: string };

export type PortDirection = "in" | "out";

export type Port = {
  id: string;
  direction: PortDirection;
  name: string;
  description?: string;
  state: LifecycleState;
  // Which internals consume an `in` port or produce an `out` one. This is what a
  // crossing edge routes through once the container is collapsed.
  componentIds: string[];
};

export type Container = {
  id: string;
  name: string;
  description?: string;
  purpose?: string;
  reasoning?: string;
  parentId: string | null;
  // Membership lives here, not on the component: re-clustering is then a container
  // write and never touches a component's identity or its code references.
  componentIds: string[];
  ports: Port[];
  state: LifecycleState;
  sessionId: string | null;
  updatedAt: number;
};

export type Component = {
  id: string;
  type: OntologyType;
  name: string;
  description?: string;
  state: LifecycleState;
  // Component nesting only -- a db_column under its db_table. Container membership
  // is a separate axis, and a nested component inherits its ancestor's container.
  parentId: string | null;
  codeReferences: CodeReference[];
  metadata: Record<string, string>;
  // The site override. Meaning only: naming the centre of a site is an analysis call,
  // while which satellites orbit it and where any of it stands stay with the engine.
  spatialRole?: SpatialRole;
  anchorReason?: string;
  // Internal, boundary or outside our control. Position follows from it; it never says
  // where anything goes.
  layer?: Layer;
  sessionId: string | null;
  updatedAt: number;
};

export type Relationship = {
  id: string;
  source: string;
  target: string;
  type: RelationshipType;
  state: LifecycleState;
  description?: string;
  sessionId: string | null;
};

export type XY = { x: number; y: number };
export type Viewport = { x: number; y: number; zoom: number };

export type OntologyRecord = {
  containers: Record<string, Container>;
  components: Record<string, Component>;
  relationships: Record<string, Relationship>;
  expanded: string[];
  positions: Record<string, XY> | null;
  viewport: Viewport | null;
  selected: string[];
  // Where everything stands. Renderer state, not ontology truth, but persisted with the
  // record: a world the user learned has to be the world they come back to.
  world: World | null;
};

export const relationshipId = (source: string, type: string, target: string) =>
  `${source}|${type}|${target}`;

export const portId = (containerId: string, direction: PortDirection, slug: string) =>
  `${containerId}:${direction}:${slug}`;

export function emptyRecord(): OntologyRecord {
  return {
    containers: {},
    components: {},
    relationships: {},
    expanded: [],
    positions: null,
    viewport: null,
    selected: [],
    world: null,
  };
}
