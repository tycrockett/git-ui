import { LAND_TYPES } from "./capacity";
import type { Journey } from "./journey";
import type { OntologyRecord, OntologyType, RelationshipType } from "../ontology/types";

// Whether the model can say why each thing runs and where its result goes.
//
// This decides nothing about the map. It reads the graph and reports what the graph does
// not yet say, so a missing relationship is a question put to whoever is building the
// model rather than a component sitting quietly on the map explaining nothing. The MCP
// owns whether a relationship exists; this only ever asks.

// Execution, event and data flow: the relationships that answer what causes a thing to
// run and where its output goes. The rest describe structure, which is a different
// question and not one a gap here is about.
export const FLOW_TYPES = new Set<RelationshipType>([
  "triggers",
  "schedules",
  "routes_to",
  "calls",
  "sends",
  "receives",
  "produces",
  "consumes",
  "transforms",
  "reads",
  "writes",
]);

export type FlowStanding = "connected" | "entry" | "outcome" | "isolated";

export type Flow = {
  standing: FlowStanding;
  inbound: number;
  outbound: number;
  // What the model has not answered yet, in the words it would be answered in. Null when
  // there is nothing left to ask.
  question: string | null;
};

// Things that legitimately begin a flow: a request arrives, a clock fires, somebody
// clicks. Nothing upstream of these is missing.
const BEGINS = new Set<OntologyType>([
  "api_endpoint",
  "ui_surface",
  "scheduled_job",
  "trigger",
  "worker",
  "external_vendor",
  "external_api",
]);

// Things a flow legitimately ends in: work has landed somewhere and stopped.
const ENDS = new Set<OntologyType>([
  "db_table",
  "database",
  "cache",
  "db_column",
  "external_vendor",
  "external_api",
]);

export function flowOf(record: OntologyRecord, journey: Journey): Map<string, Flow> {
  const inbound = new Map<string, number>();
  const outbound = new Map<string, number>();
  for (const rel of Object.values(record.relationships)) {
    if (!FLOW_TYPES.has(rel.type)) continue;
    if (!record.components[rel.source] || !record.components[rel.target]) continue;
    outbound.set(rel.source, (outbound.get(rel.source) ?? 0) + 1);
    inbound.set(rel.target, (inbound.get(rel.target) ?? 0) + 1);
  }

  const out = new Map<string, Flow>();
  for (const component of Object.values(record.components)) {
    // Ground, not something standing on it. A capability does not run.
    if (LAND_TYPES.has(component.type)) continue;

    const into = inbound.get(component.id) ?? 0;
    const from = outbound.get(component.id) ?? 0;
    const role = journey.roles.get(component.id);
    // With edges on one side, the journey's reading of them counts. With none at all it
    // does not: a role derived from relationships says nothing about a thing that has
    // none, and calling such a thing an outcome is exactly how one gets left floating.
    const lone = !inbound.get(component.id) && !outbound.get(component.id);
    const begins = BEGINS.has(component.type) || (!lone && role === "entry");
    const ends =
      ENDS.has(component.type) || (!lone && (role === "outcome" || role === "exit"));
    // A model that says outright it could not place this is not silently incomplete.
    const acknowledged = component.state === "uncertain";

    let standing: FlowStanding = "connected";
    let question: string | null = null;

    if (into && from) standing = "connected";
    else if (!into && !from) {
      standing = begins ? "entry" : ends ? "outcome" : "isolated";
      if (standing === "isolated" && !acknowledged)
        question = `Nothing runs ${component.name} and nothing consumes what it produces. What causes it to run, and where does its result go?`;
    } else if (!into) {
      standing = begins ? "entry" : "isolated";
      if (standing === "isolated" && !acknowledged)
        question = `Nothing in the model runs ${component.name}. What triggers it -- a request, a queue message, a clock, a caller?`;
    } else {
      standing = ends ? "outcome" : "isolated";
      if (standing === "isolated" && !acknowledged)
        question = `Nothing consumes what ${component.name} produces. Where does its result go?`;
    }

    out.set(component.id, { standing, inbound: into, outbound: from, question });
  }

  return out;
}

// Everything the model still has to answer, in a stable order.
export function flowGaps(flow: Map<string, Flow>): Array<{ id: string; question: string }> {
  return [...flow]
    .filter(([, at]) => at.question)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, at]) => ({ id, question: at.question! }));
}
