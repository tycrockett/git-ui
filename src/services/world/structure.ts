import type { Shape } from "../ontology/visuals";

// A structure's outline, in world units around its own centre. Silhouette is what says
// what a thing is before any label does, so every shape has to be recognisable at the
// size a full tile draws it -- roughly 12 to 40 units across.

export type Outline = { body: string; detail?: string };

const poly = (points: Array<[number, number]>, r: number): string =>
  `M${points.map(([x, y]) => `${(x * r).toFixed(2)} ${(y * r).toFixed(2)}`).join("L")}Z`;

const HEXAGON: Array<[number, number]> = [
  [0, -1], [0.87, -0.5], [0.87, 0.5], [0, 1], [-0.87, 0.5], [-0.87, -0.5],
];

const SLAB: Array<[number, number]> = [
  [-1, -0.15], [-0.5, -0.15], [-0.5, -0.62], [0.05, -0.62], [0.05, -1], [1, -1], [1, 1], [-1, 1],
];

const SHIELD: Array<[number, number]> = [
  [0, -1], [1, -0.55], [1, 0.3], [0, 1], [-1, 0.3], [-1, -0.55],
];

const DIAMOND: Array<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];

const CHUTE: Array<[number, number]> = [[-0.6, -1], [1, -1], [0.6, 1], [-1, 1]];

const COG: Array<[number, number]> = [
  [-0.6, -1], [0.6, -1], [0.6, -0.75], [1, -0.6], [1, 0.6], [0.6, 0.75],
  [0.6, 1], [-0.6, 1], [-0.6, 0.75], [-1, 0.6], [-1, -0.6], [-0.6, -0.75],
];

const box = (halfW: number, halfH: number): string =>
  `M${(-halfW).toFixed(2)} ${(-halfH).toFixed(2)}h${(2 * halfW).toFixed(2)}v${(2 * halfH).toFixed(2)}h-${(2 * halfW).toFixed(2)}Z`;

export function structureShape(shape: Shape, r: number): Outline {
  switch (shape) {
    case "hexagon":
      return { body: poly(HEXAGON, r) };
    case "slab":
      return { body: poly(SLAB, r) };
    case "shield":
      return { body: poly(SHIELD, r) };
    case "diamond":
      return { body: poly(DIAMOND, r) };
    case "chute":
      return { body: poly(CHUTE, r) };
    case "cog":
      return { body: poly(COG, r) };
    case "dial":
      // A clock face: ring plus a hand, so it never reads as a plain marker.
      return {
        body: `M0 ${-r}A${r} ${r} 0 1 0 0 ${r}A${r} ${r} 0 1 0 0 ${-r}Z`,
        detail: `M0 ${-r * 0.62}A${r * 0.62} ${r * 0.62} 0 1 0 0 ${r * 0.62}A${r * 0.62} ${r * 0.62} 0 1 0 0 ${-r * 0.62}ZM0 0V${-r * 0.5}M0 0H${r * 0.38}`,
      };
    case "dot":
      return { body: `M0 ${-r}A${r} ${r} 0 1 0 0 ${r}A${r} ${r} 0 1 0 0 ${-r}Z` };
    case "cylinder": {
      const ry = r * 0.34;
      return {
        // Silo: an ellipse lid on straight walls, read as storage from any distance.
        body: `M${-r} ${-r + ry}A${r} ${ry} 0 0 1 ${r} ${-r + ry}V${r - ry}A${r} ${ry} 0 0 1 ${-r} ${r - ry}Z`,
        detail: `M${-r} ${-r + ry}A${r} ${ry} 0 0 0 ${r} ${-r + ry}`,
      };
    }
    case "arch":
      return {
        // Gateway: round over, flat on the ground.
        body: `M${-r} ${r}V${-r * 0.1}A${r} ${r * 0.9} 0 0 1 ${r} ${-r * 0.1}V${r}Z`,
      };
    case "window": {
      // A screen: taller than it is wide, with a title band across the top.
      const w = r * 0.82;
      return { body: box(w, r), detail: `M${-w} ${-r * 0.58}H${w}` };
    }
    case "stacked": {
      // A data block: wide, low and banded.
      const h = r * 0.68;
      return { body: box(r, h), detail: `M${-r} ${-h * 0.33}H${r}M${-r} ${h * 0.33}H${r}` };
    }
    case "pill":
    default: {
      const rx = r * 0.55;
      return {
        body: `M${-r + rx} ${-rx}H${r - rx}A${rx} ${rx} 0 0 1 ${r - rx} ${rx}H${-r + rx}A${rx} ${rx} 0 0 1 ${-r + rx} ${-rx}Z`,
      };
    }
  }
}
