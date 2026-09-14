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

export interface PrThread {
  author: string;
  body: string;
  at: string;
  state: string;
}

// gh's `comments` is issue comments only; a review with a body is a comment too.
export const prComments = (pr: PrInfo): PrThread[] =>
  [
    ...(pr.comments || []).map((c) => ({
      author: c.author?.login || "unknown",
      body: c.body,
      at: c.createdAt,
      state: "",
    })),
    ...(pr.reviews || [])
      .filter((r) => r.body?.trim())
      .map((r) => ({
        author: r.author?.login || "unknown",
        body: r.body,
        at: r.submittedAt,
        state: r.state,
      })),
  ].sort((a, b) => a.at.localeCompare(b.at));

export const commentCount = (pr: PrInfo): number => prComments(pr).length;

// Mountain time, matching how every other timestamp in this app reads.
export const commentTime = (iso: string): string => {
  if (!iso) return "";
  const s = new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return s.replace(/\s(AM|PM)/, (_m, p) => p.toLowerCase());
};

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

export type PrBadge = "failed" | "running" | "approved" | "idle";

// A draft reads as idle whatever its checks say — it isn't asking for anything yet.
export const prBadge = (pr: PrInfo): PrBadge => {
  if (pr.isDraft) return "idle";
  const counts = checkCounts(pr.statusCheckRollup);
  if (counts.failed > 0) return "failed";
  if (counts.running > 0) return "running";
  if (pr.reviewDecision === "APPROVED") return "approved";
  return "idle";
};
