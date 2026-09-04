import { CENTRE, HEX_SLOTS, LAND_TYPES, RING_SLOTS } from "./capacity";
import { distance, key, neighbors, parseKey, ring, type Hex } from "./hex";
import {
  LAYER_BAND,
  PERSISTENCE,
  TRANSPORT,
  isOutside,
  layersOf,
  territoryBands,
} from "./gravity";
import { journeyOf } from "./journey";
import { MAX_EXPANSION_HEXES, type Site, type Sites } from "./site";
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
// This module lays out sites, not loose objects: site.ts has already decided what each
// place is about, and a hex holds exactly one of those places -- its anchor in the
// middle, its satellites on the rim. A site with more to say grows into the hex next
// door rather than crowding the one it has.
//
// The one rule everything here serves: a component that already has a parcel keeps it.
// Placement is incremental, never a re-pack. A territory grows because it ran out of
// room, never because a different arrangement would look tidier.

const ORIGIN: Hex = { q: 0, r: 0 };

// How many rows of land the whole journey leans across, however many stages it has. A
// handful: the lifecycle tilts the world, it does not stretch it into a column.
const JOURNEY_SPREAD = 5;

// What founding a territory weighs. Architectural gravity counts for most: where a thing
// sits relative to the middle of the world is the first thing the map says, and it has to
// survive being weighed against keeping the country compact and against the row the work
// runs along. COMPACT is what is left of the old pull to the origin -- enough that the
// world stays a country rather than a diagram, not enough to flatten the bands.
const PULL = 1.6;
const COMPACT = 0.5;
const NORTHING = 1;

// How much a persistence site prefers to settle under the behaviour it serves rather
// than beside it. A tie-break inside a territory, never a band of its own: data stays
// with the responsibility that owns it.
const DEPTH = 0.8;

// How much a territory's growth stays in its own band rather than reaching straight for
// whatever it wants to be beside. Without it Outside grows inward towards the adapters
// it belongs next to and ends up interleaved with our own land, which is the one thing
// the border has to say clearly.
const SPREAD = 0.7;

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
    // Somebody else's system stands outside ours, whatever container names it. Naming a
    // vendor as part of a responsibility says we integrate with it, not that we own it,
    // and land inside our border would say the second thing.
    if (isOutside(component)) {
      out.set(component.id, EXTERNAL_TERRITORY);
      continue;
    }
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

// The outside is land like any other once something stands on it. Founded here rather
// than in territories(), which is handed the model and never the ownership map -- and
// anyone drawing the map has to add it the same way or the biggest field has no name.
export function withOutside(
  terr: Map<string, Territory>,
  owner: Map<string, string>,
): Map<string, Territory> {
  if (!terr.has(EXTERNAL_TERRITORY))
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
  return terr;
}

export function placeWorld(record: OntologyRecord, previous: World | null, sites: Sites): World {
  const terr = territories(record);
  const owner = ownerOf(record);
  const wants = attractions(record);
  const journey = journeyOf(record);
  const layer = layersOf(record);
  const bands = territoryBands(record, owner, layer);
  // A world laid out to mean something else is not spatial memory worth keeping. The
  // arrangement is founded again once, and is permanent from then on.
  const prev =
    previous && previous.version === WORLD_VERSION
      ? previous
      : { ...emptyWorld(), pinned: previous?.pinned ?? [] };
  const prevSites = prev.sites ?? {};

  const siteById = new Map<string, Site>();
  for (const site of sites.sites) siteById.set(site.id, site);

  withOutside(terr, owner);

  const world: World = {
    version: WORLD_VERSION,
    placements: {},
    owners: {},
    homes: {},
    pinned: prev.pinned.filter((id) => owner.has(id)),
    sites: {},
  };

  // A parcel a territory claimed stays claimed, even once what stood on it is gone.
  // Empty ground is fine; compacting the world is what destroys spatial memory.
  const held = new Map<string, Hex[]>();
  for (const [hexKey, t] of Object.entries(prev.owners)) {
    if (!terr.has(t)) continue;
    // The outside is not a region among ours -- it is what lies past our border, so its
    // ground is the one ground that is never inherited. Kept, it would hold whatever
    // parcel it was first founded on while our own country grew around it, which is how
    // somebody else's systems end up owning the middle of the map.
    if (t === EXTERNAL_TERRITORY) continue;
    world.owners[hexKey] = t;
    const list = held.get(t);
    if (list) list.push(parseKey(hexKey));
    else held.set(t, [parseKey(hexKey)]);
  }
  for (const [t, hexKey] of Object.entries(prev.homes))
    if (world.owners[hexKey] === t) world.homes[t] = hexKey;
  // A site keeps the parcels it settled, so its shape is spatial memory too.
  for (const [hexKey, siteId] of Object.entries(prevSites)) {
    const site = siteById.get(siteId);
    if (site && world.owners[hexKey] === site.territory) world.sites[hexKey] = siteId;
  }

  // One object per standing place now: the middle is a site's anchor and the rim is what
  // explains it, so there is nothing left for a multi-slot run to mean.
  const units = new Map<string, boolean[]>();
  const unitsOf = (hexKey: string) => {
    let u = units.get(hexKey);
    if (!u) {
      u = new Array<boolean>(HEX_SLOTS).fill(false);
      units.set(hexKey, u);
    }
    return u;
  };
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
  // ground out from under it. Everything else keeps its parcel only while the parcel
  // still belongs to its site -- re-forming a site is what moves an object.
  const pinnedFirst = [...new Set([...world.pinned, ...Object.keys(prev.placements)])];
  for (const id of pinnedFirst) {
    const at = prev.placements[id];
    const membership = sites.of.get(id);
    if (!at || !membership) continue;
    const site = siteById.get(membership.siteId);
    if (!site) continue;
    const hexKey = key(at);
    const mine = world.pinned.includes(id);
    if (!mine) {
      if (world.sites[hexKey] !== site.id) continue;
      // An anchor stands in the middle and a satellite never does.
      if (membership.role === "anchor" ? at.slot !== CENTRE : at.slot === CENTRE) continue;
    }
    if (unitsOf(hexKey)[at.slot]) continue;
    if (mine && !world.owners[hexKey]) claim(at, site.territory);
    if (mine && !world.sites[hexKey]) world.sites[hexKey] = site.id;
    world.placements[id] = at;
    unitsOf(hexKey)[at.slot] = true;
  }

  // Somewhere for a new territory to stand: a parcel whose whole neighbourhood is
  // unclaimed, so it is founded with room to grow. Of those, the one that keeps the
  // world compact -- and, all else close to equal, the one on the row the journey wants.
  const found = (row: number | null, band: number): Hex => {
    let best: Hex | null = null;
    let bestScore = Infinity;
    for (let radius = 0; radius < 60; radius++) {
      for (const hex of ring(ORIGIN, radius)) {
        if (world.owners[key(hex)] || reserved.has(key(hex))) continue;
        if (neighbors(hex).some((n) => world.owners[key(n)] || reserved.has(key(n)))) continue;
        const score =
          Math.abs(radius - band) * PULL +
          radius * COMPACT +
          (row === null ? 0 : Math.abs(hex.r - row) * NORTHING);
        if (score < bestScore || (score === bestScore && best && key(hex) < key(best))) {
          best = hex;
          bestScore = score;
        }
      }
      // Past the band both terms only grow, so nothing further out can win.
      if (best && radius > band && radius * COMPACT + (radius - band) * PULL >= bestScore) break;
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
  for (const site of sites.sites) settled.add(site.territory);
  // A place whose land is really its children's land is not a marker either -- it is a
  // grouping, and the children are what stand on the map.
  const umbrella = new Set<string>();
  for (const place of terr.values()) if (place.parentId) umbrella.add(place.parentId);

  // Past everything of ours, whatever ours has grown to. A fixed band cannot say this:
  // our own land keeps its parcels between runs, so the frontier moves and the outside
  // has to be founded relative to it or it lands in a pocket of our own country.
  const frontier = () => {
    let out = 0;
    for (const [hexKey, t] of Object.entries(world.owners))
      if (t !== EXTERNAL_TERRITORY) out = Math.max(out, distance(parseKey(hexKey), ORIGIN));
    return out + 2;
  };

  for (const t of [...stages, ...[...terr.keys()].filter((id) => !rowOf.has(id)).sort()]) {
    if (world.homes[t] || (!settled.has(t) && umbrella.has(t))) continue;
    // Outside systems stand at the frontier, and which frontier depends on which way
    // the work runs: a vendor that calls us is before the beginning, one we submit to is
    // past the end. Their own interactions say which, and only when they say nothing does
    // it fall back to the intake end.
    const row =
      t === EXTERNAL_TERRITORY
        ? (supports(t) ?? leanRow(0, stages.length)) - 1
        : (rowOf.get(t) ?? supports(t));
    if (t === EXTERNAL_TERRITORY) bands.set(t, frontier());
    const home = found(row ?? null, bands.get(t) ?? LAYER_BAND.inner);
    world.homes[t] = key(home);
    if (settled.has(t)) claim(home, t);
    else reserved.add(key(home));
  }

  // Whatever is already standing that this one wants to be near, averaged. Falls back to
  // the territory's founding parcel.
  const pull = (id: string, t: string): Hex => {
    // A queue, an event, a trigger: its whole role is joining two things, and they are
    // usually not both in this region. It is still placed on its own land -- so the
    // effect is the parcel of its own territory nearest the middle of what it connects.
    //
    // Somebody else's system is the same case: it means nothing except as the far side of
    // the adapter that reaches it, so it settles beyond that adapter. Otherwise every
    // outside system piles up at whichever end of the journey Outside was founded on,
    // and a carrier we submit to at the end would stand where the work arrives.
    const component = record.components[id];
    const anywhere = !!component && (TRANSPORT.has(component.type) || isOutside(component));
    let q = 0;
    let r = 0;
    let n = 0;
    for (const other of wants.get(id) ?? []) {
      const at = world.placements[other];
      if (!at || (!anywhere && world.owners[key(at)] !== t)) continue;
      q += at.q;
      r += at.r;
      n++;
    }
    if (!n) return parseKey(world.homes[t] ?? key(ORIGIN));
    return { q: Math.round(q / n), r: Math.round(r / n) };
  };

  const nearest = (towards: Hex) => (a: Hex, b: Hex) =>
    distance(a, towards) - distance(b, towards) || (key(a) < key(b) ? -1 : 1);

  // The same, with data drawn downward: south of what it serves reads as underneath it,
  // which is where storage belongs relative to the behaviour using it.
  const nearestBelow = (towards: Hex) => (a: Hex, b: Hex) =>
    distance(a, towards) - DEPTH * (a.r - towards.r) -
      (distance(b, towards) - DEPTH * (b.r - towards.r)) ||
    (key(a) < key(b) ? -1 : 1);

  // Land no site has taken. A parcel belongs to one site: that is the whole point of the
  // change, and it is what lets a hex be named after the thing it is about.
  const vacant = (hex: Hex) => !world.sites[key(hex)];

  // Land is taken from the border nearest what this thing belongs beside -- but never
  // into contact with another territory. Regions are separated by neutral ground, so
  // touching parcels always mean the same country.
  const open = (side: Hex, t: string) =>
    !world.owners[key(side)] &&
    !reserved.has(key(side)) &&
    !neighbors(side).some((n) => {
      const owns = world.owners[key(n)];
      return (owns && owns !== t) || reserved.has(key(n));
    });

  // Grow the border of a territory, from the edge nearest what wants the room -- which is
  // how a territory ends up the shape its contents made it.
  const grow = (t: string, towards: Hex, from: Hex[]): Hex | null => {
    const band = bands.get(t) ?? LAYER_BAND.inner;
    let best: Hex | null = null;
    let bestScore = Infinity;
    for (const hex of from)
      for (const side of neighbors(hex)) {
        if (!open(side, t)) continue;
        const score =
          distance(side, towards) + Math.abs(distance(side, ORIGIN) - band) * SPREAD;
        if (score < bestScore || (score === bestScore && best && key(side) < key(best))) {
          best = side;
          bestScore = score;
        }
      }
    return best;
  };

  const claimedBySite = new Map<string, Hex[]>();
  for (const [hexKey, siteId] of Object.entries(world.sites)) {
    const list = claimedBySite.get(siteId);
    if (list) list.push(parseKey(hexKey));
    else claimedBySite.set(siteId, [parseKey(hexKey)]);
  }

  // Sites arrive in order: territory, then the concept that region is most about. The
  // subject of a place takes its ground before the things that merely explain it.
  for (const site of sites.sites) {
    const t = site.territory;
    if (!terr.has(t)) continue;
    const towards = pull(site.anchorId, t);

    const standing = world.placements[site.anchorId];
    let core: Hex | null = standing ? { q: standing.q, r: standing.r } : null;

    if (!core) {
      const deep = PERSISTENCE.has(record.components[site.anchorId]?.type ?? "function");
      const order = deep ? nearestBelow(towards) : nearest(towards);
      const mine = (claimedBySite.get(site.id) ?? []).slice().sort(order);
      core =
        mine[0] ??
        (held.get(t) ?? []).slice().filter(vacant).sort(order)[0] ??
        grow(t, towards, held.get(t) ?? []) ??
        found(rowOf.get(t) ?? supports(t) ?? null, bands.get(t) ?? LAYER_BAND.inner);
      if (!world.owners[key(core)]) claim(core, t);
      world.placements[site.anchorId] = { q: core.q, r: core.r, slot: CENTRE };
      unitsOf(key(core))[CENTRE] = true;
    }

    world.sites[key(core)] = site.id;
    // Core first: an expansion is measured from the parcel the anchor stands on, so a
    // site stays one small settlement rather than a scatter with the same name.
    const parcels = [core, ...(claimedBySite.get(site.id) ?? []).filter((hex) => key(hex) !== key(core))];
    claimedBySite.set(site.id, parcels);

    const rim = (hex: Hex): number => {
      const u = unitsOf(key(hex));
      for (let slot = 1; slot <= RING_SLOTS; slot++) if (!u[slot]) return slot;
      return -1;
    };

    for (const id of site.satellites) {
      if (world.placements[id]) continue;

      let target: { hex: Hex; slot: number } | null = null;
      for (const hex of parcels) {
        const slot = rim(hex);
        if (slot > 0) {
          target = { hex, slot };
          break;
        }
      }

      // Full. A site with more to say grows the parcel next door and keeps its middle
      // clear: one anchor per site, so a second centre would claim a subject it has not
      // got. Beyond the cap the tail was already dropped by site.ts.
      if (!target && parcels.length <= MAX_EXPANSION_HEXES) {
        const beside =
          (held.get(t) ?? [])
            .filter((hex) => vacant(hex) && parcels.some((p) => distance(p, hex) === 1))
            .sort(nearest(core))[0] ?? grow(t, core, parcels);
        if (beside) {
          if (!world.owners[key(beside)]) claim(beside, t);
          world.sites[key(beside)] = site.id;
          parcels.push(beside);
          unitsOf(key(beside))[CENTRE] = true;
          target = { hex: beside, slot: 1 };
        }
      }

      if (!target) continue;
      world.placements[id] = { q: target.hex.q, r: target.hex.r, slot: target.slot };
      unitsOf(key(target.hex))[target.slot] = true;
    }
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

// Every parcel a site settled, core first. What lights together when one is picked.
export function hexesBySite(world: World): Map<string, Hex[]> {
  const out = new Map<string, Hex[]>();
  for (const [hexKey, siteId] of Object.entries(world.sites)) {
    const list = out.get(siteId);
    if (list) list.push(parseKey(hexKey));
    else out.set(siteId, [parseKey(hexKey)]);
  }
  return out;
}
