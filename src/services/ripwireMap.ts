export type MapFile = { path: string; k: number; x: number; y: number; z: number };
export type RipwireMap = { files: MapFile[]; links: [number, number][]; radius: number };

type Item = { tag?: string; p?: string; n?: string; k?: string; items?: Item[] };

export function parseRipwireMap(root: Item): { files: { path: string; k: number }[]; links: [number, number][] } {
  const files: { path: string; k: number }[] = [];
  const fileOf = new Map<string, number>();
  const calls: [number, string][] = [];
  const walk = (x: Item) => {
    if (x.tag === "f" && x.p) {
      const i = files.push({ path: x.p, k: 0 }) - 1;
      for (const s of x.items ?? []) {
        if (s.tag !== "s" || !s.n) continue;
        files[i].k += Number(s.k ?? 0);
        if (!fileOf.has(s.n)) fileOf.set(s.n, i);
        for (const c of s.items ?? []) if (c.tag === "c" && c.n) calls.push([i, c.n]);
      }
      return;
    }
    for (const i of x.items ?? []) walk(i);
  };
  walk(root);
  const seen = new Set<string>();
  const links: [number, number][] = [];
  // ponytail: calls resolve by name only, so same-name symbols can link the wrong file; use --scip if that misleads.
  for (const [from, name] of calls) {
    const to = fileOf.get(name);
    if (to === undefined || to === from) continue;
    const key = from < to ? `${from}:${to}` : `${to}:${from}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push([from, to]);
  }
  return { files, links };
}

// Seeded so the same repo lays out the same way every time the page opens.
function rand(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

// ponytail: O(n²) repulsion, fine at a few hundred files; switch to a grid or Barnes-Hut past ~2k.
export function layout(files: { path: string; k: number }[], links: [number, number][], steps = 300): RipwireMap {
  const r = rand(files.length + links.length);
  const n = files.length;
  const radius = 40 + Math.cbrt(n) * 18;
  const pos = files.map(() => [(r() - 0.5) * radius, (r() - 0.5) * radius, (r() - 0.5) * radius]);
  const vel = files.map(() => [0, 0, 0]);
  for (let step = 0; step < steps; step++) {
    const cool = 1 - step / steps;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const d = [pos[i][0] - pos[j][0], pos[i][1] - pos[j][1], pos[i][2] - pos[j][2]];
        const dist2 = Math.max(1, d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
        const f = 120 / dist2;
        for (let a = 0; a < 3; a++) {
          vel[i][a] += d[a] * f;
          vel[j][a] -= d[a] * f;
        }
      }
    }
    for (const [i, j] of links) {
      for (let a = 0; a < 3; a++) {
        const d = (pos[j][a] - pos[i][a]) * 0.02;
        vel[i][a] += d;
        vel[j][a] -= d;
      }
    }
    for (let i = 0; i < n; i++) {
      for (let a = 0; a < 3; a++) {
        vel[i][a] -= pos[i][a] * 0.004;
        pos[i][a] += vel[i][a] * cool;
        vel[i][a] *= 0.6;
      }
    }
  }
  const far = Math.max(1, ...pos.map((p) => Math.hypot(p[0], p[1], p[2])));
  const scale = radius / far;
  return {
    files: files.map((f, i) => ({ ...f, x: pos[i][0] * scale, y: pos[i][1] * scale, z: pos[i][2] * scale })),
    links,
    radius,
  };
}

const cache = new Map<string, Promise<RipwireMap | null>>();

export function loadRipwireMap(cwd: string): Promise<RipwireMap | null> {
  let hit = cache.get(cwd);
  if (!hit) {
    hit = window.cli
      .run("ripwire-rs", [".", "--top-k=400", "--pack-budget=2000000", "--json"], cwd)
      .then(({ stdout }) => {
        const { files, links } = parseRipwireMap(JSON.parse(stdout));
        return files.length ? layout(files, links) : null;
      })
      .catch(() => {
        cache.delete(cwd);
        return null;
      });
    cache.set(cwd, hit);
  }
  return hit;
}
