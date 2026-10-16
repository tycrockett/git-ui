import React, { useEffect, useRef, useState } from "react";
import {
  CaretDownIcon,
  CaretRightIcon,
  ChatCircleIcon,
  CheckCircleIcon,
  CheckIcon,
  CopyIcon,
  GithubLogoIcon,
  GitPullRequestIcon,
  SealCheckIcon,
  SealQuestionIcon,
  SealWarningIcon,
  SpinnerIcon,
  TrashIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useAtom, useSetAtom } from "jotai";
import { gitStatusRefreshTriggerAtom } from "../../stores/gitStatusTriggerStore";
import { openWebAtom, prPanelCollapsedAtom } from "../../stores/editorStore";
import { useSplitPane } from "../../hooks/useSplitPane";
import { CommentBody } from "./CommentBody";
import { mergePr, type PrInfo } from "../../services/git/gitUtils";
import {
  canMerge,
  checkCounts,
  checkName,
  checkState,
  checkUrl,
  commentTime,
  mergeBlockedReason,
  mergeError,
  needsAdmin,
  prBadge,
  prComments,
  reviewLabel,
  reviewers,
  type CheckState,
  type PrBadge,
} from "../../services/git/prStatus";

interface PrStatusBoxProps {
  pr: PrInfo | null;
  loading: boolean;
  directory: string;
  onRunCommand: (cmd: string) => void;
}

const ARM_MS = 3000;

type CheckStyle = { Icon: typeof CheckCircleIcon; color: string; spin?: boolean };

const CHECK_ICON: Record<CheckState, CheckStyle> = {
  running: { Icon: SpinnerIcon, color: "var(--theme-warning)", spin: true },
  failed: { Icon: WarningCircleIcon, color: "var(--theme-error)" },
  passed: { Icon: CheckCircleIcon, color: "var(--theme-success)" },
};

<<<<<<< Updated upstream
const BADGE_COLOR: Record<PrBadge, string> = {
  failed: "var(--theme-error)",
  running: "var(--theme-warning)",
  approved: "var(--theme-success)",
  idle: "var(--theme-fg-faint)",
};

const REVIEW_ICON: Record<string, CheckStyle> = {
  approved: { Icon: SealCheckIcon, color: "var(--theme-success)" },
  "changes requested": { Icon: SealWarningIcon, color: "var(--theme-error)" },
  "review required": { Icon: SealQuestionIcon, color: "var(--theme-warning)" },
  "no reviews": { Icon: SealQuestionIcon, color: "var(--theme-fg-faint)" },
};

=======
>>>>>>> Stashed changes
export const PrStatusBox: React.FC<PrStatusBoxProps> = ({
  pr,
  loading,
  directory,
  onRunCommand,
}) => {
  const [armed, setArmed] = useState(false);
  const [merging, setMerging] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [mergedPr, setMergedPr] = useState<PrInfo | null>(null);
  const bumpRefresh = useSetAtom(gitStatusRefreshTriggerAtom);
  const openWeb = useSetAtom(openWebAtom);
  const [collapsed, setCollapsed] = useAtom(prPanelCollapsedAtom);
  const { width, handleDividerMouseDown } = useSplitPane(400, {
    storeKey: "pr-pane-width.json",
    fromRight: true,
  });
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setArmed(false);
    setError("");
  }, [pr?.number]);

  useEffect(
    () => () => {
      if (armTimer.current) clearTimeout(armTimer.current);
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    []
  );

  useEffect(() => setMergedPr(null), [directory]);

<<<<<<< Updated upstream
  // The merged PR is gone from `usePr` the moment the refresh lands, so the card
  // renders off the snapshot until the user dismisses it.
  const card = pr ?? mergedPr;
  if (!card) return null;

  const rollup = card.statusCheckRollup || [];
  const checks = checkCounts(rollup);
  const summary: CheckState | null =
    checks.running > 0
      ? "running"
      : checks.failed > 0
        ? "failed"
        : checks.passed > 0
          ? "passed"
          : null;
  const summaryLabel =
    summary === "running"
      ? `${checks.running} running`
      : summary === "failed"
        ? `${checks.failed} failed`
        : "Jobs complete";
  const SummaryIcon = summary ? CHECK_ICON[summary].Icon : null;
  const comments = prComments(card);
  const review = reviewLabel(card);
  const reviewNames = reviewers(card)
    .filter((r) => r.state === card.reviewDecision)
    .map((r) => r.login)
    .join(", ");
  const reviewText = reviewNames || (review === "approved" ? "" : review);
  const { Icon: ReviewIcon, color: reviewColor } = REVIEW_ICON[review];
  // A switch keeps the old PR on screen while the new one loads, and `directory`
  // has already moved — merging then would land a PR the card isn't showing.
  const mergeable = canMerge(card) && !loading;
  const blocked = loading ? "Loading this directory's pull request" : mergeBlockedReason(card);
  const failure = mergeError(error);
  const admin = !loading && (needsAdmin(card) || failure.adminRequired);
=======
  const checks = checkCounts(pr.statusCheckRollup);
  const comments = prComments(pr);
  const review = reviewLabel(pr);
  const reviewColor = REVIEW_COLOR[review] || "var(--theme-fg-muted)";
  // A switch keeps the old PR on screen while the new one loads, and `directory`
  // has already moved — merging then would land a PR the card isn't showing.
  const mergeable = canMerge(pr) && !loading;
  const blocked = loading ? "Loading this directory's pull request" : mergeBlockedReason(pr);
>>>>>>> Stashed changes

  const handleCopy = async () => {
    await navigator.clipboard.writeText(card.url);
    setCopied(true);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 1500);
  };

  const handleMerge = async () => {
    if (!armed) {
      setArmed(true);
      if (armTimer.current) clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => setArmed(false), ARM_MS);
      return;
    }
    setArmed(false);
    setMerging(true);
    setError("");
    const res = await mergePr(directory, admin);
    setMerging(false);
    if (res.ok) {
      setMergedPr(card);
      bumpRefresh((n) => n + 1);
    }
    else setError(res.error || "merge failed");
  };

  const done = !!mergedPr;

  if (collapsed)
    return (
      <button
        onClick={() => setCollapsed(false)}
        title={`${card.title} #${card.number}`}
        className="w-7 flex flex-col items-center gap-2 pt-3 cursor-pointer"
        style={{
          position: "fixed",
          top: 10,
          right: 0,
          bottom: 10,
          zIndex: 40,
          background: "var(--theme-bg-widget)",
          border: "1px solid var(--theme-border)",
          borderRight: "none",
          borderRadius: "10px 0 0 10px",
          boxShadow: "-8px 0 24px rgba(0,0,0,0.35)",
          color: "var(--theme-fg-muted)",
        }}
      >
        <GithubLogoIcon size={15} weight="bold" />
        <span
          className="w-1.5 h-1.5 rounded-full flex-shrink-0"
          style={{ background: BADGE_COLOR[prBadge(card)] }}
        />
      </button>
    );

  return (
    <div
      className="animate-hint-pop flex flex-col overflow-hidden"
      style={{
        position: "fixed",
        top: 10,
        right: 0,
        bottom: 10,
        width,
        zIndex: 40,
        background: "var(--theme-bg-widget)",
        border: "1px solid var(--theme-border)",
        borderRight: "none",
        borderRadius: "10px 0 0 10px",
        boxShadow: "-12px 0 40px rgba(0,0,0,0.45)",
        padding: "12px 14px",
        fontFamily: "monospace",
        fontSize: 12,
        color: "var(--theme-fg)",
      }}
    >
      <div
        className="absolute left-0 top-0 h-full w-1 -ml-0.5 z-10 cursor-col-resize"
        onMouseDown={handleDividerMouseDown}
      />
      <div className="flex-shrink-0 flex items-start gap-2">
        <button
          onClick={() => onRunCommand("open")}
          className="flex-1 min-w-0 flex items-start gap-2 text-left cursor-pointer"
          title="Open pull request (⌘⇧O)"
          style={{ background: "transparent", color: "inherit" }}
        >
          <GitPullRequestIcon
            size={14}
            weight="bold"
            className="flex-shrink-0 mt-0.5"
            style={{ color: "var(--theme-accent)" }}
          />
          <span className="flex-1 min-w-0 leading-snug">{card.title}</span>
          <span className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
            #{card.number}
          </span>
        </button>
        <button
          onClick={handleCopy}
          className="flex-shrink-0 mt-0.5 cursor-pointer"
          title={copied ? "Copied" : "Copy pull request link"}
          style={{
            background: "transparent",
            color: copied ? "var(--theme-success)" : "var(--theme-fg-faint)",
          }}
        >
          {copied ? <CheckIcon size={13} weight="bold" /> : <CopyIcon size={13} weight="bold" />}
        </button>
        <button
          onClick={() => setCollapsed(true)}
          className="flex-shrink-0 mt-0.5 cursor-pointer"
          title="Collapse pull request panel (⌘⇧P)"
          style={{ background: "transparent", color: "var(--theme-fg-faint)" }}
        >
          <CaretRightIcon size={13} weight="bold" />
        </button>
      </div>

      <div className="flex-shrink-0 flex items-center gap-2 mt-2.5">
        <span
          className="flex items-center gap-1.5 min-w-0"
          title={review}
          style={{ color: "var(--theme-fg-muted)" }}
        >
          <ReviewIcon
            size={13}
            weight="bold"
            className="flex-shrink-0"
            style={{ color: reviewColor }}
          />
          {reviewText && <span className="truncate">{reviewText}</span>}
        </span>

        <button
          onClick={done ? () => setMergedPr(null) : handleMerge}
          disabled={!done && (!mergeable || merging)}
          title={
            done
              ? "Dismiss"
              : blocked ||
                (armed
                  ? "Click again to merge"
                  : admin
                    ? "Squash merge with admin privileges, bypassing branch protection"
                    : "Squash merge and delete the branch")
          }
          className="ml-auto flex-shrink-0 flex items-center gap-1 px-2 py-1 rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed"
          style={{
            color: armed ? "var(--theme-bg)" : "var(--theme-fg-muted)",
            background: armed ? "var(--theme-accent)" : "var(--theme-bg-surface)",
            border: `1px solid ${armed ? "var(--theme-accent)" : "var(--theme-border)"}`,
            opacity: done || mergeable ? 1 : 0.4,
          }}
        >
          {merging ? (
            <SpinnerIcon size={12} weight="bold" className="animate-spin" />
          ) : done ? (
            <CheckIcon size={12} weight="bold" style={{ color: "var(--theme-success)" }} />
          ) : (
            <GithubLogoIcon size={12} weight="bold" />
          )}
          {merging
            ? "merging"
            : done
              ? "close"
              : armed
                ? admin
                  ? "confirm admin"
                  : "confirm"
                : admin
                  ? "admin merge"
                  : "merge"}
        </button>

        {done && (
          <button
            onClick={() => onRunCommand("del")}
            title="Remove the worktree, delete the branch and close its workspace tab"
            className="flex-shrink-0 flex items-center gap-1 px-2 py-1 rounded-md transition-colors cursor-pointer"
            style={{
              color: "var(--theme-fg-muted)",
              background: "var(--theme-bg-surface)",
              border: "1px solid var(--theme-border)",
            }}
          >
            <TrashIcon size={12} weight="bold" />
            clean up
          </button>
        )}
      </div>

      {card.mergeable === "CONFLICTING" && (
        <div
          className="flex-shrink-0 flex items-center gap-2 mt-2.5 px-2.5 py-2 rounded-md"
          style={{
            color: "var(--theme-error)",
            background: "color-mix(in srgb, var(--theme-error) 12%, transparent)",
            border: "1px solid color-mix(in srgb, var(--theme-error) 30%, transparent)",
          }}
        >
          <WarningCircleIcon size={13} weight="bold" className="flex-shrink-0" />
          Fix merge conflicts
        </div>
      )}

      <details
        className="group mt-2 flex-shrink-0 flex flex-col min-h-0 [&::details-content]:min-h-0 [&::details-content]:flex [&::details-content]:flex-col"
        style={{ maxHeight: "33%" }}
      >
        <summary
          className={`list-none flex items-center gap-3 ${rollup.length > 0 ? "cursor-pointer" : "pointer-events-none"}`}
        >
        <span
          className="flex items-center gap-1"
          style={{ color: summary ? CHECK_ICON[summary].color : "var(--theme-fg-faint)" }}
        >
          {SummaryIcon && (
            <SummaryIcon
              size={12}
              weight="bold"
              className={summary === "running" ? "animate-spin" : ""}
            />
          )}
          {summary ? summaryLabel : "no Jobs"}
        </span>

        <span className="flex items-center gap-1" style={{ color: "var(--theme-fg-muted)" }}>
          <ChatCircleIcon size={12} weight="bold" />
          {comments.length}
        </span>

        {rollup.length > 0 && (
          <CaretDownIcon
            size={9}
            weight="bold"
            className="transition-transform group-open:rotate-180"
            style={{ color: "var(--theme-fg-muted)" }}
          />
        )}
        </summary>

      {rollup.length > 0 && (
          <div
            className="mt-2.5 pt-2.5 min-h-0 flex flex-col gap-1.5 overflow-y-auto overscroll-contain"
            style={{ borderTop: "1px solid var(--theme-border)" }}
          >
          {rollup.map((c, i) => {
            const { Icon, color, spin } = CHECK_ICON[checkState(c)];
            const url = checkUrl(c);
            return (
              <button
                key={i}
                onClick={() => url && openWeb(url)}
                disabled={!url}
                title={url || checkName(c)}
                className="flex items-center gap-2 text-left animate-rise-in cursor-pointer disabled:cursor-default"
                style={{
                  animationDelay: `calc(${i} * var(--juice-stagger))`,
                  background: "transparent",
                  color: "var(--theme-fg-muted)",
                }}
              >
                <Icon
                  size={12}
                  weight="bold"
                  className={`flex-shrink-0 ${spin ? "animate-spin" : ""}`}
                  style={{ color }}
                />
                <span className="flex-1 min-w-0 truncate">{checkName(c)}</span>
              </button>
            );
          })}
          </div>
      )}
      </details>

      {comments.length > 0 && (
        <div
          className="mt-2.5 pt-2.5 flex-1 min-h-0 flex flex-col gap-2 overflow-y-auto overscroll-contain"
          style={{ borderTop: "1px solid var(--theme-border)" }}
        >
          {comments.map((c, i) => (
            <details
              key={i}
              className="group animate-rise-in rounded-md"
              style={{
                animationDelay: `calc(${i} * var(--juice-stagger))`,
                background: "var(--theme-bg)",
                border: "1px solid var(--theme-border-subtle)",
                padding: "8px 10px",
                opacity: c.resolved ? 0.55 : 1,
              }}
            >
              <summary className="list-none cursor-pointer">
                <div className="flex items-baseline gap-2">
                  <span style={{ color: "var(--theme-accent)" }}>{c.author}</span>
                  {c.state === "CHANGES_REQUESTED" && (
                    <span style={{ color: "var(--theme-error)", fontSize: 10 }}>changes requested</span>
                  )}
                  {c.state === "APPROVED" && (
                    <span style={{ color: "var(--theme-success)", fontSize: 10 }}>approved</span>
                  )}
                  {c.resolved !== undefined && (
                    <span
                      className="px-1.5 rounded-full"
                      style={{
                        fontSize: 10,
                        color: c.resolved ? "var(--theme-success)" : "var(--theme-warning)",
                        border: `1px solid ${c.resolved ? "var(--theme-success)" : "var(--theme-warning)"}`,
                      }}
                    >
                      {c.resolved ? "resolved" : "unresolved"}
                    </span>
                  )}
                  {c.resolved !== undefined && (
                    <CaretDownIcon
                      size={9}
                      weight="bold"
                      className="transition-transform group-open:rotate-180"
                    />
                  )}
                  <span className="ml-auto flex-shrink-0" style={{ color: "var(--theme-fg-faint)", fontSize: 10 }}>
                    {commentTime(c.at)}
                  </span>
                </div>
                <div
                  className="mt-1 line-clamp-2 group-open:hidden"
                  style={{ color: "var(--theme-fg-faint)", overflowWrap: "anywhere" }}
                >
                  {c.body.replace(/\s+/g, " ").trim()}
                </div>
              </summary>
              {c.path && (
                <div
                  className="truncate mt-0.5"
                  title={c.path}
                  style={{ color: "var(--theme-fg-faint)", fontSize: 10 }}
                >
                  {c.path}
                  {c.line ? `:${c.line}` : ""}
                </div>
              )}
              <div className="mt-1" style={{ overflowWrap: "anywhere" }}>
                <CommentBody text={c.body} />
              </div>
            </details>
          ))}
        </div>
      )}

      {error && (
        <div className="flex-shrink-0 mt-2 leading-snug" style={{ color: "var(--theme-error)" }}>
          {failure.message}
        </div>
      )}
    </div>
  );
};
