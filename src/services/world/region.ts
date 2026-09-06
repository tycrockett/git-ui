import { distance, key, ring, spiral, type Hex } from "./hex";
import type { Journey } from "./journey";
import type { Sites } from "./site";
import type { OntologyRecord } from "../ontology/types";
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

// A road, not an ocean: one clear parcel between neighbourhoods. Enough that a border
// reads and a run has somewhere to travel, not so much that a region becomes an island.
const CORRIDOR = 1;

// How far the outside stands off the landmass. Somebody else's systems are islands on
// purpose -- that detachment is the whole distinction between ours and theirs.
const DETACH = 4;

const capacity = (radius: number) => 1 + 3 * radius * (radius + 1);

const radiusFor = (need: number): number => {
  let radius = 1;
  while (capacity(radius) < need) radius++;
  return radius;
};

// What a region has to hold. One parcel per object -- the anchor and every satellite --
// because a name is written on its own object's ground and needs the room to be read.
const ORIGIN: Hex = { q: 0, r: 0 };

export function measure(sites: Sites): Map<string, number> {
  const out = new Map<string, number>();
  for (const site of sites.sites) {
    const need = 1 + site.satellites.length;
    out.set(site.territory, (out.get(site.territory) ?? 0) + need);
  }
  return out;
}

// How much two regions talk to each other. Geography follows topology: what a region
// works with is what it should end up beside.
export function affinity(
  record: OntologyRecord,
  owner: Map<string, string>,
): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  const bump = (a: string, b: string) => {
    if (a === b) return;
    const at = out.get(a) ?? new Map<string, number>();
    at.set(b, (at.get(b) ?? 0) + 1);
    out.set(a, at);
  };
  for (const rel of Object.values(record.relationships)) {
    const from = owner.get(rel.source);
    const to = owner.get(rel.target);
    if (!from || !to) continue;
    bump(from, to);
    bump(to, from);
  }
  return out;
}

export function layoutRegions(
  terr: Map<string, Territory>,
  sites: Sites,
  journey: Journey | null,
  near: Map<string, Map<string, number>> = new Map(),
): Map<string, Region> {
  const need = measure(sites);
  const ids = [...need.keys()].filter((id) => terr.has(id) || id === EXTERNAL_TERRITORY);
  if (!ids.length) return new Map();

  const radius = new Map(ids.map((id) => [id, radiusFor(need.get(id)!)]));
  const stageOf = (id: string) => journey?.stages.indexOf(id) ?? -1;
  const pull = (id: string) => [...(near.get(id) ?? [])].reduce((n, [, w]) => n + w, 0);

  // The work first, in the order it runs, then whatever supports it most heavily. What is
  // outside is not part of the landmass and is set down last, off the coast.
  const inland = ids
    .filter((id) => id !== EXTERNAL_TERRITORY)
    .sort((a, b) => {
      const sa = stageOf(a);
      const sb = stageOf(b);
      if (sa >= 0 && sb >= 0) return sa - sb;
      if (sa >= 0) return -1;
      if (sb >= 0) return 1;
      return pull(b) - pull(a) || (a < b ? -1 : 1);
    });
  const offshore = ids.filter((id) => id === EXTERNAL_TERRITORY);

  const out = new Map<string, Region>();
  const settle = (id: string, centre: Hex) =>
    out.set(id, {
      id,
      need: need.get(id)!,
      radius: radius.get(id)!,
      centre,
      cells: spiral(centre, radius.get(id)!),
    });

  const clears = (centre: Hex, r: number, gap: number) =>
    [...out.values()].every((p) => distance(centre, p.centre) >= r + p.radius + gap);

  // Where a region can go: hard against the coast of what is already settled, one corridor
  // out. Of those, the parcel that keeps it nearest the regions it actually works with --
  // which is what makes the continent's shape mean something.
  const coast = (r: number, gap: number): Hex[] => {
    const seen = new Set<string>();
    const spots: Hex[] = [];
    for (const p of out.values())
      for (let step = 0; step <= 2; step++)
        for (const hex of ring(p.centre, p.radius + r + gap + step)) {
          const k = key(hex);
          if (seen.has(k)) continue;
          seen.add(k);
          if (clears(hex, r, gap)) spots.push(hex);
        }
    return spots;
  };

  // Where a region wants to be, given everything already on the map.
  const bestSpot = (id: string, previous: string | undefined): Hex | null => {
    const r = radius.get(id)!;
    const weights = near.get(id) ?? new Map<string, number>();
    let best: Hex | null = null;
    let bestScore = Infinity;
    for (const hex of coast(r, CORRIDOR)) {
      let score = 0;
      for (const p of out.values())
        // Distance costs in proportion to how much the two work together, so a region
        // heavily wired to another cannot settle far from it.
        score += (1 + (weights.get(p.id) ?? 0) * 4) * distance(hex, p.centre);
      // A gentle lean on keeping consecutive stages of the work next to each other.
      const before = previous ? out.get(previous) : undefined;
      if (before) score += distance(hex, before.centre) * 3;
      if (score < bestScore || (score === bestScore && best && key(hex) < key(best))) {
        best = hex;
        bestScore = score;
      }
    }
    return best;
  };

  inland.forEach((id, index) => {
    if (!index) return settle(id, ORIGIN);
    settle(id, bestSpot(id, inland[index - 1]) ?? ORIGIN);
  });

  // One sweep back over the coast. Settling in order means a region could only reach for
  // what was already there; now that the whole landmass exists, each one is offered the
  // ground it would have taken had it seen all of it.
  inland.forEach((id, index) => {
    if (!index) return;
    const was = out.get(id)!;
    out.delete(id);
    const spot = bestSpot(id, inland[index - 1]);
    settle(id, spot ?? was.centre);
  });

  // The outside is an island: set down off the coast of everything of ours, on the side
  // of whatever it deals with most.
  for (const id of offshore) {
    const r = radius.get(id)!;
    const weights = near.get(id) ?? new Map<string, number>();
    let best: Hex | null = null;
    let bestScore = Infinity;
    for (const hex of coast(r, DETACH)) {
      let score = distance(hex, ORIGIN);
      for (const [other, weight] of weights) {
        const p = out.get(other);
        if (p) score += weight * distance(hex, p.centre) * 0.5;
      }
      if (score < bestScore || (score === bestScore && best && key(hex) < key(best))) {
        best = hex;
        bestScore = score;
      }
    }
    if (best) settle(id, best);
  }

  return out;
}

// Every pair of regions is at least this far apart, measured centre to centre minus what
// each one occupies. Zero would mean touching; the layout holds it at GAP.
export function separation(a: Region, b: Region): number {
  return distance(a.centre, b.centre) - a.radius - b.radius;
}
