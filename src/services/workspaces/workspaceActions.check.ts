import assert from "node:assert/strict";
import {
  activeTab,
  applyGroup,
  applyHide,
  applyMove,
  applyPin,
  bucketByGroup,
  chooseHomeRepo,
  cursor,
  groupBranchFor,
  groupHomeOf,
  withGroupHome,
  isAvailable,
  keepsOverlayOpen,
  neighborPath,
  numberedRows,
  regroup,
  type WorkspaceState,
} from "./workspaceActions.ts";

const state = (
  pinned: string[],
  tabs: string[],
  directory: string,
  hidden: string[] = []
): WorkspaceState => {
  const tab = (path: string) => (hidden.includes(path) ? { path, hidden: true } : { path });
  return { pinned: pinned.map(tab), tabs: tabs.map(tab), directory };
};

const paths = (list: { path: string }[]) => list.map((t) => t.path);

const base = state(["p1", "p2"], ["a", "b", "c"], "b");
assert.deepEqual(cursor(base), { list: "tabs", index: 1, count: 3 });
assert.deepEqual(cursor(state(["p1", "p2"], ["a"], "p2")), {
  list: "pinned",
  index: 1,
  count: 2,
});
assert.equal(cursor(state(["p1"], ["a"], "/somewhere/else")), null, "untabbed directory has no cursor");

assert.equal(activeTab(base)?.path, "b");
assert.equal(activeTab(state(["p1"], ["a"], "/gone")), null);

assert.equal(isAvailable(state(["p1"], ["a", "b"], "a"), "move-up"), false, "first row cannot move up");
assert.equal(isAvailable(state(["p1"], ["a", "b"], "b"), "move-down"), false, "last row cannot move down");
assert.equal(isAvailable(state([], ["a", "b"], "a"), "prev"), false, "top of the strip has no prev");
assert.equal(isAvailable(state(["p1"], ["a", "b"], "a"), "prev"), true, "prev crosses into pinned");
assert.equal(isAvailable(state(["p1"], ["a"], "/gone"), "close"), false, "no cursor, nothing to close");

assert.equal(neighborPath(state(["p1"], ["a", "b"], "a"), -1), "p1", "prev crosses pinned→tabs boundary");
assert.equal(neighborPath(state(["p1"], ["a", "b"], "p1"), 1), "a", "next crosses pinned→tabs boundary");
assert.equal(neighborPath(state(["p1"], ["a", "b"], "b"), 1), null);
assert.equal(neighborPath(state([], ["a", "h", "b"], "a", ["h"]), 1), "b", "hidden rows are skipped");

assert.deepEqual(paths(applyMove(base, -1).tabs), ["b", "a", "c"]);
assert.deepEqual(paths(applyMove(base, 1).tabs), ["a", "c", "b"]);
assert.deepEqual(paths(applyMove(base, 1).pinned), ["p1", "p2"], "moving a tab leaves pinned alone");
assert.deepEqual(
  paths(applyMove(state(["p1", "p2"], ["a"], "p2"), -1).pinned),
  ["p2", "p1"],
  "pinned rows move within their own list"
);

const withHidden = state([], ["a", "h", "b"], "a", ["h"]);
assert.deepEqual(
  paths(applyMove(withHidden, 1).tabs),
  ["b", "h", "a"],
  "hidden row keeps its slot; the two visible rows swap around it"
);

const pinnedOnce = applyPin(state(["p1"], ["a", "b"], "a"));
assert.deepEqual(paths(pinnedOnce.pinned), ["p1", "a"]);
assert.deepEqual(paths(pinnedOnce.tabs), ["b"]);
const roundTrip = applyPin({ ...pinnedOnce, directory: "a" });
assert.deepEqual(paths(roundTrip.pinned), ["p1"]);
assert.deepEqual(paths(roundTrip.tabs), ["b", "a"]);
assert.equal(
  [...roundTrip.pinned, ...roundTrip.tabs].filter((t) => t.path === "a").length,
  1,
  "a path is in tabs xor pinned, never both"
);

const hidden = applyHide(state(["p1"], ["a", "b"], "b"));
assert.deepEqual(hidden.tabs.find((t) => t.path === "b")?.hidden, true);
assert.equal(cursor({ ...hidden, directory: "b" }), null, "hiding the active tab drops the cursor");

assert.equal(keepsOverlayOpen("move-up"), true);
assert.equal(keepsOverlayOpen("move-down"), true);
assert.equal(keepsOverlayOpen("group"), true);
assert.equal(keepsOverlayOpen("next"), false);
assert.equal(keepsOverlayOpen("pin"), false);

// --- groups ---

const grouped = (
  tabs: { path: string; group?: string }[],
  directory: string,
  groups: string[]
): WorkspaceState => ({ pinned: [{ path: "p1" }], tabs, directory, groups });

const buckets = bucketByGroup(
  [{ path: "a", group: "fe" }, { path: "b" }, { path: "c", group: "gone" }, { path: "d", group: "fe" }],
  ["fe", "infra"]
);
assert.deepEqual(paths(buckets.groups[0].rows), ["a", "d"]);
assert.deepEqual(paths(buckets.groups[1].rows), [], "an empty group still has a bucket");
assert.deepEqual(paths(buckets.ungrouped), ["b", "c"], "a dangling group name falls back to ungrouped");

assert.deepEqual(
  paths(regroup([{ path: "b" }, { path: "a", group: "fe" }], ["fe"])),
  ["a", "b"],
  "regroup makes each group contiguous and ahead of the ungrouped rows"
);

assert.equal(isAvailable(grouped([{ path: "a" }], "a", []), "group"), false, "no groups, nothing to join");
assert.equal(isAvailable(grouped([{ path: "a" }], "p1", ["fe"]), "group"), false, "a pinned tab does not group");
assert.equal(isAvailable(grouped([{ path: "a" }], "a", ["fe"]), "group"), true);

const cycle = (tabs: { path: string; group?: string }[]) =>
  applyGroup(grouped(tabs, "a", ["fe", "infra"])).tabs.find((t) => t.path === "a");
assert.equal(cycle([{ path: "a" }])?.group, "fe", "ungrouped joins the first group");
assert.equal(cycle([{ path: "a", group: "fe" }])?.group, "infra");
assert.equal(cycle([{ path: "a", group: "infra" }])?.group, undefined, "past the last group is ungrouped again");
assert.equal(cycle([{ path: "a", group: "gone" }])?.group, "fe", "a dangling name restarts the cycle");
assert.deepEqual(
  paths(applyGroup(grouped([{ path: "b", group: "fe" }, { path: "a" }], "a", ["fe", "infra"])).tabs),
  ["b", "a"],
  "joining a group moves the tab next to its peers"
);

// Moving is scoped to the group, so a row at a boundary can't swap with a
// neighbour that sits in a different bucket — that swap would move nothing.
const boundary = grouped(
  [{ path: "a", group: "fe" }, { path: "b", group: "fe" }, { path: "c" }],
  "b",
  ["fe"]
);
assert.equal(isAvailable(boundary, "move-down"), false, "last row of a group cannot move down");
assert.equal(isAvailable(boundary, "move-up"), true);
assert.deepEqual(paths(applyMove(boundary, -1).tabs), ["b", "a", "c"]);
assert.equal(
  isAvailable(grouped([{ path: "a", group: "gone" }, { path: "b" }], "a", ["fe"]), "move-down"),
  true,
  "a dangling group name moves with the ungrouped rows"
);

// ⌘1-9 numbers only what is on screen, so a collapsed group gives up its slots.
const numbering = bucketByGroup(
  [{ path: "a", group: "fe" }, { path: "b", group: "infra" }, { path: "c" }],
  ["fe", "infra"]
);
assert.deepEqual(paths(numberedRows([], numbering, [])), ["a", "b", "c"]);
assert.deepEqual(paths(numberedRows([], numbering, ["fe"])), ["b", "c"]);
assert.deepEqual(
  paths(numberedRows([], numbering, ["fe", "infra"])),
  ["c"],
  "ungrouped rows are never collapsible, so they always number"
);

// ...unless the card survives the collapse, which keeps its slot with it.
assert.deepEqual(
  paths(numberedRows([], numbering, ["fe"], (t) => t.path === "a")),
  ["a", "b", "c"],
  "a surviving row numbers from inside its collapsed group"
);
assert.deepEqual(
  paths(numberedRows([], numbering, ["fe", "infra"], (t) => t.path === "b")),
  ["b", "c"],
  "only the survivors of each collapsed group number"
);

// Folding the chipped cards away is per-group, so `keep` gets the group name.
assert.deepEqual(
  paths(numberedRows([], numbering, ["fe", "infra"], (_t, g) => g === "infra")),
  ["b", "c"],
  "fe folded its cards away, infra still draws them"
);

// Pinned rows number ahead of everything, because the panel paints them first.
assert.deepEqual(
  paths(numberedRows([{ path: "p" }], numbering, [])),
  ["p", "a", "b", "c"],
  "⌘1 is the first pinned row"
);
assert.deepEqual(
  paths(numberedRows([], numbering, [])),
  ["a", "b", "c"],
  "a collapsed pinned section gives up its slots, so ⌘1 walks to the first group row"
);
assert.deepEqual(
  paths(numberedRows([{ path: "p" }], numbering, ["fe", "infra"], (t) => t.path === "b")),
  ["p", "b", "c"],
  "pinned and the group survivors number off the same list"
);

// The group branch: a <project>--<slice> cut shares its root, the root itself included.
assert.equal(groupBranchFor("MEM-1389", ["mem-1389--01-a", "mem-1389--02-b", "mem-1389"]), "mem-1389");
assert.equal(groupBranchFor("Launch Day!", ["feature-x"]), "launch-day", "a lone tab is not taken for the root");
assert.equal(groupBranchFor("MEM-1423 split", ["p--a", "q--b"]), "mem-1423-split", "two roots fall back to the name");

// A group spanning repos homes in the repo most members are in, a tie to strip order.
assert.equal(chooseHomeRepo(["/fe", "/be", "/be"]), "/be", "the majority repo wins");
assert.equal(chooseHomeRepo(["/fe", "/be", "/be", "/fe"]), "/fe", "a tie goes to the first member's repo");
assert.equal(chooseHomeRepo(["/be", "/be"]), "/be", "one repo is unchanged");

// A member adopted as the home keeps its name, and the stored order stays bucketed.
const adopted = withGroupHome(
  [{ path: "x", group: "g" }, { path: "r", group: "g", name: "root" }, { path: "u" }],
  ["g"],
  "g",
  { path: "r" }
);
assert.deepEqual(adopted.map((t) => t.path), ["x", "r", "u"]);
assert.equal(groupHomeOf(adopted, "g", ["g"])?.name, "root");
assert.equal(groupHomeOf(adopted, "g", []), undefined, "a home whose group is gone is just a hidden tab");

assert.deepEqual(base.tabs.map((t) => t.path), ["a", "b", "c"], "inputs are never mutated");

console.log("ok — workspace actions: cursor, edges, hidden rows, pin xor, group cycle");
