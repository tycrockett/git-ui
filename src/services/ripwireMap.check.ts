// npx esbuild src/services/ripwireMap.check.ts --bundle --platform=node --outfile=/tmp/ripwireMap.cjs && node /tmp/ripwireMap.cjs
import assert from "node:assert/strict";
import { layout, parseRipwireMap } from "./ripwireMap";

const sym = (n: string, k: string, calls: string[] = []) => ({ tag: "s", n, k, items: calls.map((c) => ({ tag: "c", n: c })) });
const root = {
  tag: "r",
  items: [
    { tag: "f", p: "a.ts", items: [sym("run", "0.5", ["git", "missing", "exec"]), sym("exec", "0.25", ["run"])] },
    { tag: "ls", p: "src", items: [] },
    { items: [{ tag: "f", p: "b.ts", items: [sym("git", "0.125", ["run"])] }] },
  ],
};
const { files, links } = parseRipwireMap(root);
assert.deepEqual(files, [{ path: "a.ts", k: 0.75 }, { path: "b.ts", k: 0.125 }]);
assert.deepEqual(links, [[0, 1]], "unknown, same-file and repeat calls drop; a→b and b→a are one link");

const map = layout(files, links);
assert.equal(map.files.length, 2);
for (const f of map.files) assert.ok(Math.hypot(f.x, f.y, f.z) <= map.radius + 1e-6 && Number.isFinite(f.x));
assert.deepEqual(layout(files, links), map, "same input lays out the same");
console.log("ok");
