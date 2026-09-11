// Self-check for the mode a refresh lands on. `changes` used to pick working-tree or
// branch-diff once, so committing left the Refresh button re-reading an empty working
// tree; a pinned `--commit` / `--since` view must not move either way.
// No test framework.
//
// The window stub is needed because changesStore pulls in modules that read
// window.env at import time; the document stub because writing settingsAtom toggles
// [data-arcade] on the root element. cli.git is faked per assertion.
//
// Run: npx esbuild src/stores/changesRefresh.check.ts --bundle --platform=node --format=cjs --banner:js='globalThis.window={env:{},store:{write:async()=>{}}};globalThis.document={documentElement:{toggleAttribute(){}}};' --outfile=/tmp/changes-refresh-check.cjs && node /tmp/changes-refresh-check.cjs

import assert from "node:assert";
import { getDefaultStore } from "jotai";
import { settingsAtom } from "./directoryStore";
import {
  changesCommitAtom,
  changesDirAtom,
  changesPinnedAtom,
  resolveChangesModeAtom,
} from "./changesStore";

const MERGE_BASE = "abc1234def5678";

const store = getDefaultStore();

async function resolve(
  porcelain: string,
  pinned: boolean,
  current: string | null,
  resolvedFor = "/repo"
) {
  (window as any).cli = {
    git: async (args: string[]) => {
      if (args[0] === "status") return { stdout: porcelain, code: 0 };
      if (args[0] === "merge-base") return { stdout: `${MERGE_BASE}\n`, code: 0 };
      throw new Error(`unexpected git ${args.join(" ")}`);
    },
  };
  await store.set(settingsAtom, { ...store.get(settingsAtom), directory: "/repo" });
  store.set(changesDirAtom, resolvedFor);
  store.set(changesPinnedAtom, pinned);
  store.set(changesCommitAtom, current);
  await store.set(resolveChangesModeAtom);
  return store.get(changesCommitAtom);
}

async function main() {
  assert.equal(
    await resolve("", false, null),
    `${MERGE_BASE}..HEAD`,
    "clean tree: the branch diff, not an empty working tree"
  );
  assert.equal(
    await resolve(" M a.ts\n", false, `${MERGE_BASE}..HEAD`),
    null,
    "dirty tree: back to the working tree"
  );
  assert.equal(await resolve("", true, "deadbee"), "deadbee", "pinned commit: untouched");
  assert.equal(
    await resolve(" M a.ts\n", true, "deadbee"),
    "deadbee",
    "pinned commit: still untouched by a dirty tree"
  );

  assert.equal(
    await resolve("", true, "deadbee", "/other-repo"),
    `${MERGE_BASE}..HEAD`,
    "cd: the old repo's pinned commit is dropped and the mode re-decided"
  );
  assert.equal(store.get(changesPinnedAtom), false, "cd: the pin is cleared too");
  assert.equal(store.get(changesDirAtom), "/repo", "cd: the mode now belongs to the new directory");

  console.log("changesRefresh: all assertions passed");
}

main();
