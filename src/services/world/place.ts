import { CENTRE, HEX_SLOTS, LAND_TYPES } from "./capacity";
import { distance, key, neighbors, parseKey, spiral, type Hex } from "./hex";
import { rolesOf, type ArchitecturalRole } from "./district";
import { TRANSPORT, isOutside } from "./gravity";
import { bridgeable } from "./grammar";
import { journeyOf, spineOf } from "./journey";
import { affinity, layoutRegions } from "./region";
import { type Site, type Sites } from "./site";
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

// A tie-break inside a territory, never a band of its own: what a thing is wired to and
// the bounds of its region both outrank where its kind prefers to sit.
const DISTRICT = 0.8;

// How much a role prefers the rim of its region over its middle. Externality is a radius
// rather than a bearing: the code that faces somebody else belongs at the edge of the
// feature, and the logic the feature exists for belongs in the middle of it.
const RADIAL = 0.5;

// Which way each role lies, the same way in every region, so that where a thing stands
// says what part of the architecture it is. The ways in face north, the state they work on
// sits south beneath them, integrations face east toward the systems they reach, and the
// logic it all exists for holds the middle. Somebody else's system needs no bearing -- it
// is already offshore.
export const BEARING: Record<ArchitecturalRole, Hex | null> = {
  entry: { q: 0, r: -1 },
  logic: null,
  data: { q: 0, r: 1 },
  integration: { q: 1, r: 0 },
  external: null,
};

export const RIM: Record<ArchitecturalRole, number> = {
  entry: 0,
  logic: -1,
  data: 0,
  integration: 1,
  external: 0,
};

// How far along its district's bearing a parcel lies. Axial components, not a true dot
// product: the same measure the southward tilt this generalises always used.
const along = (hex: Hex, towards: Hex, bearing: Hex | null): number =>
  bearing ? bearing.q * (hex.q - towards.q) + bearing.r * (hex.r - towards.r) : 0;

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
  // What happens between two places is drawn on the run between them, so it never stands
  // anywhere and never asks for ground. A hex has to mean something.
  const folded = bridgeable(record);
  const out = new Map<string, string>();
  for (const component of Object.values(record.components)) {
    if (LAND_TYPES.has(component.type) || folded.has(component.id)) continue;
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

// Placement is region-first: bounds are laid out from what each region holds and where it
// sits in the work, frozen, and only then filled. Nothing about a node moves a region.
// Claiming a parcel by hand. The allocator reads world.pinned before it reads anything
// else, so this is the whole of "the user's choice outranks the layout".
export function pin(world: World, id: string, q: number, r: number, slot: number): World {
  return {
    ...world,
    placements: { ...world.placements, [id]: { q, r, slot } },
    owners: { ...world.owners },
    sites: { ...world.sites },
    pinned: [...new Set([...world.pinned, id])],
  };
}

export function placeWorld(record: OntologyRecord, previous: World | null, sites: Sites): World {
  const terr = territories(record);
  const owner = ownerOf(record);
  const wants = attractions(record);
  const journey = journeyOf(record);
  const role = rolesOf(record);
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
  // What actually stands somewhere. A territory nobody has mapped anything into is a
  // concept, not a country: it keeps a spot on the map and is drawn as a marker, but it
  // does not claim land it has nothing to put on.
  const settled = new Set<string>();
  for (const site of sites.sites) settled.add(site.territory);
  // A place whose land is really its children's land is not a marker either -- it is a
  // grouping, and the children are what stand on the map.
  const umbrella = new Set<string>();
  for (const place of terr.values()) if (place.parentId) umbrella.add(place.parentId);

  // Regions first. Their bounds come from what they have to hold and where they sit in
  // the work, never from the objects that will stand in them, and nothing below moves
  // one: the rest of this function only decides where things go inside bounds that are
  // already settled.
  const regions = layoutRegions(
    terr,
    sites,
    journey,
    affinity(record, owner),
    spineOf(record, journey, owner, terr),
  );
  const held = new Map<string, Hex[]>();
  for (const region of regions.values()) {
    const cells: Hex[] = [];
    for (const cell of region.cells) {
      world.owners[key(cell)] = region.id;
      cells.push(cell);
    }
    held.set(region.id, cells);
    world.homes[region.id] = key(region.centre);
  }
  // A territory holding nothing keeps a spot to be drawn as a marker on, which is the one
  // case where a place has a home and no land. It stands on clear ground past everything
  // that was laid out, so a marker never sits on somebody's region.
  const markers = new Set<string>();
  const clearSpot = (): Hex => {
    for (const hex of spiral(ORIGIN, 200)) {
      const k = key(hex);
      if (world.owners[k] || markers.has(k)) continue;
      if (neighbors(hex).some((n) => world.owners[key(n)] || markers.has(key(n)))) continue;
      markers.add(k);
      return hex;
    }
    return ORIGIN;
  };
  for (const t of [...terr.keys()].sort())
    if (!regions.has(t) && !umbrella.has(t)) world.homes[t] ??= key(clearSpot());

  // A site keeps the parcels it settled, but only while they are still its region's.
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
      // Every object holds the middle of its own parcel now, anchor or not.
      if (at.slot !== CENTRE) continue;
    }
    if (unitsOf(hexKey)[at.slot]) continue;
    if (mine && !world.owners[hexKey]) claim(at, site.territory);
    if (mine && !world.sites[hexKey]) world.sites[hexKey] = site.id;
    world.placements[id] = at;
    unitsOf(hexKey)[at.slot] = true;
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

  const nearest =
    (towards: Hex, role: ArchitecturalRole | null = null, home: Hex | null = null) =>
    (a: Hex, b: Hex) => {
      const lean = (hex: Hex) =>
        distance(hex, towards) -
        DISTRICT * along(hex, towards, role ? BEARING[role] : null) -
        (role && home ? RADIAL * RIM[role] * distance(hex, home) : 0);
      return lean(a) - lean(b) || (key(a) < key(b) ? -1 : 1);
    };

  // Land no site has taken. A parcel belongs to one site: that is the whole point of the
  // change, and it is what lets a hex be named after the thing it is about.
  const vacant = (hex: Hex) => !world.sites[key(hex)];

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
    const home = parseKey(world.homes[t] ?? key(ORIGIN));

    const standing = world.placements[site.anchorId];
    let core: Hex | null = standing ? { q: standing.q, r: standing.r } : null;

    if (!core) {
      const order = nearest(towards, role.get(site.anchorId) ?? "logic", home);
      const mine = (claimedBySite.get(site.id) ?? []).slice().sort(order);
      // Only ever the region's own parcels. A site cannot take ground outside the bounds
      // its region was given, which is what keeps regions from growing into each other.
      const mineFirst = (held.get(t) ?? []).slice();
      core =
        mine[0] ??
        mineFirst.filter(vacant).sort(order)[0] ??
        mineFirst.sort(order)[0] ??
        parseKey(world.homes[t] ?? key(ORIGIN));
      if (!world.owners[key(core)]) claim(core, t);
      world.placements[site.anchorId] = { q: core.q, r: core.r, slot: CENTRE };
      unitsOf(key(core))[CENTRE] = true;
    }

    world.sites[key(core)] = site.id;
    // Core first: an expansion is measured from the parcel the anchor stands on, so a
    // site stays one small settlement rather than a scatter with the same name.
    const parcels = [core, ...(claimedBySite.get(site.id) ?? []).filter((hex) => key(hex) !== key(core))];
    claimedBySite.set(site.id, parcels);

    // One node, one parcel. A name is written on the ground its own object stands on, so
    // a reader never has to work out which of seven things crowded onto a parcel a label
    // belongs to. It costs room, which is what the whitespace between regions is for.
    const freeFor = (hex: Hex) => {
      const k = key(hex);
      const held = world.sites[k];
      return !unitsOf(k)[CENTRE] && (!held || held === site.id);
    };

    for (const id of site.satellites) {
      if (world.placements[id]) continue;
      // Beside the anchor first, then anywhere else in the region: a site stays one
      // settlement, and never takes ground its region was not given.
      const spot =
        (held.get(t) ?? [])
          .filter((hex) => freeFor(hex) && parcels.some((p) => distance(p, hex) === 1))
          .sort(nearest(core, role.get(id) ?? "logic", home))[0] ??
        (held.get(t) ?? []).filter(freeFor).sort(nearest(core))[0];
      if (!spot) continue;
      world.sites[key(spot)] = site.id;
      parcels.push(spot);
      world.placements[id] = { q: spot.q, r: spot.r, slot: CENTRE };
      unitsOf(key(spot))[CENTRE] = true;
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
