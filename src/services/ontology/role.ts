import {
  type Component,
  type OntologyRecord,
  type OntologyType,
  type RelationshipType,
} from "./types";

// What a thing *is* architecturally, as opposed to what it is typed as. The type
// enum is the model's vocabulary and belongs to the MCP; this is the renderer's,
// and it is what decides where something lives on the map and what colour it is.
// Derived, never stored -- the one exception is metadata.role, below.

export const ROLES = [
  "outside", // the world beyond this repo
  "edge", // boundary and conduit: what crosses in or out
  "surface", // where a person meets the system
  "compute", // behaviour: the things that do work
  "policy", // the decisions that govern behaviour
  "data", // what persists
  "automation", // what runs itself, and what it runs on
  "concept", // the nouns: meaning without behaviour or storage
] as const;

export type Role = (typeof ROLES)[number];

const ROLE_SET = new Set<string>(ROLES);
export const isRole = (v: unknown): v is Role => typeof v === "string" && ROLE_SET.has(v);

export const ROLE_OF_TYPE: Record<OntologyType, Role> = {
  external_vendor: "outside",
  external_api: "outside",

  api_endpoint: "edge",
  event: "edge",
  queue: "edge",

  ui_surface: "surface",
  human_role: "surface",

  service: "compute",
  function: "compute",
  workflow: "compute",
  capability: "compute",

  business_rule: "policy",

  database: "data",
  db_table: "data",
  db_column: "data",
  cache: "data",
  file: "data",

  scheduled_job: "automation",
  trigger: "automation",
  worker: "automation",
  infrastructure: "automation",
  config: "automation",

  // Neither behaviour nor storage. Filing these next to a real table would assert a
  // persistence they do not have.
  domain: "concept",
  business_entity: "concept",
  model: "concept",
  variable: "concept",
};

// The only types whose role the relationships can override. Everything else is
// unambiguous from the type alone.
const AMBIGUOUS = new Set<OntologyType>(["service", "function", "worker"]);

const REACHES_OUT = new Set<RelationshipType>(["calls", "sends", "consumes"]);

// A region reads as one role only when one role actually dominates it. Below these
// it is mixed, and saying so is more honest than picking a winner by one vote.
export const REGION_DOMINANCE = 0.4;
export const REGION_MARGIN = 1;

const override = (component: Component): Role | null => {
  const raw = component.metadata?.role;
  return isRole(raw) ? raw : null;
};

type Outgoing = Map<string, RelationshipType[]>;

function outgoingBySource(record: OntologyRecord): Outgoing {
  const out: Outgoing = new Map();
  for (const rel of Object.values(record.relationships)) {
    const list = out.get(rel.source);
    if (list) list.push(rel.type);
    else out.set(rel.source, [rel.type]);
  }
  return out;
}

function targetsBySource(record: OntologyRecord): Map<string, Array<[RelationshipType, string]>> {
  const out = new Map<string, Array<[RelationshipType, string]>>();
  for (const rel of Object.values(record.relationships)) {
    const list = out.get(rel.source);
    if (list) list.push([rel.type, rel.target]);
    else out.set(rel.source, [[rel.type, rel.target]]);
  }
  return out;
}

export type Roles = {
  component: Map<string, Role>;
  region: Map<string, Role | "mixed">;
};

export function buildRoles(record: OntologyRecord | null | undefined): Roles {
  const component = new Map<string, Role>();
  const region = new Map<string, Role | "mixed">();
  if (!record) return { component, region };

  const components = Object.values(record.components);

  // Pass A: everything the type alone settles. `outside` is always final here --
  // external_* is never ambiguous -- which is what lets pass B read it without
  // iterating to a fixpoint.
  for (const c of components) component.set(c.id, override(c) ?? ROLE_OF_TYPE[c.type]);

  // Pass B: only the three types the relationships can move.
  const targets = targetsBySource(record);
  const outgoing = outgoingBySource(record);
  for (const c of components) {
    if (override(c) || !AMBIGUOUS.has(c.type)) continue;

    const mine = targets.get(c.id) ?? [];
    const gateway = mine.some(
      ([type, target]) =>
        type === "integrates_with" ||
        (REACHES_OUT.has(type) && component.get(target) === "outside"),
    );
    if (gateway) {
      component.set(c.id, "edge");
      continue;
    }

    // Only judges, never acts. A handler that validates *and* writes is still doing
    // work, so it stays compute.
    const types = outgoing.get(c.id) ?? [];
    if (types.length && types.every((t) => t === "validates")) component.set(c.id, "policy");
  }

  for (const id of Object.keys(record.containers)) {
    region.set(id, regionRole(record, id, component));
  }

  return { component, region };
}

// Every component this container holds, however deeply: its own members, its
// descendant containers' members, and anything nested under one of those.
export function transitiveMembers(record: OntologyRecord, containerId: string): string[] {
  const childContainers = new Map<string, string[]>();
  for (const c of Object.values(record.containers)) {
    if (!c.parentId) continue;
    const list = childContainers.get(c.parentId) ?? [];
    list.push(c.id);
    childContainers.set(c.parentId, list);
  }

  const nested = new Map<string, string[]>();
  for (const c of Object.values(record.components)) {
    if (!c.parentId) continue;
    const list = nested.get(c.parentId) ?? [];
    list.push(c.id);
    nested.set(c.parentId, list);
  }

  const seen = new Set<string>();
  const takeComponent = (id: string) => {
    if (seen.has(id) || !record.components[id]) return;
    seen.add(id);
    for (const child of nested.get(id) ?? []) takeComponent(child);
  };

  const walked = new Set<string>();
  const walk = (id: string) => {
    if (walked.has(id)) return;
    walked.add(id);
    const container = record.containers[id];
    if (!container) return;
    for (const member of container.componentIds) takeComponent(member);
    for (const child of childContainers.get(id) ?? []) walk(child);
  };
  walk(containerId);

  return [...seen];
}

export function regionRole(
  record: OntologyRecord,
  containerId: string,
  componentRole: Map<string, Role>,
): Role | "mixed" {
  const members = transitiveMembers(record, containerId);
  if (!members.length) return "mixed";

  const counts = new Map<Role, number>();
  for (const id of members) {
    const role = componentRole.get(id);
    if (!role) continue;
    counts.set(role, (counts.get(role) ?? 0) + 1);
  }
  if (!counts.size) return "mixed";

  // Ties break on ROLES order, so the same histogram always names the same winner.
  const ranked = ROLES.filter((r) => counts.has(r)).sort(
    (a, b) => counts.get(b)! - counts.get(a)!,
  );
  const top = counts.get(ranked[0])!;
  const runnerUp = ranked.length > 1 ? counts.get(ranked[1])! : 0;

  if (top / members.length < REGION_DOMINANCE) return "mixed";
  if (top - runnerUp < REGION_MARGIN) return "mixed";
  return ranked[0];
}
