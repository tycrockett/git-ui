import { RING_SLOTS } from "./capacity";
import { add, distance, scale, spiral, type Hex } from "./hex";
import type { Journey } from "./journey";
import type { Sites } from "./site";
import { EXTERNAL_TERRITORY, type Territory } from "./types";

// Regions are laid out before anything stands on them, and nothing that stands on them
// moves one afterwards. A region's size comes from what it has to hold; its position
// comes from where it sits in the work. Node placement is a later, smaller question
// asked inside bounds that are already decided.

export type Region = {
  id: string;
  // Parcels the region has to hold, and the blob that holds them.
  need: number;
  radius: number;
  centre: Hex;
  cells: Hex[];
};

// Clear ground between two regions, in parcels. A border only reads as a border if
// there is nothing on either side of it.
const GAP = 2;
// Rows kept above a region for its own name, so a title never has to find room among
// somebody else's structures.
const TITLE_ROWS = 2;

// How wide one character of a region's name is, in parcels. A title is set across its own
// land, so the columns have to be at least as far apart as the longest name is wide or
// the name has to shrink until it cannot be read.
const TITLE_CHAR = 0.22;

const capacity = (radius: number) => 1 + 3 * radius * (radius + 1);

const radiusFor = (need: number): number => {
  let radius = 1;
  while (capacity(radius) < need) radius++;
  return radius;
};

// What a region has to hold. A site is one parcel -- an anchor in the middle and six
// places around it -- and only a site with more than six things to say needs another.
export function measure(sites: Sites): Map<string, number> {
  const out = new Map<string, number>();
  for (const site of sites.sites) {
    const spill = Math.max(0, site.satellites.length - RING_SLOTS);
    const need = 1 + Math.ceil(spill / RING_SLOTS);
    out.set(site.territory, (out.get(site.territory) ?? 0) + need);
  }
  return out;
}

export function layoutRegions(
  terr: Map<string, Territory>,
  sites: Sites,
  journey: Journey | null,
): Map<string, Region> {
  const need = measure(sites);
  const ids = [...need.keys()].filter((id) => terr.has(id) || id === EXTERNAL_TERRITORY);
  if (!ids.length) return new Map();

  const stageOf = (id: string) => journey?.stages.indexOf(id) ?? -1;
  const onJourney = ids
    .filter((id) => id !== EXTERNAL_TERRITORY && stageOf(id) >= 0)
    .sort((a, b) => stageOf(a) - stageOf(b));
  const supporting = ids
    .filter((id) => id !== EXTERNAL_TERRITORY && stageOf(id) < 0)
    .sort();
  const outside = ids.filter((id) => id === EXTERNAL_TERRITORY);

  const radius = new Map(ids.map((id) => [id, radiusFor(need.get(id)!)]));
  const widest = Math.max(...ids.map((id) => (terr.get(id)?.name ?? id).length));
  // Whichever is bigger: room for the blobs, or room for the longest name written over
  // one. Title space is part of what a region measures, not something found afterwards.
  const pitch = Math.max(
    2 * Math.max(1, ...radius.values()) + GAP,
    Math.ceil(widest * TITLE_CHAR) + GAP,
  );
  const down = 2 * Math.max(1, ...radius.values()) + GAP + TITLE_ROWS;

  // Two lattice steps whose every whole-number combination is at least `pitch` apart, so
  // two blobs can never reach each other however the grid is filled. The row step leans
  // back along q by half its own length, which is what keeps the rows stacked squarely
  // instead of drifting east as they descend.
  const east: Hex = { q: pitch, r: 0 };
  const south: Hex = { q: -Math.floor(down / 2), r: down };
  const spot = (col: number, row: number): Hex => add(scale(east, col), scale(south, row));

  const cols = Math.max(3, Math.ceil(Math.sqrt(Math.max(onJourney.length, 1) * 1.6)));

  const out = new Map<string, Region>();
  let row = 0;
  const lay = (group: string[], perRow: number) => {
    if (!group.length) return;
    group.forEach((id, index) => {
      const r = radius.get(id)!;
      const centre = spot(index % perRow, row + Math.floor(index / perRow));
      out.set(id, { id, need: need.get(id)!, radius: r, centre, cells: spiral(centre, r) });
    });
    // Each group starts on its own row, so the process, what supports it and what is
    // outside it never share a band of the map.
    row += Math.ceil(group.length / perRow);
  };

  lay(onJourney, cols);
  lay(supporting, cols);
  lay(outside, Math.max(1, outside.length));
  return out;
}

// Every pair of regions is at least this far apart, measured centre to centre minus what
// each one occupies. Zero would mean touching; the layout holds it at GAP.
export function separation(a: Region, b: Region): number {
  return distance(a.centre, b.centre) - a.radius - b.radius;
}
