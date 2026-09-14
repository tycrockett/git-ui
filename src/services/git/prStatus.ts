import type { PrCheck, PrInfo } from "./gitUtils";

const RUNNING = ["QUEUED", "IN_PROGRESS", "PENDING", "WAITING", "REQUESTED"];
const FAILED = [
  "FAILURE",
  "TIMED_OUT",
  "CANCELLED",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
  "ERROR",
];

export interface CheckCounts {
  running: number;
  failed: number;
  passed: number;
}

// A rollup entry is either a CheckRun (status + conclusion) or a StatusContext
// (state only), so both spellings have to be read off the same object.
export const checkCounts = (rollup?: PrCheck[] | null): CheckCounts => {
  const counts = { running: 0, failed: 0, passed: 0 };
  for (const c of rollup || []) {
    const verdict = (c.conclusion || c.state || "").toUpperCase();
    const status = (c.status || "").toUpperCase();
    if (RUNNING.includes(status) || RUNNING.includes(verdict)) counts.running++;
    else if (FAILED.includes(verdict)) counts.failed++;
    else counts.passed++;
  }
  return counts;
};

// gh's `comments` is issue comments only; a review with a body is a comment too.
export const commentCount = (pr: PrInfo): number =>
  (pr.comments?.length || 0) +
  (pr.reviews || []).filter((r) => r.body?.trim()).length;

export const reviewLabel = (pr: PrInfo): string => {
  switch (pr.reviewDecision) {
    case "APPROVED":
      return "approved";
    case "CHANGES_REQUESTED":
      return "changes requested";
    case "REVIEW_REQUIRED":
      return "review required";
    default:
      return "no reviews";
  }
};

export const canMerge = (pr: PrInfo): boolean =>
  !pr.isDraft && pr.mergeable === "MERGEABLE";

export const mergeBlockedReason = (pr: PrInfo): string => {
  if (pr.isDraft) return "Pull request is a draft";
  if (pr.mergeable === "CONFLICTING") return "Branch has conflicts";
  if (pr.mergeable !== "MERGEABLE") return "GitHub hasn't reported mergeability yet";
  return "";
};
