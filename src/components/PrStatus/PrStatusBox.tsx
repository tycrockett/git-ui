import React, { useEffect, useRef, useState } from "react";
import {
  ChatCircleIcon,
  CheckCircleIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  SpinnerIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useSetAtom } from "jotai";
import { gitStatusRefreshTriggerAtom } from "../../stores/gitStatusTriggerStore";
import { mergePr, type PrInfo } from "../../services/git/gitUtils";
import {
  canMerge,
  checkCounts,
  commentCount,
  mergeBlockedReason,
  reviewLabel,
} from "../../services/git/prStatus";

interface PrStatusBoxProps {
  pr: PrInfo | null;
  directory: string;
  onRunCommand: (cmd: string) => void;
}

const ARM_MS = 3000;

const REVIEW_COLOR: Record<string, string> = {
  approved: "var(--theme-success)",
  "changes requested": "var(--theme-error)",
};

export const PrStatusBox: React.FC<PrStatusBoxProps> = ({ pr, directory, onRunCommand }) => {
  const [armed, setArmed] = useState(false);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState("");
  const bumpRefresh = useSetAtom(gitStatusRefreshTriggerAtom);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setArmed(false);
    setError("");
  }, [pr?.number]);

  useEffect(() => () => { if (armTimer.current) clearTimeout(armTimer.current); }, []);

  if (!pr) return null;

  const checks = checkCounts(pr.statusCheckRollup);
  const review = reviewLabel(pr);
  const mergeable = canMerge(pr);
  const blocked = mergeBlockedReason(pr);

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
    const res = await mergePr(directory);
    setMerging(false);
    if (res.ok) bumpRefresh((n) => n + 1);
    else setError(res.error.split("\n").filter(Boolean).pop() || "merge failed");
  };

  return (
    <div
      className="animate-hint-pop"
      style={{
        position: "fixed",
        top: 10,
        right: 10,
        width: 400,
        zIndex: 40,
        background: "var(--theme-bg-widget)",
        border: "1px solid var(--theme-border)",
        borderRadius: 10,
        padding: "12px 14px",
        boxShadow: "0 12px 40px rgba(0,0,0,0.45)",
        fontFamily: "monospace",
        fontSize: 12,
        color: "var(--theme-fg)",
      }}
    >
      <button
        onClick={() => onRunCommand("open")}
        className="w-full flex items-start gap-2 text-left cursor-pointer"
        title="Open pull request (⌘⇧O)"
        style={{ background: "transparent", color: "inherit" }}
      >
        <GitPullRequestIcon
          size={14}
          weight="bold"
          className="flex-shrink-0 mt-0.5"
          style={{ color: "var(--theme-accent)" }}
        />
        <span className="flex-1 min-w-0 leading-snug">{pr.title}</span>
        <span className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
          #{pr.number}
        </span>
      </button>

      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-2.5">
        {checks.running > 0 ? (
          <span className="flex items-center gap-1" style={{ color: "var(--theme-warning)" }}>
            <SpinnerIcon size={12} weight="bold" className="animate-spin" />
            {checks.running} running
          </span>
        ) : checks.failed > 0 ? (
          <span className="flex items-center gap-1" style={{ color: "var(--theme-error)" }}>
            <WarningCircleIcon size={12} weight="bold" />
            {checks.failed} failed
          </span>
        ) : checks.passed > 0 ? (
          <span className="flex items-center gap-1" style={{ color: "var(--theme-success)" }}>
            <CheckCircleIcon size={12} weight="bold" />
            checks passed
          </span>
        ) : (
          <span style={{ color: "var(--theme-fg-faint)" }}>no checks</span>
        )}

        <span className="flex items-center gap-1" style={{ color: "var(--theme-fg-muted)" }}>
          <ChatCircleIcon size={12} weight="bold" />
          {commentCount(pr)}
        </span>

        <span style={{ color: REVIEW_COLOR[review] || "var(--theme-fg-muted)" }}>{review}</span>

        <button
          onClick={handleMerge}
          disabled={!mergeable || merging}
          title={blocked || (armed ? "Click again to merge" : "Squash merge and delete the branch")}
          className="ml-auto flex items-center gap-1 px-2 py-1 rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed"
          style={{
            color: armed ? "var(--theme-bg)" : "var(--theme-fg-muted)",
            background: armed ? "var(--theme-accent)" : "var(--theme-bg-surface)",
            border: `1px solid ${armed ? "var(--theme-accent)" : "var(--theme-border)"}`,
            opacity: mergeable ? 1 : 0.4,
          }}
        >
          {merging ? (
            <SpinnerIcon size={12} weight="bold" className="animate-spin" />
          ) : (
            <GitMergeIcon size={12} weight="bold" />
          )}
          {merging ? "merging" : armed ? "confirm" : "merge"}
        </button>
      </div>

      {error && (
        <div className="mt-2 leading-snug" style={{ color: "var(--theme-error)" }}>
          {error}
        </div>
      )}
    </div>
  );
};
