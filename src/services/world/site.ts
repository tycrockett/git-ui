import { CENTRE, RING_SLOTS, cost } from "./capacity";
import { naming } from "./naming";
import type { World } from "./types";
import type {
  Component,
  OntologyRecord,
  OntologyType,
  RelationshipType,
  SpatialRole,
} from "../ontology/types";

// What a hex is about.
//
// A region says which area of the system you are in. A site says which concept this
// particular place is centred on: one anchor, and the satellites that explain it. This
// module decides meaning only -- which object anchors, which orbit it, and why. Where
// any of it stands on the map is place.ts's business and never leaks in here.

export type { SpatialRole };
export type AnchorSource = "manual" | "ai" | "derived";

export type BondLink = RelationshipType | "parent_of" | "child_of";

export type SiteReasonKind =
  | "owns_child"
  | "schema_child"
  | "strong_relationship"
  | "boundary"
  | "organising"
  | "nominated"
  | "placed"
  | "sole";

export type SiteReason = {
  kind: SiteReasonKind;
  relationship: BondLink | null;
  targetId: string | null;
  summary: string;
};

export type Site = {
  id: string;
  territory: string;
  anchorId: string;
  anchorSource: AnchorSource;
  anchorReason: string | null;
  // Ranked: the objects that best explain the anchor come first, because the six rim
  // places are handed out in this order and the tail is what spills or drops.
  satellites: string[];
};

export type SiteMembership = {
  siteId: string;
  anchorId: string;
  role: "anchor" | "satellite";
  reason: SiteReason;
  source: AnchorSource;
};

export type Sites = {
  sites: Site[];
  of: Map<string, SiteMembership>;
  // On the map is not the same as in the model. An object with nothing it can truthfully
  // orbit keeps its place in the tree, the sidebar and search, and claims no land.
  unplaced: Map<string, string>;
  // A nomination that named a missing, foreign or ineligible object. Ignored, but never
  // in silence: a wrong hint the user cannot see is a wrong hint they cannot fix.
  refused: Map<string, string>;
};

// A hex holds one anchor and six satellites; a site may grow this many more hexes, whose
// rims hold six each and whose middles stay empty. Past that the tail is dropped rather
// than crammed -- ranked and recorded, so it is a decision and not a loss.
export const MAX_EXPANSION_HEXES = 3;
export const SITE_CAPACITY = RING_SLOTS * (1 + MAX_EXPANSION_HEXES);

// How a thing participates in geography, which is not what it is. A table is a place
// things gather around; a column is one of the things. Strong defaults only: the score
// below can override any of them, and the analysing model can override the score.
export const ROLE_PRIOR: Record<OntologyType, SpatialRole> = {
  db_table: "anchor",
  database: "anchor",
  cache: "anchor",
  external_vendor: "anchor",
  human_role: "anchor",
  queue: "anchor",
  scheduled_job: "anchor",
  business_entity: "anchor",
  ui_surface: "anchor",
  infrastructure: "anchor",

  api_endpoint: "either",
  external_api: "either",
  worker: "either",
  event: "either",
  function: "either",
  business_rule: "either",
  model: "either",
  workflow: "either",
  service: "either",

  db_column: "satellite",
  variable: "satellite",
  config: "satellite",
  file: "satellite",
  trigger: "satellite",

  // Land, never an object on the map, so never a site of its own.
  domain: "satellite",
  capability: "satellite",
};

// A column or a local is a detail of something else. It anchors only when the ontology
// says outright that it is a first-class concept here.
const NEVER_ANCHOR = new Set<OntologyType>(["db_column", "variable"]);

const PRIOR_SCORE: Record<SpatialRole, number> = { anchor: 6, either: 3, satellite: 0 };

// How well one relationship explains "these two belong together", in the order a site
// should prefer: ownership, then persistence, then calls, then flow, then governance,
// then the rest. Zero would mean unexplainable, and nothing here is.
const BOND: Record<RelationshipType, number> = {
  contains: 100,

  reads: 80,
  writes: 80,
  stores: 80,

  calls: 60,

  produces: 50,
  consumes: 50,
  sends: 50,
  receives: 50,

  validates: 40,
  transforms: 40,

  implements: 20,
  represents: 20,
  depends_on: 20,
  triggers: 20,
  schedules: 20,
  routes_to: 20,
  integrates_with: 20,
};

const OWNERSHIP = 100;

// What it costs to be explained at one remove. A payload produced by the client that
// integrates with a vendor still belongs in the vendor's site; a rule two things merely
// depend on does not get swallowed by whichever of them was placed first. One tier per
// hop, so only ownership and persistence reach far, and sites stay shallow.
const HOP_COST = 30;

const STORE_TYPES = new Set<RelationshipType>(["reads", "writes", "stores"]);
const FLOW_TYPES = new Set<RelationshipType>(["produces", "consumes", "sends", "receives"]);
const DRIVE_TYPES = new Set<RelationshipType>(["triggers", "schedules", "routes_to"]);

const EXTERNAL_TYPES = new Set<OntologyType>(["external_vendor", "external_api"]);
const PERSISTENCE_TYPES = new Set<OntologyType>(["database", "db_table", "cache"]);
const EXECUTION_TYPES = new Set<OntologyType>([
  "scheduled_job",
  "worker",
  "workflow",
  "queue",
  "trigger",
  "api_endpoint",
  "ui_surface",
]);

const spatialRole = (component: Component): SpatialRole =>
  component.spatialRole ?? ROLE_PRIOR[component.type];

const canAnchor = (component: Component): boolean =>
  component.spatialRole === "anchor" || !NEVER_ANCHOR.has(component.type);

type Tally = {
  children: number;
  strength: number;
  store: number;
  flow: number;
  drives: number;
  integrates: number;
  port: boolean;
};

const emptyTally = (): Tally => ({
  children: 0,
  strength: 0,
  store: 0,
  flow: 0,
  drives: 0,
  integrates: 0,
  port: false,
});

// One pass over the model, so scoring never walks the graph per candidate.
function tallies(record: OntologyRecord): Map<string, Tally> {
  const out = new Map<string, Tally>();
  const at = (id: string) => {
    let row = out.get(id);
    if (!row) {
      row = emptyTally();
      out.set(id, row);
    }
    return row;
  };

  for (const component of Object.values(record.components)) {
    at(component.id);
    if (component.parentId && record.components[component.parentId])
      at(component.parentId).children++;
  }

  for (const container of Object.values(record.containers))
    for (const port of container.ports)
      for (const id of port.componentIds) if (record.components[id]) at(id).port = true;

  for (const rel of Object.values(record.relationships)) {
    if (!record.components[rel.source] || !record.components[rel.target]) continue;
    const weight = Math.round(BOND[rel.type] / 20);
    at(rel.source).strength += weight;
    at(rel.target).strength += weight;
    // Centrality is directional: what a table has done to it is what makes it a table
    // worth gathering around, and what a job sets off is what makes it a job.
    if (STORE_TYPES.has(rel.type)) at(rel.target).store++;
    if (FLOW_TYPES.has(rel.type)) {
      at(rel.source).flow++;
      at(rel.target).flow++;
    }
    if (DRIVE_TYPES.has(rel.type)) at(rel.source).drives++;
    if (rel.type === "integrates_with") {
      at(rel.source).integrates++;
      at(rel.target).integrates++;
    }
  }

  return out;
}

// How much of a place this thing is. Integers throughout and capped term by term, so no
// single loud signal -- least of all raw degree -- can carry a candidate on its own.
function anchorWorthiness(component: Component, tally: Tally): number {
  const role = spatialRole(component);
  const external = EXTERNAL_TYPES.has(component.type) || tally.integrates > 0;
  const persists = PERSISTENCE_TYPES.has(component.type) || tally.store > 0;
  const executes = EXECUTION_TYPES.has(component.type) || tally.drives > 0;

  return (
    PRIOR_SCORE[role] * 2 +
    Math.min(tally.children, 6) * 2 +
    Math.min(tally.strength, 12) +
    Math.min(tally.store, 6) * 2 +
    Math.min(tally.flow, 6) +
    Math.min(tally.drives, 4) * 2 +
    (tally.port ? 5 : 0) +
    (external ? 6 : 0) +
    (persists ? 4 : 0) +
    (executes ? 4 : 0) +
    cost(component.type)
  );
}

type Bond = { weight: number; link: BondLink; targetId: string };

// Every explainable pair, strongest link only. Ownership is a bond in both directions:
// a column belongs around its table, and a table is explained by its columns.
function bonds(record: OntologyRecord): Map<string, Map<string, Bond>> {
  const out = new Map<string, Map<string, Bond>>();
  const put = (from: string, to: string, weight: number, link: BondLink) => {
    if (from === to) return;
    let row = out.get(from);
    if (!row) {
      row = new Map<string, Bond>();
      out.set(from, row);
    }
    const had = row.get(to);
    if (!had || weight > had.weight) row.set(to, { weight, link, targetId: to });
  };

  for (const component of Object.values(record.components)) {
    const parent = component.parentId;
    if (!parent || !record.components[parent]) continue;
    put(component.id, parent, OWNERSHIP, "child_of");
    put(parent, component.id, OWNERSHIP, "parent_of");
  }

  for (const rel of Object.values(record.relationships)) {
    if (!record.components[rel.source] || !record.components[rel.target]) continue;
    put(rel.source, rel.target, BOND[rel.type], rel.type);
    put(rel.target, rel.source, BOND[rel.type], rel.type);
  }

  return out;
}

const label = (record: OntologyRecord, id: string): string => {
  const component = record.components[id];
  return component ? naming(component).display : id;
};

function reasonFor(record: OntologyRecord, objectId: string, bond: Bond): SiteReason {
  const mine = label(record, objectId);
  const theirs = label(record, bond.targetId);

  if (bond.link === "child_of" || bond.link === "parent_of") {
    const child = bond.link === "child_of" ? objectId : bond.targetId;
    const schema = record.components[child]?.type === "db_column";
    const childName = bond.link === "child_of" ? mine : theirs;
    const parentName = bond.link === "child_of" ? theirs : mine;
    return {
      kind: schema ? "schema_child" : "owns_child",
      relationship: bond.link,
      targetId: bond.targetId,
      summary: schema
        ? `${childName} is a column of ${parentName}`
        : `${childName} belongs to ${parentName}`,
    };
  }

  return {
    kind: bond.link === "integrates_with" ? "boundary" : "strong_relationship",
    relationship: bond.link,
    targetId: bond.targetId,
    summary: `${mine} ${bond.link.replace(/_/g, " ")} ${theirs}`,
  };
}

function anchorReasonFor(
  record: OntologyRecord,
  anchorId: string,
  source: AnchorSource,
  nominated: string | null,
  alone: boolean,
): SiteReason {
  const mine = label(record, anchorId);
  if (source === "manual")
    return { kind: "placed", relationship: null, targetId: null, summary: `You placed ${mine} here` };
  if (source === "ai")
    return {
      kind: "nominated",
      relationship: null,
      targetId: null,
      summary: nominated ?? `${mine} was named the centre of this site`,
    };
  if (alone)
    return {
      kind: "sole",
      relationship: null,
      targetId: null,
      summary: `${mine} stands alone: nothing here explains it and it explains nothing here`,
    };
  return {
    kind: "organising",
    relationship: null,
    targetId: null,
    summary: `${mine} is what the objects around it organise around`,
  };
}

export function formSites(
  record: OntologyRecord,
  owner: Map<string, string>,
  previous: World | null,
): Sites {
  const tally = tallies(record);
  const bond = bonds(record);
  const of = new Map<string, SiteMembership>();
  const unplaced = new Map<string, string>();
  const refused = new Map<string, string>();

  // Land is a region, not a site: it owns the ground rather than standing on it, so a
  // nomination naming one can never be drawn and is reported instead of half-obeyed.
  for (const component of Object.values(record.components))
    if (component.spatialRole === "anchor" && !owner.has(component.id))
      refused.set(
        component.id,
        `${naming(component).display} is a ${component.type}, which is a region rather than something standing in one, so it cannot anchor a site`,
      );

  const score = new Map<string, number>();
  for (const id of owner.keys()) {
    const component = record.components[id];
    if (component) score.set(id, anchorWorthiness(component, tally.get(id) ?? emptyTally()));
  }

  const byTerritory = new Map<string, string[]>();
  for (const [id, territory] of owner) {
    if (!record.components[id]) continue;
    const list = byTerritory.get(territory);
    if (list) list.push(id);
    else byTerritory.set(territory, [id]);
  }

  // A hand-placed thing in the middle of its parcel is an anchor the user chose, and it
  // outranks every other opinion including the model's.
  const handPlaced = new Set<string>();
  for (const id of previous?.pinned ?? [])
    if (previous?.placements[id]?.slot === CENTRE) handPlaced.add(id);

  // The strongest explainable bond from this object to anything already standing, at the
  // discount its distance from that site's anchor costs. Null when nothing here explains
  // it, which is the only reason an object is ever left to stand alone.
  const strongest = (
    id: string,
    members: Iterable<string>,
    hop: Map<string, number>,
  ): { bond: Bond; reach: number } | null => {
    const row = bond.get(id);
    if (!row) return null;
    let best: { bond: Bond; reach: number } | null = null;
    for (const memberId of members) {
      const found = row.get(memberId);
      if (!found) continue;
      const reach = found.weight - HOP_COST * (hop.get(memberId) ?? 0);
      if (reach <= 0) continue;
      if (
        !best ||
        reach > best.reach ||
        (reach === best.reach &&
          ((score.get(found.targetId) ?? 0) > (score.get(best.bond.targetId) ?? 0) ||
            ((score.get(found.targetId) ?? 0) === (score.get(best.bond.targetId) ?? 0) &&
              found.targetId < best.bond.targetId)))
      )
        best = { bond: found, reach };
    }
    return best;
  };

  const sites: Site[] = [];

  for (const territory of [...byTerritory.keys()].sort()) {
    const members = byTerritory.get(territory)!;
    const ranked = members
      .slice()
      .sort((a, b) => (score.get(b)! - score.get(a)!) || (a < b ? -1 : 1));

    const anchors: string[] = [];
    const source = new Map<string, AnchorSource>();
    const nominatedReason = new Map<string, string | null>();

    const accept = (id: string, from: AnchorSource) => {
      anchors.push(id);
      source.set(id, from);
      nominatedReason.set(id, record.components[id]?.anchorReason ?? null);
    };

    for (const id of ranked) if (handPlaced.has(id)) accept(id, "manual");

    for (const id of ranked) {
      if (source.has(id)) continue;
      if (record.components[id]?.spatialRole === "anchor") accept(id, "ai");
    }

    // One ordered pass, strongest first. A candidate joins the site of whatever here it is
    // most strongly bonded to -- the anchor itself, or anything already standing in that
    // site, because a payload produced by a client that integrates with a vendor belongs
    // in the vendor's site and not in a site of its own. Only what nothing here explains
    // is left to stand alone. Bonding through a satellite is why the reason names the
    // object it was drawn in by rather than always naming the anchor.
    const siteOf = new Map<string, string>();
    const drawnInBy = new Map<string, Bond>();
    const hop = new Map<string, number>();
    for (const id of anchors) {
      siteOf.set(id, id);
      hop.set(id, 0);
    }

    for (const id of ranked) {
      if (source.has(id)) continue;
      const component = record.components[id]!;
      const role = spatialRole(component);

      // A place never becomes a detail of another place.
      if (role === "anchor" && component.spatialRole !== "satellite") {
        accept(id, "derived");
        siteOf.set(id, id);
        hop.set(id, 0);
        continue;
      }

      const best = strongest(id, siteOf.keys(), hop);
      if (best) {
        siteOf.set(id, siteOf.get(best.bond.targetId)!);
        hop.set(id, (hop.get(best.bond.targetId) ?? 0) + 1);
        drawnInBy.set(id, best.bond);
        continue;
      }

      // Wired to something, somewhere. A relationship the model knows about must never
      // vanish because the layout could not find a home for one of its ends, so anything
      // with an edge at all keeps a place on the map even when its type would not earn
      // one -- the road matters more than the tidiness.
      // Bonds to land do not count: the ground a thing stands on is not a road, and no
      // relationship is lost by leaving a column tied only to its service off the map.
      const wired = [...(bond.get(id)?.keys() ?? [])].some((other) => owner.has(other));

      // Nothing to orbit, nothing wired, and not a place in its own right. It keeps its
      // seat in the model and takes none of the map: a hex invented for a stray column
      // says something about the software that is not true.
      if (!wired && (role === "satellite" || !canAnchor(component))) {
        unplaced.set(
          id,
          `${label(record, id)} has no explainable bond to anything here, and a ${component.type} does not anchor a site on its own`,
        );
        continue;
      }

      accept(id, "derived");
      siteOf.set(id, id);
      hop.set(id, 0);
    }

    const orbit = new Map<string, Bond[]>();
    for (const id of anchors) orbit.set(id, []);
    for (const [id, anchorId] of siteOf) {
      const bondTo = drawnInBy.get(id);
      if (!bondTo) continue;
      orbit.get(anchorId)!.push({ weight: bondTo.weight, link: bondTo.link, targetId: id });
      of.set(id, {
        siteId: `site:${anchorId}`,
        anchorId,
        role: "satellite",
        reason: reasonFor(record, id, bondTo),
        source: "derived",
      });
    }

    for (const anchorId of anchors) {
      const ring = (orbit.get(anchorId) ?? [])
        .slice()
        .sort(
          (a, b) =>
            b.weight - a.weight ||
            (score.get(b.targetId) ?? 0) - (score.get(a.targetId) ?? 0) ||
            (a.targetId < b.targetId ? -1 : 1),
        )
        .map((entry) => entry.targetId);

      const kept = ring.slice(0, SITE_CAPACITY);
      for (const id of ring.slice(SITE_CAPACITY)) {
        of.delete(id);
        unplaced.set(
          id,
          `${label(record, anchorId)} already has ${SITE_CAPACITY} objects around it, and ${label(record, id)} is the least of them`,
        );
      }

      const from = source.get(anchorId)!;
      sites.push({
        id: `site:${anchorId}`,
        territory,
        anchorId,
        anchorSource: from,
        anchorReason: nominatedReason.get(anchorId) ?? null,
        satellites: kept,
      });
      of.set(anchorId, {
        siteId: `site:${anchorId}`,
        anchorId,
        role: "anchor",
        reason: anchorReasonFor(record, anchorId, from, nominatedReason.get(anchorId) ?? null, !kept.length),
        source: from,
      });
    }
  }

  // Deterministic order, and the concept a region is most about takes ground first.
  sites.sort(
    (a, b) =>
      (a.territory < b.territory ? -1 : a.territory > b.territory ? 1 : 0) ||
      (score.get(b.anchorId) ?? 0) - (score.get(a.anchorId) ?? 0) ||
      (a.anchorId < b.anchorId ? -1 : 1),
  );

  return { sites, of, unplaced, refused };
}
