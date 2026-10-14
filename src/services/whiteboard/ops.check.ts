// npx esbuild src/services/whiteboard/ops.check.ts --bundle --platform=node --format=esm --outfile=/tmp/wbops.mjs && node /tmp/wbops.mjs
import assert from "node:assert/strict";
import {
  OpError,
  buildProposal,
  checkAgainstScene,
  isAdditive,
  isInside,
  parseOps,
  splitConflicts,
  summarize,
  type SceneElement,
} from "./ops";

const el = (id: string, extra: Partial<SceneElement> = {}): SceneElement => ({
  id, type: "rectangle", version: 1, x: 0, y: 0, width: 100, height: 50, groupIds: [], ...extra,
});

const throwsOp = (fn: () => unknown, re: RegExp) => assert.throws(fn, (e: unknown) => e instanceof OpError && re.test(e.message));

throwsOp(() => parseOps({}), /No changes/);
throwsOp(() => parseOps({ create: [{ x: "1", y: 0 }] }), /x must be a finite number/);
throwsOp(() => parseOps({ create: [{ x: 0, y: 0, type: "star" }] }), /type must be one of/);
throwsOp(() => parseOps({ create: [{ x: 0, y: 0, kind: "spaceship" }] }), /kind must be one of/);
throwsOp(() => parseOps({ create: [{ x: 0, y: 0, id: "bad id!" }] }), /id must match/);
throwsOp(() => parseOps({ create: [{ x: 1e9, y: 0 }] }), /<= 1000000/);
throwsOp(() => parseOps({ create: [{ x: 0, y: 0, type: "text" }] }), /text is required/);
throwsOp(() => parseOps({ update: [{ id: "a", isDeleted: true }] }), /not an editable field/);
throwsOp(() => parseOps({ update: [{ id: "a" }] }), /changes nothing/);
throwsOp(() => parseOps({ group: [["a"]] }), /at least two/);
throwsOp(() => parseOps({ create: Array.from({ length: 201 }, () => ({ x: 0, y: 0 })) }), /At most 200/);
throwsOp(() => parseOps({ create: "nope" }), /must be an array/);

const ops = parseOps({
  create: [{ id: "svc", x: 0, y: 0, text: "Auth", kind: "service" }],
  connect: [{ id: "e1", from: "user", to: "svc" }],
  update: [{ id: "user", text: "User service" }],
  delete: ["old"],
  group: [["user", "svc"]],
});
assert.equal(ops.length, 5);

const scene = [el("user"), el("old"), el("label", { containerId: "user", type: "text", text: "User" }), el("mine", { customData: { by: "agent" } })];
checkAgainstScene(ops, scene);
throwsOp(() => checkAgainstScene(parseOps({ create: [{ id: "user", x: 0, y: 0 }] }), scene), /already taken/);
throwsOp(() => checkAgainstScene(parseOps({ delete: ["ghost"] }), scene), /No shape with id "ghost"/);
throwsOp(() => checkAgainstScene(parseOps({ delete: ["label"] }), scene), /label of "user"/);
throwsOp(() => checkAgainstScene(parseOps({ create: [{ id: "x", x: 0, y: 0 }, { id: "x", x: 0, y: 0 }] }), scene), /already taken/);

assert.deepEqual(ops.map((o) => isAdditive(o, scene)), [true, true, false, false, false]);
assert.equal(isAdditive(parseOps({ group: [["mine", "svc"]] })[0], scene), true);

const p = buildProposal("Rework auth", ops.filter((o) => !isAdditive(o, scene)), scene);
assert.deepEqual(p.baseVersions, { user: 1, old: 1 });

const untouched = splitConflicts(p, scene);
assert.equal(untouched.apply.length, 3);
assert.equal(untouched.conflicts.length, 0);

const edited = scene.map((e) => (e.id === "user" ? { ...e, version: 2 } : e));
const afterEdit = splitConflicts(p, edited);
assert.deepEqual(afterEdit.apply.map((o) => o.op), ["delete"]);
assert.deepEqual(afterEdit.conflicts.map((c) => c.reason), ['"user" was edited', '"user" was edited']);

const removed = splitConflicts(p, scene.filter((e) => e.id !== "old"));
assert.equal(removed.conflicts[0].reason, '"old" was deleted');

assert.deepEqual(splitConflicts(p, scene, new Set([1])).apply.map((o) => o.op), ["delete"]);

const arrowScene = [
  el("a"),
  el("b", { x: 500 }),
  el("far", { x: 5000 }),
  el("lbl", { containerId: "a", type: "text", text: "Alpha" }),
  el("ab", { type: "arrow", startBinding: { elementId: "a" }, endBinding: { elementId: "b" } }),
  el("ghost", { customData: { preview: "p1" } }),
];
const near = summarize(arrowScene, (e) => e.x < 1000 && e.type !== "arrow");
assert.deepEqual(near.map((s) => s.id), ["a", "b", "ab"]);
assert.equal(near[0].text, "Alpha");
assert.deepEqual([near[2].from, near[2].to], ["a", "b"]);

assert.ok(isInside("/repo", "src/a.ts"));
assert.ok(isInside("/repo", "/repo/src/a.ts"));
assert.ok(!isInside("/repo", "../etc/passwd"));
assert.ok(!isInside("/repo", "/repo-other/x"));
assert.ok(!isInside("/repo", "/repo/../secret"));

console.log("ops.check ok");
