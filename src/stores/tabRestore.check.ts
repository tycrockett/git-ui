// Self-check for the optimistic tab close: dropTab removes the card the moment
// the modal is answered, restoreTab puts it back verbatim when the git work
// behind it fails.
// No test framework.
//
// Run: npx esbuild src/stores/tabRestore.check.ts --bundle --platform=node --format=cjs --banner:js='globalThis.window={env:{}};' --outfile=/tmp/tab-check.cjs && node /tmp/tab-check.cjs

import assert from "node:assert";
import { dropTab, restoreTab } from "./directoryStore";
import type { Settings, Tab } from "../types/app";

const tab = (name: string, extra: Partial<Tab> = {}): Tab =>
  ({ name, path: `/w/${name}`, ...extra }) as Tab;

const base: Settings = {
  directory: "/w/b",
  home: "/home",
  tabs: [tab("a"), tab("b", { color: "red" }), tab("c")],
  pinned: [tab("p1"), tab("p2", { hidden: true })],
} as Settings;

const paths = (list?: Tab[]) => (list || []).map((t) => t.path);

// regular tab — round trips to its exact slot
{
  const { settings, removed } = dropTab(base, "/w/b");
  assert.deepEqual(paths(settings.tabs), ["/w/a", "/w/c"], "drop: tab leaves the list");
  assert.equal(removed?.list, "tabs", "drop: remembers which list it came from");
  assert.equal(removed?.index, 1, "drop: remembers the slot");
  const back = restoreTab(settings, removed);
  assert.deepEqual(paths(back.tabs), paths(base.tabs), "restore: order is preserved");
  assert.equal((back.tabs as Tab[])[1].color, "red", "restore: color survives");
}

// pinned tab — goes back into pinned, not tabs
{
  const { settings, removed } = dropTab(base, "/w/p2");
  assert.deepEqual(paths(settings.pinned), ["/w/p1"], "drop: pinned tab leaves pinned");
  assert.deepEqual(paths(settings.tabs), paths(base.tabs), "drop: tabs untouched");
  assert.equal(removed?.list, "pinned", "drop: pinned is remembered as pinned");
  const back = restoreTab(settings, removed);
  assert.deepEqual(paths(back.pinned), paths(base.pinned), "restore: pinned order is preserved");
  assert.equal((back.pinned as Tab[])[1].hidden, true, "restore: hidden survives");
  assert.deepEqual(paths(back.tabs), paths(base.tabs), "restore: nothing lands in tabs");
}

// legacy string tabs normalize on the way out
{
  const legacy = { ...base, tabs: ["/w/a", "/w/b"] } as unknown as Settings;
  const { settings, removed } = dropTab(legacy, "/w/b");
  assert.deepEqual(paths(settings.tabs), ["/w/a"], "drop: legacy strings are normalized");
  assert.equal(removed?.tab.name, "b", "drop: legacy string gets a name");
}

// unknown path is a no-op both ways
{
  const { settings, removed } = dropTab(base, "/w/nope");
  assert.equal(removed, null, "drop: unknown path removes nothing");
  assert.deepEqual(paths(settings.tabs), paths(base.tabs), "drop: list is unchanged");
  assert.equal(restoreTab(settings, null), settings, "restore: null is a no-op");
}

// the clobber case — restore must not revert a directory change made meanwhile
{
  const { settings, removed } = dropTab(base, "/w/b");
  const moved = { ...settings, directory: "/w/main" };
  const back = restoreTab(moved, removed);
  assert.equal(back.directory, "/w/main", "restore: keeps the newer directory");
  assert.deepEqual(paths(back.tabs), paths(base.tabs), "restore: still puts the tab back");
}

// restoring twice can't duplicate the tab
{
  const { settings, removed } = dropTab(base, "/w/b");
  const twice = restoreTab(restoreTab(settings, removed), removed);
  assert.deepEqual(paths(twice.tabs), paths(base.tabs), "restore: is idempotent");
}

console.log("tabRestore: all assertions passed");
