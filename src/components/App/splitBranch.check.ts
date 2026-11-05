// Run: npx esbuild src/components/App/splitBranch.check.ts --bundle --platform=node --format=cjs --outfile=/tmp/sb-check.cjs && node /tmp/sb-check.cjs

import assert from "node:assert";
import { splitBranch } from "./splitBranch";

assert.deepEqual(splitBranch("mem-1389-drop-mobile-columns"), { head: "mem-1389-drop-mobile", tail: "-columns" });
assert.deepEqual(splitBranch("feat/login"), { head: "feat", tail: "/login" });
assert.deepEqual(splitBranch("main"), { head: "main", tail: "" });
assert.deepEqual(splitBranch("fix-a"), { head: "fix-a", tail: "" });
assert.deepEqual(splitBranch("x-averyveryverylongsegment"), { head: "x-averyveryverylongsegment", tail: "" });
console.log("ok");
