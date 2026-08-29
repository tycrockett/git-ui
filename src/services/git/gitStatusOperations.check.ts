// npx esbuild src/services/git/gitStatusOperations.check.ts --bundle --platform=node --outfile=/tmp/g.cjs && node /tmp/g.cjs
import assert from "node:assert/strict";

const responses: Record<string, string> = {
  "branch --list main": "* main\n",
  "merge-base main HEAD": "abc123\n",
  "diff --name-status -M abc123 --":
    "M\tsrc/old.ts\nA\tsrc/new.ts\nD\tsrc/gone.ts\nR094\tsrc/was.ts\tsrc/now.ts\n",
  "status --porcelain": " M src/old.ts\n?? src/loose.ts\n",
};

(globalThis as any).window = {
  cli: {
    git: async (args: string[]) => ({ stdout: responses[args.join(" ")] ?? "" }),
  },
};

const { getChangedFiles } = await import("./gitStatusOperations");

assert.deepEqual(await getChangedFiles("/repo"), {
  "src/old.ts": "changed",
  "src/new.ts": "new",
  // A rename is a change to the file it became, never to the path it left.
  "src/now.ts": "changed",
  // Deleted files have nothing left for a node to point at.
  "src/loose.ts": "new",
});

// No directory means no marks, and no git calls.
assert.deepEqual(await getChangedFiles(""), {});

console.log("gitStatusOperations checks passed");
