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

export type CheckState = "running" | "failed" | "passed";

// A rollup entry is either a CheckRun (status + conclusion) or a StatusContext
// (state only), so both spellings have to be read off the same object.
export const checkState = (c: PrCheck): CheckState => {
  const verdict = (c.conclusion || c.state || "").toUpperCase();
  const status = (c.status || "").toUpperCase();
  if (RUNNING.includes(status) || RUNNING.includes(verdict)) return "running";
  if (FAILED.includes(verdict)) return "failed";
  return "passed";
};

export const checkName = (c: PrCheck): string => c.name || c.context || "check";

export const checkUrl = (c: PrCheck): string => c.detailsUrl || c.targetUrl || "";

// Checks finish on GitHub's clock, which nothing local observes — every caller
// that polls a running PR uses this one interval.
export const CHECK_POLL_MS = 15000;

export const checkCounts = (rollup?: PrCheck[] | null): CheckCounts => {
  const counts = { running: 0, failed: 0, passed: 0 };
  for (const c of rollup || []) counts[checkState(c)]++;
  return counts;
};

export interface PrThread {
  author: string;
  body: string;
  at: string;
  state: string;
  // Only review threads can be resolved; an issue comment or a review body
  // leaves this undefined, which is how the card knows to show no pill.
  resolved?: boolean;
  path?: string;
  line?: number | null;
}

// gh's `comments` is issue comments only; a review with a body is a comment too,
// and a review thread is the only kind that carries a resolved state.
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
    ...(pr.threads || []).map((t) => ({
      author: t.author,
      body: t.body,
      at: t.at,
      state: "",
      resolved: t.resolved,
      path: t.path,
      line: t.line,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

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

const DECIDING = ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"];

// A later COMMENTED review doesn't undo an approval — only changes requested or a dismissal does.
export const reviewers = (pr: PrInfo): { login: string; state: string }[] => {
  const latest = new Map<string, string>();
  for (const r of [...(pr.reviews || [])].sort((a, b) =>
    a.submittedAt.localeCompare(b.submittedAt)
  ))
    if (DECIDING.includes(r.state)) latest.set(r.author?.login || "unknown", r.state);
  return [...latest].map(([login, state]) => ({ login, state }));
};

export const canMerge = (pr: PrInfo): boolean =>
  !pr.isDraft && pr.mergeable === "MERGEABLE";

export const mergeBlockedReason = (pr: PrInfo): string => {
  if (pr.isDraft) return "Pull request is a draft";
  if (pr.mergeable === "CONFLICTING") return "Branch has conflicts";
  if (pr.mergeable !== "MERGEABLE") return "GitHub hasn't reported mergeability yet";
  return "";
};

// mergeable stays MERGEABLE when branch protection blocks the merge — only
// mergeStateStatus says so, and gh then refuses without --admin.
export const needsAdmin = (pr: PrInfo): boolean => pr.mergeStateStatus === "BLOCKED";

export const mergeError = (stderr: string): { adminRequired: boolean; message: string } => {
  const lines = stderr.split("\n").map((l) => l.trim()).filter(Boolean);
  const adminRequired = lines.some((l) => l.includes("--admin"));
  return {
    adminRequired,
    // The hint line is dropped: the button carries it, so the card shows the reason instead.
    message: lines.filter((l) => !l.includes("--admin")).pop() || "",
  };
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

const PR_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/;

export const prUrlIn = (data: string): string => data.match(PR_URL)?.[0] || "";
