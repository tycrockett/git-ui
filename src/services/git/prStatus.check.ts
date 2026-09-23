// Self-check for the PR status derivations: a rollup mixes CheckRun (status +
// conclusion) with StatusContext (state only), and both must count once.
// No test framework.
//
// Run: npx esbuild src/services/git/prStatus.check.ts --bundle --platform=node --format=cjs --outfile=/tmp/pr-check.cjs && node /tmp/pr-check.cjs

import assert from "node:assert";
import type { PrInfo } from "./gitUtils";
import {
  canMerge,
  checkCounts,
  checkName,
  checkState,
  checkUrl,
  commentCount,
  commentTime,
  mergeBlockedReason,
  mergeError,
  needsAdmin,
  prBadge,
  prComments,
  prUrlIn,
  reviewLabel,
  reviewers,
} from "./prStatus";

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

const threaded = pr({
  comments: [
    { author: { login: "ty" }, body: "second", createdAt: "2026-09-14T15:10:00Z" },
    { author: { login: "ty" }, body: "third", createdAt: "2026-09-14T16:00:00Z" },
  ],
  reviews: [
    { author: { login: "bot" }, body: "first", state: "COMMENTED", submittedAt: "2026-09-14T09:00:00Z" },
    { author: { login: "bot" }, body: "", state: "APPROVED", submittedAt: "2026-09-14T17:00:00Z" },
  ],
});

const withThreads = pr({
  comments: [{ author: { login: "ty" }, body: "issue", createdAt: "2026-09-14T12:00:00Z" }],
  threads: [
    { resolved: true, path: "src/a.ts", line: 4, author: "bot", body: "done", at: "2026-09-14T13:00:00Z" },
    { resolved: false, path: "src/b.ts", line: null, author: "bot", body: "open", at: "2026-09-14T14:00:00Z" },
  ],
});

assert.equal(commentCount(pr()), 0);
assert.equal(commentCount(threaded), 3);
// An approval with no body is a review, not a comment.
assert.equal(commentCount(pr({ reviews: [{ body: "", state: "APPROVED", submittedAt: "" }] })), 0);

// Reviews and issue comments interleave by time, newest first — not by which array they came from.
assert.deepEqual(
  prComments(threaded).map((c) => c.body),
  ["third", "second", "first"]
);
assert.equal(prComments(threaded)[2].author, "bot");
assert.equal(prComments(threaded)[2].state, "COMMENTED");
assert.equal(prComments(pr({ comments: [{ body: "x", createdAt: "" }] }))[0].author, "unknown");

// Review threads join the same time-sorted list and are the only rows with a resolved state.
assert.deepEqual(
  prComments(withThreads).map((c) => c.body),
  ["open", "done", "issue"]
);
assert.equal(prComments(withThreads)[0].resolved, false);
assert.equal(prComments(withThreads)[0].path, "src/b.ts");
assert.equal(prComments(withThreads)[1].resolved, true);
// An issue comment has no resolved state at all, so the card shows no pill.
assert.equal(prComments(withThreads)[2].resolved, undefined);
assert.equal(commentCount(withThreads), 3);

// 15:10 UTC is 9:10am in Denver (MDT) — never shown as a raw ISO string.
assert.equal(commentTime("2026-09-14T15:10:29Z"), "Sep 14, 9:10am");
assert.equal(commentTime("2026-01-14T19:05:00Z"), "Jan 14, 12:05pm");
assert.equal(commentTime(""), "");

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

assert.equal(needsAdmin(pr({ mergeStateStatus: "BLOCKED" })), true);
assert.equal(needsAdmin(pr()), false);

const GH_ADMIN_STDERR = `X Pull request #1 is not mergeable: the base branch policy prohibits the merge.
To use administrator privileges to immediately merge the pull request, add the \`--admin\` flag.
`;
assert.deepEqual(mergeError(GH_ADMIN_STDERR), {
  adminRequired: true,
  message: "X Pull request #1 is not mergeable: the base branch policy prohibits the merge.",
});
assert.deepEqual(mergeError(""), { adminRequired: false, message: "" });

assert.equal(prBadge(pr()), "idle");
assert.equal(prBadge(pr({ reviewDecision: "APPROVED" })), "approved");
// A draft outranks everything, including a red build.
assert.equal(
  prBadge(pr({ isDraft: true, statusCheckRollup: [{ name: "e2e", status: "COMPLETED", conclusion: "FAILURE" }] })),
  "idle"
);
// Failed outranks running, and both outrank an approval.
assert.equal(
  prBadge(
    pr({
      reviewDecision: "APPROVED",
      statusCheckRollup: [
        { name: "build", status: "IN_PROGRESS" },
        { name: "e2e", status: "COMPLETED", conclusion: "FAILURE" },
      ],
    })
  ),
  "failed"
);
assert.equal(
  prBadge(pr({ reviewDecision: "APPROVED", statusCheckRollup: [{ name: "build", status: "QUEUED" }] })),
  "running"
);
assert.equal(
  prBadge(pr({ statusCheckRollup: [{ name: "lint", status: "COMPLETED", conclusion: "SUCCESS" }] })),
  "idle"
);

assert.equal(checkState({ name: "build", status: "QUEUED" }), "running");
assert.equal(checkState({ context: "ci", state: "PENDING" }), "running");
assert.equal(checkState({ name: "e2e", status: "COMPLETED", conclusion: "FAILURE" }), "failed");
assert.equal(checkState({ name: "lint", status: "COMPLETED", conclusion: "SUCCESS" }), "passed");
assert.equal(checkState({ name: "skip", status: "COMPLETED", conclusion: "SKIPPED" }), "passed");

assert.equal(checkName({ name: "build" }), "build");
assert.equal(checkName({ context: "ci/circleci" }), "ci/circleci");
assert.equal(checkName({}), "check");
assert.equal(checkUrl({ detailsUrl: "https://a" }), "https://a");
assert.equal(checkUrl({ targetUrl: "https://b" }), "https://b");
assert.equal(checkUrl({}), "");

const review = (login: string, state: string, submittedAt: string) => ({
  author: { login },
  body: "",
  state,
  submittedAt,
});

assert.deepEqual(reviewers(pr()), []);
assert.deepEqual(reviewers(pr({ reviews: [review("4dex", "APPROVED", "1")] })), [
  { login: "4dex", state: "APPROVED" },
]);
assert.deepEqual(
  reviewers(pr({ reviews: [review("4dex", "APPROVED", "1"), review("ty", "APPROVED", "2")] })),
  [
    { login: "4dex", state: "APPROVED" },
    { login: "ty", state: "APPROVED" },
  ]
);
// A later COMMENTED review leaves the approval standing; CHANGES_REQUESTED takes it away.
assert.deepEqual(
  reviewers(pr({ reviews: [review("4dex", "APPROVED", "1"), review("4dex", "COMMENTED", "2")] })),
  [{ login: "4dex", state: "APPROVED" }]
);
assert.deepEqual(
  reviewers(
    pr({ reviews: [review("4dex", "APPROVED", "1"), review("4dex", "CHANGES_REQUESTED", "2")] })
  ),
  [{ login: "4dex", state: "CHANGES_REQUESTED" }]
);

assert.equal(prUrlIn("https://github.com/o/r/pull/12"), "https://github.com/o/r/pull/12");
assert.equal(prUrlIn("Created https://github.com/my-org/git.ui/pull/7 done"), "https://github.com/my-org/git.ui/pull/7");
assert.equal(prUrlIn("https://github.com/o/r/issues/1"), "");

console.log("prStatus check passed");
