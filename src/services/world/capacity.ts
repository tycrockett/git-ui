import type { Point } from "./hex";
import type { OntologyType } from "../ontology/types";

// Land is finite, and so is the room inside one parcel. A hex has seven standing places
// -- a dominant middle and six around it -- and a component takes as many as it weighs.
// That is what makes a table feel substantial and a local variable feel like a detail.

// Territories own land; everything else occupies it. A container is always a territory,
// and these component types are the ones that read as a place rather than a thing.
export const LAND_TYPES = new Set<OntologyType>(["domain", "capability", "service"]);

export const HEX_SLOTS = 7;
export const RING_SLOTS = 6;
export const CENTRE = 0;

// A parcel can hold more than the eye can read at once. Past this, the allocator looks
// for another parcel before it fills this one to its numeric limit.
export const VISUAL_LIMIT = 4;

// Weight three or more takes the middle of the tile. Below that it belongs on the rim.
export const DOMINANT_WEIGHT = 3;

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
  domain: HEX_SLOTS,
  capability: HEX_SLOTS,
  service: HEX_SLOTS,
};

export const cost = (type: OntologyType): number => Math.min(HEX_SLOTS, COST[type] ?? 1);
export const isDominant = (type: OntologyType): boolean => cost(type) >= DOMINANT_WEIGHT;

// Which standing places a component starting here would take. Starting at the centre
// spills into the rim beside it; starting on the rim runs round it. Null when it does
// not fit at all.
export function reserve(start: number, weight: number): number[] | null {
  if (weight < 1 || weight > HEX_SLOTS) return null;
  if (start === CENTRE) return Array.from({ length: weight }, (_, i) => i);
  if (start < 1 || start > RING_SLOTS || weight > RING_SLOTS) return null;
  return Array.from({ length: weight }, (_, i) => ((start - 1 + i) % RING_SLOTS) + 1);
}

// Where a component of this weight would stand, or -1 when the parcel has no room for
// it. A dominant thing asks for the middle first; everything else stays out of it.
export function freeStart(taken: readonly boolean[], weight: number, dominant: boolean): number {
  const order = dominant
    ? [CENTRE, 1, 2, 3, 4, 5, 6]
    : [1, 2, 3, 4, 5, 6, CENTRE];
  for (const start of order) {
    const slots = reserve(start, weight);
    if (!slots) continue;
    if (slots.every((slot) => !taken[slot])) return start;
  }
  return -1;
}

// The rim sits this far out, in tile radii. Far enough that two neighbouring occupants
// read as two things standing apart rather than one cluster.
const RING_RADIUS = 0.61;

// Nothing is drawn closer than this to the tile's own edge, and no two occupants come
// closer than this to each other: a parcel is sized for its capacity, not filled to it.
export const SAFE_MARGIN = 0.05;
export const MIN_GAP = 0.12;

// The six standing places round the rim, clockwise from the top. Fixed, so a structure
// never drifts inside its own tile.
export function anchor(slot: number, size: number): Point {
  if (slot % HEX_SLOTS === CENTRE) return { x: 0, y: 0 };
  const index = (((slot - 1) % RING_SLOTS) + RING_SLOTS) % RING_SLOTS;
  const angle = (Math.PI / 180) * (-90 + 60 * index);
  return { x: Math.cos(angle) * size * RING_RADIUS, y: Math.sin(angle) * size * RING_RADIUS };
}

// Where a structure actually stands, and how large it is drawn. A rim object spanning
// several places sits at the middle of the arc it covers; a middle object holding the
// whole parcel fills it. Sublinear in weight, because a heavy thing and a light one
// cannot both be drawn proportional and still fit in the same tile.
//
// These are fractions of the tile, so growing the land grows the room between the
// structures on it rather than the structures themselves.
export function footprint(start: number, weight: number, size: number): { at: Point; radius: number } {
  const w = Math.min(Math.max(weight, 1), HEX_SLOTS);
  if (start === CENTRE)
    return {
      at: { x: 0, y: 0 },
      // Capped, because the middle has to stay clear of whatever is left on the rim --
      // holding four places does not entitle it to the room the other three need.
      radius: size * (w >= HEX_SLOTS ? 0.56 : Math.min(0.26, 0.115 + 0.048 * w)),
    };

  const index = (((start - 1) % RING_SLOTS) + RING_SLOTS) % RING_SLOTS;
  const span = Math.min(w, RING_SLOTS);
  // Centred on the arc it covers, but still on the rim: pulling a wide run inward is
  // what used to walk it into whatever holds the middle.
  const angle = (Math.PI / 180) * (-90 + 60 * (index + (span - 1) / 2));
  const out = size * RING_RADIUS;
  return {
    at: { x: Math.cos(angle) * out, y: Math.sin(angle) * out },
    // Capped so a wide rim run still ends inside the tile: the rim sits RING_RADIUS out
    // and the parcel's own inradius is size*√3/2.
    radius: size * Math.min(0.2, 0.085 + 0.04 * span),
  };
}
