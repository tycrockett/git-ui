import React from "react";
import type { BranchStatus } from "../../types/app";

const CONFLICT = "#ef4444"; // red — merge conflicts (overrides remote colour)
const LOCAL = "#fbbf24"; // amber — no upstream (local-only)
const REMOTE = "#5a9e72"; // dimmed green — has upstream

const buildTitle = (s: BranchStatus): string => {
  const parts: string[] = [];
  if (s.detached) parts.push("detached HEAD");
  else if (s.branch) parts.push(s.branch);

  if (!s.hasCommits) parts.push("no commits yet");
  else if (s.conflicted) parts.push("merge conflicts");
  else if (s.dirty) parts.push("uncommitted changes");
  else parts.push("clean");

  if (!s.hasRemote) parts.push("no upstream");
  else if (s.ahead > 0 || s.behind > 0) {
    if (s.ahead > 0) parts.push(`${s.ahead} ahead`);
    if (s.behind > 0) parts.push(`${s.behind} behind`);
  } else parts.push("up to date");

  return parts.join(" · ");
};

/**
 * Compact per-tab branch status: a dot whose colour reflects remote tracking
 * (dimmed-green = has upstream / amber = local-only, red overrides for merge
 * conflicts), filled when the working tree is clean and hollow when dirty,
 * dashed before the first commit — preceded by a tiny ↑/↓ badge for ahead/behind.
 * It sits left of the tab's repo name, so the dot trails the badge and lands
 * adjacent to the name.
 * Renders nothing for non-git tabs.
 */
export const BranchStatusIndicator: React.FC<{ status?: BranchStatus }> = ({
  status,
}) => {
  if (!status || !status.inGit) return null;

  const color = status.conflicted
    ? CONFLICT
    : status.hasRemote
      ? REMOTE
      : LOCAL;
  const filled = !status.dirty;
  const showAheadBehind =
    status.hasRemote && (status.ahead > 0 || status.behind > 0);

  return (
    <span
      className="inline-flex items-center gap-0.5 flex-shrink-0"
      title={buildTitle(status)}
    >
      {showAheadBehind && (
        <span
          // Key change remounts the span, which replays the mount animation.
          key={`${status.ahead}-${status.behind}`}
          className="animate-bump inline-block text-[9px] leading-none"
          style={{ color: "var(--row-fg-faint, var(--theme-fg-muted))" }}
        >
          {status.ahead > 0 ? `↑${status.ahead}` : ""}
          {status.behind > 0 ? `↓${status.behind}` : ""}
        </span>
      )}
      <span
        className="inline-block rounded-full"
        style={{
          width: 8,
          height: 8,
          boxSizing: "border-box",
          background: filled ? color : "transparent",
          border: `1.5px ${status.hasCommits ? "solid" : "dashed"} ${color}`,
          // The amber dot sits on an amber tab fill, so it carries its own separation ring.
          boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.35)",
        }}
      />
    </span>
  );
};
