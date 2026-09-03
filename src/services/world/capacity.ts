import type { Point } from "./hex";
import type { OntologyType } from "../ontology/types";

// Land is finite. A hex holds six units of occupancy and a component consumes as many
// of them as it weighs, so a table takes real room and a variable does not. This is
// what makes a big system physically big instead of scored.

// Territories own land; everything else occupies it. A container is always a territory,
// and these component types are the ones that read as a place rather than a thing.
export const LAND_TYPES = new Set<OntologyType>(["domain", "capability", "service"]);

export const HEX_SLOTS = 6;

export const COST: Record<OntologyType, number> = {
  variable: 1,
  db_column: 1,
  config: 1,
  file: 1,

  function: 2,
  business_rule: 2,
  api_endpoint: 2,
  event: 2,
  trigger: 2,
  scheduled_job: 2,
  worker: 2,
  model: 2,
  business_entity: 2,
  workflow: 2,

  queue: 3,
  db_table: 3,
  cache: 3,
  ui_surface: 3,
  infrastructure: 3,

  database: 4,
  external_vendor: 4,
  external_api: 4,

  // Land, never placed as an object. Here so a new ontology type cannot be added
  // without deciding what it weighs.
  domain: 6,
  capability: 6,
  service: 6,
};

export const cost = (type: OntologyType): number => Math.min(HEX_SLOTS, COST[type] ?? 1);

// The first unit index where `size` units are free in a row, or -1. Contiguous, so a
// structure's footprint is one shape rather than crumbs scattered round the tile.
export function freeStart(units: readonly boolean[], size: number): number {
  for (let start = 0; start + size <= HEX_SLOTS; start++) {
    let ok = true;
    for (let i = 0; i < size; i++) if (units[start + i]) { ok = false; break; }
    if (ok) return start;
  }
  return -1;
}

const ANCHOR_RADIUS = 0.42;

// The six standing places inside a hex, clockwise from the top. Fixed, so a structure
// never drifts within its own tile.
export function anchor(slot: number, size: number): Point {
  const angle = (Math.PI / 180) * (-90 + 60 * (slot % HEX_SLOTS));
  return { x: Math.cos(angle) * size * ANCHOR_RADIUS, y: Math.sin(angle) * size * ANCHOR_RADIUS };
}

// Where a structure of a given weight actually stands, relative to its hex centre. The
// units it holds are sectors of the tile: it sits at the middle of its own arc, and the
// more of the tile it holds the closer to the middle it stands, until something holding
// all six is the middle. Sublinear in weight, because two circles cannot both be drawn
// proportional to five units and one unit and still fit in the same parcel.
export function footprint(slot: number, weight: number, size: number): { at: Point; radius: number } {
  const w = Math.min(Math.max(weight, 1), HEX_SLOTS);
  const angle = (Math.PI / 180) * (-90 + 60 * ((slot % HEX_SLOTS) + (w - 1) / 2));
  const out = size * ANCHOR_RADIUS * (1 - (w - 1) / (HEX_SLOTS - 1));
  return {
    at: { x: Math.cos(angle) * out, y: Math.sin(angle) * out },
    radius: size * (0.15 + 0.035 * w),
  };
}
