// Axial hex geometry. Pure maths on {q, r}: no ontology, no React, so the placement
// modules and their checks bundle this on its own.
//
// Pointy-top orientation. q runs east, r runs south-east.

export type Hex = { q: number; r: number };
export type HexKey = string;
export type Point = { x: number; y: number };

export const key = (hex: Hex): HexKey => `${hex.q},${hex.r}`;

export function parseKey(k: HexKey): Hex {
  const [q, r] = k.split(",");
  return { q: Number(q), r: Number(r) };
}

// Clockwise from east. The index into this is also the shared-edge index between two
// neighbours, which is what a border and a route both need.
export const DIRECTIONS: readonly Hex[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export const add = (a: Hex, b: Hex): Hex => ({ q: a.q + b.q, r: a.r + b.r });
export const scale = (h: Hex, k: number): Hex => ({ q: h.q * k, r: h.r * k });
export const equals = (a: Hex, b: Hex): boolean => a.q === b.q && a.r === b.r;

export const neighbors = (hex: Hex): Hex[] => DIRECTIONS.map((d) => add(hex, d));

export function distance(a: Hex, b: Hex): number {
  return (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2;
}

// Which of the six sides of `a` touches `b`, or -1 when they are not neighbours.
export function edgeIndex(a: Hex, b: Hex): number {
  return DIRECTIONS.findIndex((d) => d.q === b.q - a.q && d.r === b.r - a.r);
}

const SQRT3 = Math.sqrt(3);

export function toPixel(hex: Hex, size: number): Point {
  return { x: size * SQRT3 * (hex.q + hex.r / 2), y: size * 1.5 * hex.r };
}

// The six corners of a pointy-top hex, wound so that corner i and corner i+1 bound the
// side facing DIRECTIONS[i]. That correspondence is the whole point of the ordering:
// borders, gates and doors are all addressed by a direction index and drawn from a corner
// pair, so a winding that does not line up with DIRECTIONS puts four of the six sides on
// the wrong edge -- mirrored top for bottom, which reads as a border half missing.
export function corners(hex: Hex, size: number, grow = 1): Point[] {
  // The parcel's own size decides where it sits; grow only decides how far its corners
  // reach from that spot. Scaling `size` to inflate a tile moves its centre too, which is
  // what made a swollen shape drift away from the origin instead of growing in place.
  const c = toPixel(hex, size);
  const reach = size * grow;
  const out: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (30 - 60 * i);
    out.push({ x: c.x + reach * Math.cos(angle), y: c.y + reach * Math.sin(angle) });
  }
  return out;
}

export function ring(center: Hex, radius: number): Hex[] {
  if (radius <= 0) return [center];
  const out: Hex[] = [];
  let hex = add(center, scale(DIRECTIONS[4], radius));
  for (let side = 0; side < 6; side++) {
    for (let step = 0; step < radius; step++) {
      out.push(hex);
      hex = add(hex, DIRECTIONS[side]);
    }
  }
  return out;
}

// Every hex out to `radius`, nearest first. Growth and seeding both walk this, which is
// what makes the world come out the same every time it is built.
export function spiral(center: Hex, radius: number): Hex[] {
  const out = [center];
  for (let r = 1; r <= radius; r++) out.push(...ring(center, r));
  return out;
}

function round(q: number, r: number): Hex {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  // + 0 so a rounded -0 comes back as 0 and two names for the same tile cannot exist.
  return { q: rq + 0, r: rr + 0 };
}

// Which parcel a point on the map falls in. The pointer works in pixels; the world
// works in tiles, and this is the only place the two meet.
export function fromPixel(point: Point, size: number): Hex {
  const r = point.y / (size * 1.5);
  return round(point.x / (size * SQRT3) - r / 2, r);
}

// The hexes a straight run from a to b passes through: the tiles a road is laid on.
export function line(a: Hex, b: Hex): Hex[] {
  const n = distance(a, b);
  if (n === 0) return [a];
  const out: Hex[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // Nudged off the exact centre so a run down a tile boundary picks one side of it
    // rather than alternating.
    out.push(round(a.q + (b.q - a.q) * t + 1e-6, a.r + (b.r - a.r) * t + 2e-6));
  }
  return out;
}
