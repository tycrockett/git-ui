import { isOutside } from "./gravity";
import type { OntologyRecord, OntologyType } from "../ontology/types";

// Where a thing belongs in the architecture, as against what it is. `type` says "this is a
// service"; this says "and it is application logic", or "and it is the wrapper around
// somebody's SDK". That second question is the one geography answers, and it is the one a
// type on its own cannot: the same `service` is domain logic in one container and a vendor
// client in the next.

export type ArchitecturalRole = "entry" | "logic" | "data" | "integration" | "external";

export const ARCHITECTURAL_ROLES: ArchitecturalRole[] = [
  "entry",
  "logic",
  "data",
  "integration",
  "external",
];

// The opening guess, and only a guess. Every type has an answer so that nothing is
// unclassified, but the evidence below is what catches the ones the type gets wrong.
const ROLE_BY_TYPE: Record<OntologyType, ArchitecturalRole> = {
  api_endpoint: "entry",
  ui_surface: "entry",
  worker: "entry",
  scheduled_job: "entry",
  trigger: "entry",
  event: "entry",

  domain: "logic",
  capability: "logic",
  workflow: "logic",
  business_entity: "logic",
  business_rule: "logic",
  service: "logic",
  function: "logic",

  database: "data",
  db_table: "data",
  db_column: "data",
  model: "data",
  variable: "data",
  cache: "data",
  file: "data",
  config: "data",
  queue: "data",

  infrastructure: "integration",

  external_vendor: "external",
  external_api: "external",
};

// Directory names that say what a folder is for. Deliberately no bare "data": in a
// monorepo that is the root, not the persistence layer, and treating it as one files most
// of the repository under storage.
const PATH_ROLE: [RegExp, ArchitecturalRole][] = [
  [
    /^(routes?|pages?|screens?|views?|components?|controllers?|handlers?|graphql_handlers?|endpoints?|jobs?|workers?|cron)$/,
    "entry",
  ],
  [/^(services?|hooks?|usecases?|use_cases?|domain|queries|mutations|rules?|logic)$/, "logic"],
  [
    /^(db|database|migrations?|db-migrate|models?|entities|schemas?|stores?|repositories|repos?|tables?)$/,
    "data",
  ],
  [/^(clients?|adapters?|integrations?|vendors?|gateways?|providers?|sdks?)$/, "integration"],
];

// What a name says about itself. A suffix is the strongest single word in an identifier --
// SendGridClient is a client whatever its type field claims.
const NAME_ROLE: [RegExp, ArchitecturalRole][] = [
  [/(client|sdk|adapter|gateway|connector|webhook)$/i, "integration"],
  [/(repository|repo|store|dao|table|cache|enum)$/i, "data"],
  [/(screen|page|route|controller|handler|endpoint|sheet|view|form)$/i, "entry"],
  [/^use[A-Z]/, "logic"],
];

// Types whose meaning is not in doubt, and which the evidence below may not overrule. A
// table's one code reference is usually the handler that queries it, so a folder name would
// file storage under the interface that reads it; a table is state wherever it is read from,
// and an endpoint is a way in wherever it is declared.
const SETTLED = new Set<OntologyType>([
  "database",
  "db_table",
  "db_column",
  "cache",
  "api_endpoint",
  "ui_surface",
  "external_vendor",
  "external_api",
]);

const named = (name: string): ArchitecturalRole | null => {
  for (const [pattern, role] of NAME_ROLE) if (pattern.test(name)) return role;
  return null;
};

const filed = (paths: string[]): ArchitecturalRole | null => {
  for (const path of paths)
    // The filename is the thing itself, not what it is filed under.
    for (const segment of path.toLowerCase().split("/").slice(0, -1))
      for (const [pattern, role] of PATH_ROLE) if (pattern.test(segment)) return role;
  return null;
};

// Which district everything belongs to. Type first, then what the repository itself says
// through its folders and its names, then the one piece of wiring that outranks all of it:
// talking straight to somebody else's system is what makes a thing an integration,
// whatever it is called and wherever it is filed.
export function rolesOf(record: OntologyRecord): Map<string, ArchitecturalRole> {
  const out = new Map<string, ArchitecturalRole>();

  for (const component of Object.values(record.components)) {
    if (isOutside(component)) {
      out.set(component.id, "external");
      continue;
    }
    const evidence = SETTLED.has(component.type)
      ? null
      : named(component.name) ?? filed(component.codeReferences.map((ref) => ref.path));
    out.set(component.id, evidence ?? ROLE_BY_TYPE[component.type]);
  }

  // Only behaviour becomes an adapter. A table somebody else's data lands in is still
  // state, and an endpoint that calls out is still the way in -- neither turns into the
  // wrapper just by being wired to the far side.
  const adapts = (id: string) => {
    if (out.get(id) === "logic") out.set(id, "integration");
  };
  for (const rel of Object.values(record.relationships)) {
    const source = record.components[rel.source];
    const target = record.components[rel.target];
    if (!source || !target) continue;
    if (isOutside(target) && !isOutside(source)) adapts(source.id);
    if (isOutside(source) && !isOutside(target)) adapts(target.id);
  }

  return out;
}
