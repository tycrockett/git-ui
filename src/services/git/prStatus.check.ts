// Self-check for the PR status derivations: a rollup mixes CheckRun (status +
// conclusion) with StatusContext (state only), and both must count once.
// No test framework.
//
// Run: npx esbuild src/services/git/prStatus.check.ts --bundle --platform=node --format=cjs --outfile=/tmp/pr-check.cjs && node /tmp/pr-check.cjs

import assert from "node:assert";
import type { PrInfo } from "./gitUtils";
import { canMerge, checkCounts, commentCount, mergeBlockedReason, reviewLabel } from "./prStatus";

const pr = (over: Partial<PrInfo> = {}): PrInfo =>
  ({
    state: "OPEN",
    url: "https://github.com/o/r/pull/1",
    title: "t",
    number: 1,
    isDraft: false,
    reviewDecision: "",
    mergeable: "MERGEABLE",
    mergeStateStatus: "CLEAN",
    statusCheckRollup: [],
    comments: [],
    reviews: [],
    ...over,
  }) as PrInfo;

assert.deepEqual(checkCounts([]), { running: 0, failed: 0, passed: 0 });
assert.deepEqual(checkCounts(null), { running: 0, failed: 0, passed: 0 });
assert.deepEqual(checkCounts(undefined), { running: 0, failed: 0, passed: 0 });

assert.deepEqual(
  checkCounts([
    { name: "build", status: "IN_PROGRESS", conclusion: "" },
    { name: "lint", status: "COMPLETED", conclusion: "SUCCESS" },
    { name: "e2e", status: "COMPLETED", conclusion: "FAILURE" },
    { name: "skip", status: "COMPLETED", conclusion: "SKIPPED" },
    { context: "vercel", state: "PENDING" },
    { context: "netlify", state: "SUCCESS" },
  ]),
  { running: 2, failed: 1, passed: 3 }
);

// A queued CheckRun reports no conclusion at all — it must not read as passed.
assert.deepEqual(checkCounts([{ name: "q", status: "QUEUED" }]), {
  running: 1,
  failed: 0,
  passed: 0,
});

assert.equal(commentCount(pr()), 0);
assert.equal(
  commentCount(pr({ comments: [{ body: "a" }, { body: "b" }], reviews: [{ body: "r" }] })),
  3
);
// An approval with no body is a review, not a comment.
assert.equal(commentCount(pr({ reviews: [{ body: "" }, { body: "  " }] })), 0);

assert.equal(reviewLabel(pr({ reviewDecision: "APPROVED" })), "approved");
assert.equal(reviewLabel(pr({ reviewDecision: "CHANGES_REQUESTED" })), "changes requested");
assert.equal(reviewLabel(pr({ reviewDecision: "REVIEW_REQUIRED" })), "review required");
assert.equal(reviewLabel(pr({ reviewDecision: "" })), "no reviews");

assert.equal(canMerge(pr()), true);
assert.equal(canMerge(pr({ isDraft: true })), false);
assert.equal(canMerge(pr({ mergeable: "CONFLICTING" })), false);
assert.equal(canMerge(pr({ mergeable: "UNKNOWN" })), false);

assert.equal(mergeBlockedReason(pr()), "");
assert.equal(mergeBlockedReason(pr({ isDraft: true })), "Pull request is a draft");
assert.equal(mergeBlockedReason(pr({ mergeable: "CONFLICTING" })), "Branch has conflicts");

console.log("prStatus check passed");
