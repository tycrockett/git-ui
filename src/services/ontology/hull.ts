// The outline of a territory. A region is a place on the map, not a box drawn round
// some cards, so its boundary is traced from where its members actually ended up.

export type Rect = { x: number; y: number; w: number; h: number };
export type Point = { x: number; y: number };

// Convex, deliberately. A concave trace round the same cards reads as noise; a
// district should read as solid ground. The organic part comes from resampling the
// long edges and running a spline through them, not from following every notch.
export function inflatedHull(rects: Rect[], inflate: number): Point[] {
  const points: Point[] = [];
  for (const r of rects) {
    points.push(
      { x: r.x - inflate, y: r.y - inflate },
      { x: r.x + r.w + inflate, y: r.y - inflate },
      { x: r.x + r.w + inflate, y: r.y + r.h + inflate },
      { x: r.x - inflate, y: r.y + r.h + inflate },
    );
  }
  return convexHull(points);
}

export function hullPath(rects: Rect[], inflate: number): string {
  if (!rects.length) return "";

  const bounds = bbox(rects, inflate);
  // One or two cards have no interesting shape to trace, and three collinear ones
  // have no area at all. A rounded rect is the honest answer for both.
  if (rects.length < 3) return roundedRect(bounds, 28);

  const hull = inflatedHull(rects, inflate);
  if (hull.length < 3) return roundedRect(bounds, 28);

  return spline(resample(hull, inflate * 2));
}

function bbox(rects: Rect[], inflate: number): Rect {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const r of rects) {
    left = Math.min(left, r.x);
    top = Math.min(top, r.y);
    right = Math.max(right, r.x + r.w);
    bottom = Math.max(bottom, r.y + r.h);
  }
  return {
    x: left - inflate,
    y: top - inflate,
    w: right - left + inflate * 2,
    h: bottom - top + inflate * 2,
  };
}

export function roundedRect(r: Rect, radius: number): string {
  const rad = Math.min(radius, r.w / 2, r.h / 2);
  const { x, y, w, h } = r;
  return [
    `M ${round(x + rad)} ${round(y)}`,
    `H ${round(x + w - rad)}`,
    `A ${round(rad)} ${round(rad)} 0 0 1 ${round(x + w)} ${round(y + rad)}`,
    `V ${round(y + h - rad)}`,
    `A ${round(rad)} ${round(rad)} 0 0 1 ${round(x + w - rad)} ${round(y + h)}`,
    `H ${round(x + rad)}`,
    `A ${round(rad)} ${round(rad)} 0 0 1 ${round(x)} ${round(y + h - rad)}`,
    `V ${round(y + rad)}`,
    `A ${round(rad)} ${round(rad)} 0 0 1 ${round(x + rad)} ${round(y)}`,
    "Z",
  ].join(" ");
}

const cross = (o: Point, a: Point, b: Point) =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

// Monotone chain. Sorting first is what makes the output independent of the order
// the rects arrived in, which is what makes the map stable between runs.
function convexHull(input: Point[]): Point[] {
  const points = [...input].sort((a, b) => a.x - b.x || a.y - b.y);
  if (points.length < 3) return points;

  const half = (source: Point[]): Point[] => {
    const out: Point[] = [];
    for (const p of source) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };

  return [...half(points), ...half([...points].reverse())];
}

// A spline through four corners is a blob. Dropping a point into every long edge
// keeps the straight runs straight and confines the curve to the corners.
function resample(hull: Point[], maxEdge: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    out.push(a);
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    const cuts = Math.floor(span / maxEdge);
    for (let k = 1; k <= cuts; k++) {
      const t = k / (cuts + 1);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

const round = (n: number) => Math.round(n * 10) / 10;

// Closed Catmull-Rom, written as cubic Beziers.
function spline(points: Point[], tension = 0.5): string {
  const n = points.length;
  if (n < 3) return "";
  const at = (i: number) => points[((i % n) + n) % n];
  const k = tension / 3;

  let d = `M ${round(points[0].x)} ${round(points[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1 = { x: p1.x + (p2.x - p0.x) * k, y: p1.y + (p2.y - p0.y) * k };
    const c2 = { x: p2.x - (p3.x - p1.x) * k, y: p2.y - (p3.y - p1.y) * k };
    d += ` C ${round(c1.x)} ${round(c1.y)}, ${round(c2.x)} ${round(c2.y)}, ${round(p2.x)} ${round(p2.y)}`;
  }
  return `${d} Z`;
}
