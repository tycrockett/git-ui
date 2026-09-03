import type { Point } from "./hex";
import type { OntologyType } from "../ontology/types";

// Land is finite, and so is the room inside one parcel. A hex is a site: one anchor in
// the middle saying what the place is about, and six standing places around it for the
// objects that explain it. One object per place -- the middle is the subject, the rim is
// the detail, and a hex with more to say grows a neighbour rather than crowding.

// Territories own land; everything else occupies it. A container is always a territory,
// and these component types are the ones that read as a place rather than a thing.
export const LAND_TYPES = new Set<OntologyType>(["domain", "capability", "service"]);

export const HEX_SLOTS = 7;
export const RING_SLOTS = 6;
export const CENTRE = 0;

// What a type weighs. No longer how much room it takes -- a site's shape comes from its
// anchor, not from arithmetic -- but still how substantial it reads, which breaks ties
// when two objects are equally well bonded and only one rim place is left.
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
  human_role: 4,

  // Land, never placed as an object. Here so a new ontology type cannot be added
  // without deciding what it weighs.
  domain: HEX_SLOTS,
  capability: HEX_SLOTS,
  service: HEX_SLOTS,
};

export const cost = (type: OntologyType): number => Math.min(HEX_SLOTS, COST[type] ?? 1);

export const isRim = (slot: number): boolean => slot !== CENTRE;

// The rim sits this far out, in tile radii. Far enough that two neighbouring occupants
// read as two things standing apart rather than one cluster.
const RING_RADIUS = 0.61;

// Nothing is drawn closer than this to the tile's own edge, and no two occupants come
// closer than this to each other: a parcel is sized for its capacity, not filled to it.
export const SAFE_MARGIN = 0.05;
export const MIN_GAP = 0.12;

// The anchor is drawn at twice a satellite, which is the whole point: the eye should find
// the subject of a hex before it finds anything standing around it. Both are fractions of
// the tile, so growing the land grows the room between structures rather than the
// structures themselves.
//
// These two numbers are what make a full site legible. Adjacent rim places are
// RING_RADIUS apart (the chord across 60 degrees), so two satellites leave 0.31 between
// them; the middle is RING_RADIUS from the rim, so anchor and satellite leave 0.16 --
// both clear of MIN_GAP. A satellite's outer edge reaches 0.76 against the parcel's own
// inradius of 0.866, clearing SAFE_MARGIN.
export const ANCHOR_RADIUS = 0.3;
export const SATELLITE_RADIUS = 0.15;

// The six standing places round the rim, clockwise from the top. Fixed, so a structure
// never drifts inside its own tile.
export function anchor(slot: number, size: number): Point {
  if (slot % HEX_SLOTS === CENTRE) return { x: 0, y: 0 };
  const index = (((slot - 1) % RING_SLOTS) + RING_SLOTS) % RING_SLOTS;
  const angle = (Math.PI / 180) * (-90 + 60 * index);
  return { x: Math.cos(angle) * size * RING_RADIUS, y: Math.sin(angle) * size * RING_RADIUS };
}

// Where a structure stands and how large it is drawn. The slot says which it is: the
// middle of a site is its anchor, and every other place is a satellite.
export function footprint(slot: number, size: number): { at: Point; radius: number } {
  return {
    at: anchor(slot, size),
    radius: size * (isRim(slot) ? SATELLITE_RADIUS : ANCHOR_RADIUS),
  };
}
