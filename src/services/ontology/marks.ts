import type { OntologyType, RelationshipType } from "./types";

// How a type is drawn and when it earns its place on screen. Colour is not here:
// that follows the role (see role.ts), which the relationships can move. Shape and
// zoom tier follow the type alone, which is why they live apart from it.

export type Shape =
  | "compute"
  | "store"
  | "grid"
  | "external"
  | "gateway"
  | "queue"
  | "policy"
  | "automation"
  | "avatar"
  | "token"
  | "region";

// 1 world, 2 region, 3 detail, 4 deep. What a reader wants at arm's length versus
// nose-to-the-glass.
export type Tier = 1 | 2 | 3 | 4;

export const TYPE_MARK: Record<OntologyType, { shape: Shape; tier: Tier }> = {
  domain: { shape: "region", tier: 1 },
  capability: { shape: "region", tier: 1 },

  service: { shape: "compute", tier: 2 },
  worker: { shape: "compute", tier: 2 },
  workflow: { shape: "compute", tier: 2 },
  ui_surface: { shape: "compute", tier: 2 },
  database: { shape: "store", tier: 2 },
  external_vendor: { shape: "external", tier: 2 },
  external_api: { shape: "external", tier: 2 },
  queue: { shape: "queue", tier: 2 },
  infrastructure: { shape: "automation", tier: 2 },
  human_role: { shape: "avatar", tier: 2 },

  api_endpoint: { shape: "gateway", tier: 3 },
  event: { shape: "gateway", tier: 3 },
  trigger: { shape: "gateway", tier: 3 },
  scheduled_job: { shape: "automation", tier: 3 },
  db_table: { shape: "grid", tier: 3 },
  business_rule: { shape: "policy", tier: 3 },
  function: { shape: "compute", tier: 3 },
  business_entity: { shape: "store", tier: 3 },
  model: { shape: "store", tier: 3 },
  cache: { shape: "store", tier: 3 },
  file: { shape: "store", tier: 3 },

  db_column: { shape: "token", tier: 4 },
  variable: { shape: "token", tier: 4 },
  config: { shape: "token", tier: 4 },
};

// A component nested under another is implementation detail whatever it is typed
// as: a top-level function is one the model judged worth naming, a nested one is
// how the named thing works.
export const tierOfType = (type: OntologyType, nested: boolean): Tier =>
  nested ? 4 : TYPE_MARK[type].tier;

const BOUNDS = [0.35, 0.75, 1.4];
// A trackpad resting on a boundary would otherwise flap the tier 30 times a second.
const HYSTERESIS = 0.03;

export function tierOf(zoom: number, current: Tier): Tier {
  let tier: Tier = 1;
  for (let i = 0; i < BOUNDS.length; i++) {
    // The bar to leave the tier you are in is lower than the bar to enter it.
    const bar = current > i + 1 ? BOUNDS[i] - HYSTERESIS : BOUNDS[i] + HYSTERESIS;
    if (zoom >= bar) tier = (i + 2) as Tier;
  }
  return tier;
}

export type EdgeWeight = "structural" | "detail" | "none";

// How responsibilities interact, drawn from the region tier down.
const STRUCTURAL = new Set<RelationshipType>([
  "integrates_with",
  "routes_to",
  "depends_on",
  "triggers",
  "schedules",
  "produces",
  "consumes",
  "sends",
  "receives",
]);

// How the code interacts, drawn once you are close enough to care.
const DETAIL = new Set<RelationshipType>([
  "calls",
  "reads",
  "writes",
  "stores",
  "validates",
  "transforms",
]);

// contains is the hierarchy and is drawn as nesting; implements and represents are
// identity, not interaction. None of the three is ever an arrow.
export function edgeWeight(types: RelationshipType[]): EdgeWeight {
  if (types.some((t) => STRUCTURAL.has(t))) return "structural";
  if (types.some((t) => DETAIL.has(t))) return "detail";
  return "none";
}

export const CARD_WIDTH = 220;
export const CARD_HEIGHT = 120;
export const TOKEN_WIDTH = 132;
export const TOKEN_HEIGHT = 34;

// One footprint for everything that is not a pill, so the layout's estimate equals
// what the card actually measures and the measure pass settles in one round.
export function footprint(type: OntologyType): { w: number; h: number } {
  return TYPE_MARK[type].shape === "token"
    ? { w: TOKEN_WIDTH, h: TOKEN_HEIGHT }
    : { w: CARD_WIDTH, h: CARD_HEIGHT };
}
