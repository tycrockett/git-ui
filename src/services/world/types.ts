// Where a thing stands, and who owns the ground it stands on. This is renderer state,
// not ontology truth -- it is persisted beside the record so the world a user learned
// is the world they come back to.

export type Placement = { q: number; r: number; slot: number };

// What the geography was laid out to mean. When this changes the world is founded
// again -- once -- because the arrangement itself now says something different. Five is
// where a parcel stopped being a bucket of slots and became a site: one anchor in the
// middle, satellites on the rim, so an old slot number no longer means what it said.
// Six is where position started saying which layer a thing belongs to, and outside
// systems left our borders: an old parcel is in the wrong band and on the wrong side.
// Seven gave every region the same compass, so an old parcel is on the wrong bearing.
// Eight narrowed which things face out to the ones that are really doors, and nine gave
// every architectural role its own bearing and its own distance from the middle.
export const WORLD_VERSION = 9;

export type World = {
  version: number;
  // Component id -> its permanent parcel and the unit it starts on inside that parcel.
  placements: Record<string, Placement>;
  // Hex key -> the territory holding it. A territory's shape is just the hexes it owns.
  owners: Record<string, string>;
  // Territory id -> the hex it was founded on, so it keeps its ground across rebuilds.
  homes: Record<string, string>;
  // Placements the user made by hand. Never overridden by the allocator.
  pinned: string[];
  // Hex key -> the site standing on it. A site is one hex plus any it grew into, so this
  // is what tells a core parcel from its expansion and keeps them lit together.
  sites: Record<string, string>;
};

export const emptyWorld = (): World => ({
  version: WORLD_VERSION,
  placements: {},
  owners: {},
  homes: {},
  pinned: [],
  sites: {},
});

// Where anything with no container of its own lives: outside the application's border.
export const EXTERNAL_TERRITORY = "~external";

export type Territory = {
  id: string;
  name: string;
  // The territory this one sits inside, drawn as the fainter outer border.
  parentId: string | null;
  kind: "container" | "component" | "external";
};
