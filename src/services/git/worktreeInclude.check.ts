// Self-check for worktree linking: linkTargets() must turn `git ls-files --others
// --ignored --directory` output into exactly the paths to symlink. No test framework.
//
// Run: npx esbuild src/services/git/worktreeInclude.check.ts --bundle --platform=node --format=cjs --outfile=/tmp/wt-check.cjs && node /tmp/wt-check.cjs

import assert from "node:assert";
import { includePatterns, linkTargets } from "./gitWorktreeOperations";

const ls = [
  ".claude/",
  ".env",
  "apps/",
  "apps/web/",
  "apps/web/.env",
  "node_modules/",
  "node_modules/x/",
  "node_modules/x/.env",
].join("\n");

assert.deepEqual(linkTargets(ls), [".claude", ".env", "apps/web/.env"]);
assert.deepEqual(linkTargets(""), []);
assert.deepEqual(includePatterns("# secrets\n.env*\n\n  .claude/  \n"), [".env*", ".claude/"]);

console.log("worktreeInclude checks passed");
