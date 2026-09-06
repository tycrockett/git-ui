import { distance, key, ring, scale as scaleHex, spiral, type Hex } from "./hex";
import type { Journey, Spine } from "./journey";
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

// Which way the work runs. Pointy-top axial: +q is due east, so the trunk is laid out
// left to right and the reader's eye follows it without being told to.
const EAST: Hex = { q: 1, r: 0 };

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
  spine: Spine | null = null,
): Map<string, Region> {
  const need = measure(sites);
  const ids = [...need.keys()].filter((id) => terr.has(id) || id === EXTERNAL_TERRITORY);
  if (!ids.length) return new Map();

  const radius = new Map(ids.map((id) => [id, radiusFor(need.get(id)!)]));
  const has = new Set(ids);
  const pull = (id: string) => [...(near.get(id) ?? [])].reduce((n, [, w]) => n + w, 0);

  // The story first: the territories work actually runs through, in the order it runs
  // through them. Everything else on the landmass supports that story from beside it.
  const trunk = (spine?.trunk ?? journey?.stages ?? []).filter(
    (id) => has.has(id) && id !== EXTERNAL_TERRITORY,
  );
  const onTrunk = new Set(trunk);
  const aside = ids
    .filter((id) => id !== EXTERNAL_TERRITORY && !onTrunk.has(id))
    .sort((a, b) => pull(b) - pull(a) || (a < b ? -1 : 1));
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

  // How much clear ground a region of this size would have around it here. Negative is
  // an overlap; CORRIDOR is a shared border; anything larger is water.
  const gapAt = (centre: Hex, r: number): number =>
    Math.min(
      Infinity,
      ...[...out.values()].map((p) => distance(centre, p.centre) - r - p.radius),
    );
  const clears = (centre: Hex, r: number, gap: number) => gapAt(centre, r) >= gap;

  // Where a region can go: hard against the coast of what is already settled, one corridor
  // out. Nothing may be placed on the line the trunk runs along -- that band is the story,
  // and it is sealed by construction, so supporting land settles above or below it.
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

  // 1. The trunk, laid straight along the reading direction. Consecutive stages share a
  // border, so the sequence is legible with every line and label taken away.
  let along = 0;
  trunk.forEach((id, index) => {
    const r = radius.get(id)!;
    if (index) along += radius.get(trunk[index - 1])! + r + CORRIDOR;
    settle(id, scaleHex(EAST, along));
  });
  if (!trunk.length && ids.length) settle(aside.shift() ?? ids[0], ORIGIN);

  // Which side of the story a supporting region belongs on. Work that ends up here is
  // downstream of the journey and sits below it; work that feeds the journey sits above.
  // Even, and the sides are simply balanced so neither shoulder of the map is empty.
  let flip = -1;
  const sideOf = (id: string): number => {
    const arrives = spine?.inflow.get(id) ?? 0;
    const leaves = spine?.outflow.get(id) ?? 0;
    if (arrives > leaves) return 1;
    if (leaves > arrives) return -1;
    flip = -flip;
    return flip;
  };

  // 2. Supporting land, beside the story. Scored on what it works with, held against the
  // coast so the landmass stays one piece, and kept on its own side of the trunk.
  const bestAside = (id: string, side: number, strict: boolean): Hex | null => {
    const r = radius.get(id)!;
    const weights = near.get(id) ?? new Map<string, number>();
    const anchors = trunk.filter((t) => out.has(t));
    if (!anchors.length) anchors.push(...out.keys());
    let best: Hex | null = null;
    let bestScore = Infinity;
    for (const hex of coast(r, CORRIDOR)) {
      if (strict && side && Math.sign(hex.r) !== side) continue;
      // Water is not structure. Anything that drifts past a shared border pays for it,
      // which is what keeps our own regions one continent rather than an archipelago.
      let score = Math.max(0, gapAt(hex, r) - CORRIDOR) * 40;
      // Measured against the story, never against the other supporting land. Scoring
      // against everything placed drags each one toward the middle and they stack into a
      // blob; measured against the trunk they spread along it, which is what a shoulder is.
      for (const id of anchors)
        score += (1 + (weights.get(id) ?? 0) * 4) * distance(hex, out.get(id)!.centre);
      if (score < bestScore || (score === bestScore && best && key(hex) < key(best))) {
        best = hex;
        bestScore = score;
      }
    }
    return best;
  };

  const sides = new Map(aside.map((id) => [id, sideOf(id)]));
  const place = (id: string) => {
    const side = sides.get(id) ?? 0;
    settle(id, bestAside(id, side, true) ?? bestAside(id, side, false) ?? ORIGIN);
  };
  aside.forEach(place);
  // One sweep back. Settling in order means a region could only reach for what was
  // already there; now the whole landmass exists, each is offered the ground it would
  // have taken had it seen all of it.
  aside.forEach((id) => {
    const was = out.get(id)!;
    out.delete(id);
    const side = sides.get(id) ?? 0;
    settle(id, bestAside(id, side, true) ?? bestAside(id, side, false) ?? was.centre);
  });

  // 3. The outside is an island: set down off the coast of everything of ours, on the
  // side of whatever it deals with most.
  for (const id of offshore) {
    const r = radius.get(id)!;
    const weights = near.get(id) ?? new Map<string, number>();
    let best: Hex | null = null;
    let bestScore = Infinity;
    const end = out.get(trunk[trunk.length - 1] ?? "")?.centre ?? ORIGIN;
    for (const hex of coast(r, DETACH)) {
      // Off the coast nearest whatever it actually deals with. With nothing of ours to
      // lean on it stands past the end of the story rather than beside its beginning.
      let score = 0;
      for (const [other, weight] of weights) {
        const p = out.get(other);
        if (p) score += weight * distance(hex, p.centre);
      }
      if (!score) score = distance(hex, end);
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
