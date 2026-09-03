import { HEX_SLOTS, LAND_TYPES, VISUAL_LIMIT, cost, freeStart, isDominant, reserve } from "./capacity";
import { distance, key, neighbors, parseKey, ring, type Hex } from "./hex";
import { journeyOf } from "./journey";
import {
  EXTERNAL_TERRITORY,
  WORLD_VERSION,
  emptyWorld,
  type Territory,
  type World,
} from "./types";
import type { OntologyRecord } from "../ontology/types";

// Who owns which land, and where each thing stands on it.
//
// The one rule everything here serves: a component that already has a parcel keeps it.
// Placement is incremental, never a re-pack. A territory grows because it ran out of
// room, never because a different arrangement would look tidier.

const ORIGIN: Hex = { q: 0, r: 0 };

// How many rows of land the whole journey leans across, however many stages it has. A
// handful: the lifecycle tilts the world, it does not stretch it into a column.
const JOURNEY_SPREAD = 5;

// What founding a territory weighs. Staying near the rest of the world counts for more
// than sitting on the right row, so the map stays a compact country with a road through
// it rather than a flowchart drawn in hexes.
const COMPACT = 1.6;
const NORTHING = 1;

// The row a stage leans towards: the first stages north of the middle, the last south.
const leanRow = (index: number, count: number): number =>
  Math.round(((index + 0.5) / Math.max(count, 1) - 0.5) * JOURNEY_SPREAD);

const innermostLandAncestor = (record: OntologyRecord, id: string): string | null => {
  let at: string | null = record.components[id]?.parentId ?? null;
  const seen = new Set<string>();
  while (at && !seen.has(at)) {
    seen.add(at);
    const component = record.components[at];
    if (!component) return null;
    if (LAND_TYPES.has(component.type)) return at;
    at = component.parentId;
  }
  return null;
};

const rootComponent = (record: OntologyRecord, id: string): string => {
  let at = id;
  const seen = new Set<string>();
  while (!seen.has(at)) {
    seen.add(at);
    const parent = record.components[at]?.parentId;
    if (!parent || !record.components[parent]) return at;
    at = parent;
  }
  return at;
};

function containerOf(record: OntologyRecord): Map<string, string> {
  const out = new Map<string, string>();
  for (const container of Object.values(record.containers))
    for (const member of container.componentIds) out.set(member, container.id);
  return out;
}

// Every place on the map. Containers are always territory; a component is territory when
// its type reads as a place rather than a thing.
export function territories(record: OntologyRecord): Map<string, Territory> {
  const held = containerOf(record);
  const out = new Map<string, Territory>();

  for (const container of Object.values(record.containers))
    out.set(container.id, {
      id: container.id,
      name: container.name,
      parentId: container.parentId && record.containers[container.parentId] ? container.parentId : null,
      kind: "container",
    });

  for (const component of Object.values(record.components)) {
    if (!LAND_TYPES.has(component.type)) continue;
    const land = innermostLandAncestor(record, component.id);
    const parent = land ?? held.get(rootComponent(record, component.id)) ?? null;
    out.set(component.id, { id: component.id, name: component.name, parentId: parent, kind: "component" });
  }

  return out;
}

// Which territory each thing stands in. Land itself is not in here: it is the ground,
// not something standing on it.
export function ownerOf(record: OntologyRecord): Map<string, string> {
  const held = containerOf(record);
  const out = new Map<string, string>();
  for (const component of Object.values(record.components)) {
    if (LAND_TYPES.has(component.type)) continue;
    const land = innermostLandAncestor(record, component.id);
    if (land) {
      out.set(component.id, land);
      continue;
    }
    out.set(component.id, held.get(rootComponent(record, component.id)) ?? EXTERNAL_TERRITORY);
  }
  return out;
}

// What a thing wants to stand near: whatever it is already wired to, plus its own
// parent and the siblings under it. Preference only -- it never moves anything.
function attractions(record: OntologyRecord): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const push = (a: string, b: string) => {
    const list = out.get(a);
    if (list) list.push(b);
    else out.set(a, [b]);
  };
  for (const rel of Object.values(record.relationships)) {
    push(rel.source, rel.target);
    push(rel.target, rel.source);
  }
  for (const component of Object.values(record.components)) {
    if (!component.parentId || !record.components[component.parentId]) continue;
    push(component.id, component.parentId);
    push(component.parentId, component.id);
  }
  return out;
}

// Which places actually talk to which, so a supporting territory can be set down beside
// the stage it supports rather than wherever there was room.
function neighbourly(record: OntologyRecord, owner: Map<string, string>): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  const add = (a: string, b: string) => {
    if (a === b) return;
    const row = out.get(a) ?? new Map<string, number>();
    row.set(b, (row.get(b) ?? 0) + 1);
    out.set(a, row);
  };
  for (const rel of Object.values(record.relationships)) {
    const a = owner.get(rel.source);
    const b = owner.get(rel.target);
    if (!a || !b) continue;
    add(a, b);
    add(b, a);
  }
  return out;
}

export function placeWorld(record: OntologyRecord, previous: World | null): World {
  const terr = territories(record);
  const owner = ownerOf(record);
  const wants = attractions(record);
  const journey = journeyOf(record);
  // A world laid out to mean something else is not spatial memory worth keeping. The
  // arrangement is founded again once, and is permanent from then on.
  const prev =
    previous && previous.version === WORLD_VERSION
      ? previous
      : { ...emptyWorld(), pinned: previous?.pinned ?? [] };

  if (owner.size && !terr.has(EXTERNAL_TERRITORY)) {
    for (const t of owner.values())
      if (t === EXTERNAL_TERRITORY) {
        terr.set(EXTERNAL_TERRITORY, {
          id: EXTERNAL_TERRITORY,
          name: "Outside",
          parentId: null,
          kind: "external",
        });
        break;
      }
  }

  const world: World = {
    version: WORLD_VERSION,
    placements: {},
    owners: {},
    homes: {},
    pinned: prev.pinned.filter((id) => owner.has(id)),
  };

  // A parcel a territory claimed stays claimed, even once what stood on it is gone.
  // Empty ground is fine; compacting the world is what destroys spatial memory.
  const held = new Map<string, Hex[]>();
  for (const [hexKey, t] of Object.entries(prev.owners)) {
    if (!terr.has(t)) continue;
    world.owners[hexKey] = t;
    const list = held.get(t);
    if (list) list.push(parseKey(hexKey));
    else held.set(t, [parseKey(hexKey)]);
  }
  for (const [t, hexKey] of Object.entries(prev.homes))
    if (world.owners[hexKey] === t) world.homes[t] = hexKey;

  const units = new Map<string, boolean[]>();
  const standing = new Map<string, number>();
  const unitsOf = (hexKey: string) => {
    let u = units.get(hexKey);
    if (!u) {
      u = new Array<boolean>(HEX_SLOTS).fill(false);
      units.set(hexKey, u);
    }
    return u;
  };
  const fits = (hexKey: string, slot: number, weight: number) => {
    const slots = reserve(slot, weight);
    if (!slots) return false;
    const u = unitsOf(hexKey);
    return slots.every((s) => !u[s]);
  };
  const take = (hexKey: string, slot: number, weight: number) => {
    const u = unitsOf(hexKey);
    for (const s of reserve(slot, weight) ?? []) u[s] = true;
    standing.set(hexKey, (standing.get(hexKey) ?? 0) + 1);
  };
  // A parcel can be numerically half empty and still be too busy to read. Past this,
  // look for another parcel before cramming another structure onto this one.
  const crowded = (hexKey: string) => (standing.get(hexKey) ?? 0) >= VISUAL_LIMIT;
  // Ground kept clear: the home of a territory that owns no land, so nothing settles on
  // the spot its marker stands on.
  const reserved = new Set<string>();
  const claim = (hex: Hex, t: string) => {
    world.owners[key(hex)] = t;
    const list = held.get(t);
    if (list) list.push(hex);
    else held.set(t, [hex]);
  };

  // A hand-placed thing is authoritative: it is kept before anything else can take the
  // ground out from under it.
  const pinnedFirst = [...new Set([...world.pinned, ...Object.keys(prev.placements)])];
  for (const id of pinnedFirst) {
    const at = prev.placements[id];
    const t = owner.get(id);
    if (!at || !t) continue;
    const hexKey = key(at);
    const mine = world.pinned.includes(id);
    // Re-clustering moves a component to different land, and its old parcel is not it.
    if (!mine && world.owners[hexKey] !== t) continue;
    const weight = cost(record.components[id].type);
    if (!fits(hexKey, at.slot, weight)) continue;
    if (mine && !world.owners[hexKey]) claim(at, t);
    world.placements[id] = at;
    take(hexKey, at.slot, weight);
  }

  // Somewhere for a new territory to stand: a parcel whose whole neighbourhood is
  // unclaimed, so it is founded with room to grow. Of those, the one that keeps the
  // world compact -- and, all else close to equal, the one on the row the journey wants.
  const found = (row: number | null): Hex => {
    let best: Hex | null = null;
    let bestScore = Infinity;
    for (let radius = 0; radius < 60; radius++) {
      for (const hex of ring(ORIGIN, radius)) {
        if (world.owners[key(hex)] || reserved.has(key(hex))) continue;
        if (neighbors(hex).some((n) => world.owners[key(n)] || reserved.has(key(n)))) continue;
        const score = radius * COMPACT + (row === null ? 0 : Math.abs(hex.r - row) * NORTHING);
        if (score < bestScore || (score === bestScore && best && key(hex) < key(best))) {
          best = hex;
          bestScore = score;
        }
      }
      // Nothing further out can beat what is already found: the ring alone costs more.
      if (best && (radius + 1) * COMPACT >= bestScore) break;
    }
    return best ?? ORIGIN;
  };

  // North is where the work arrives, south is where it ends up. This is a lean on the
  // packing, not a lane: the ground is taken in journey order and each territory settles
  // wherever keeps the country whole.
  const stages = journey.stages.filter((id) => terr.has(id));
  const rowOf = new Map<string, number>();
  stages.forEach((id, index) => rowOf.set(id, leanRow(index, stages.length)));

  // A place that only supports a stage leans on the same row as the stage it supports.
  const near = neighbourly(record, owner);
  const supports = (t: string): number | null => {
    let best: string | null = null;
    let most = 0;
    for (const [other, count] of near.get(t) ?? [])
      if (rowOf.has(other) && (count > most || (count === most && best && other < best))) {
        best = other;
        most = count;
      }
    return best === null ? null : rowOf.get(best)!;
  };

  // What actually stands somewhere. A territory nobody has mapped anything into is a
  // concept, not a country: it keeps a spot on the map and is drawn as a marker, but it
  // does not claim land it has nothing to put on.
  const settled = new Set<string>();
  for (const t of owner.values()) settled.add(t);
  // A place whose land is really its children's land is not a marker either -- it is a
  // grouping, and the children are what stand on the map.
  const umbrella = new Set<string>();
  for (const place of terr.values()) if (place.parentId) umbrella.add(place.parentId);

  for (const t of [...stages, ...[...terr.keys()].filter((id) => !rowOf.has(id)).sort()]) {
    if (world.homes[t] || (!settled.has(t) && umbrella.has(t))) continue;
    // Outside systems are the frontier, beyond where the work begins.
    const row =
      t === EXTERNAL_TERRITORY
        ? leanRow(0, stages.length) - 1
        : (rowOf.get(t) ?? supports(t));
    const home = found(row ?? null);
    world.homes[t] = key(home);
    if (settled.has(t)) claim(home, t);
    else reserved.add(key(home));
  }

  // Whatever is already standing that this one wants to be near, averaged. Falls back to
  // the territory's founding parcel.
  const pull = (id: string, t: string): Hex => {
    let q = 0;
    let r = 0;
    let n = 0;
    for (const other of wants.get(id) ?? []) {
      const at = world.placements[other];
      if (!at || world.owners[key(at)] !== t) continue;
      q += at.q;
      r += at.r;
      n++;
    }
    if (!n) return parseKey(world.homes[t] ?? key(ORIGIN));
    return { q: Math.round(q / n), r: Math.round(r / n) };
  };

  const pending = [...owner.keys()]
    .filter((id) => !world.placements[id])
    .sort((a, b) => {
      const ta = owner.get(a)!;
      const tb = owner.get(b)!;
      if (ta !== tb) return ta < tb ? -1 : 1;
      // Heaviest first: a table that needs half a tile should not be locked out by the
      // helpers that could have gone anywhere.
      const byWeight = cost(record.components[b].type) - cost(record.components[a].type);
      return byWeight || (a < b ? -1 : 1);
    });

  for (const id of pending) {
    const t = owner.get(id)!;
    const weight = cost(record.components[id].type);
    const towards = pull(id, t);

    const owned = (held.get(t) ?? []).slice().sort((a, b) => {
      const byNear = distance(a, towards) - distance(b, towards);
      return byNear || (key(a) < key(b) ? -1 : 1);
    });

    const dominant = isDominant(record.components[id].type);
    let target: { hex: Hex; slot: number } | null = null;
    for (const hex of owned) {
      if (crowded(key(hex))) continue;
      const slot = freeStart(unitsOf(key(hex)), weight, dominant);
      if (slot >= 0) {
        target = { hex, slot };
        break;
      }
    }

    // Full. The border moves outward, from the edge nearest what this thing belongs
    // beside -- which is how a territory ends up the shape its contents made it.
    if (!target) {
      // Land is taken from the border nearest what this thing belongs beside -- but never
      // into contact with another territory. Regions are separated by neutral ground, so
      // touching parcels always mean the same country.
      const open = (side: Hex) =>
        !world.owners[key(side)] &&
        !reserved.has(key(side)) &&
        !neighbors(side).some((n) => {
          const held = world.owners[key(n)];
          return (held && held !== t) || reserved.has(key(n));
        });

      let best: Hex | null = null;
      let bestScore = Infinity;
      for (const hex of held.get(t) ?? [])
        for (const side of neighbors(hex)) {
          if (!open(side)) continue;
          const score = distance(side, towards);
          if (score < bestScore || (score === bestScore && best && key(side) < key(best))) {
            best = side;
            bestScore = score;
          }
        }
      const hex = best ?? found(rowOf.get(t) ?? supports(t) ?? null);
      claim(hex, t);
      target = { hex, slot: 0 };
    }

    world.placements[id] = { q: target.hex.q, r: target.hex.r, slot: target.slot };
    take(key(target.hex), target.slot, weight);
  }

  return world;
}

// Every parcel a territory holds. The border is drawn from this, never from a shape.
export function hexesByTerritory(world: World): Map<string, Hex[]> {
  const out = new Map<string, Hex[]>();
  for (const [hexKey, t] of Object.entries(world.owners)) {
    const list = out.get(t);
    if (list) list.push(parseKey(hexKey));
    else out.set(t, [parseKey(hexKey)]);
  }
  return out;
}
