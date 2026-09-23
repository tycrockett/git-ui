import type { Icon } from "@phosphor-icons/react";
import {
  TerminalWindowIcon,
  SparkleIcon,
  GitDiffIcon,
  LightningIcon,
  RobotIcon,
  BookmarkSimpleIcon,
} from "@phosphor-icons/react";

const ACTIONS: { label: string; cmd: string; icon: Icon }[] = [
  { label: "Terminal", cmd: "terminal", icon: TerminalWindowIcon },
  { label: "Open Claude Code", cmd: ":c", icon: SparkleIcon },
  { label: "Changes", cmd: "changes", icon: GitDiffIcon },
  { label: "Bolt", cmd: "bolt", icon: LightningIcon },
  { label: "Agents", cmd: "agents", icon: RobotIcon },
  { label: "Bookmarks", cmd: "bm", icon: BookmarkSimpleIcon },
];

export function EmptyState({ onRunCommand }: { onRunCommand: (cmd: string) => void }) {
  return (
    <div className="h-full flex items-center justify-center">
      <div className="flex flex-col gap-1 w-64">
        {ACTIONS.map(({ label, cmd, icon: IconComponent }) => (
          <button
            key={cmd}
            className="flex items-center gap-3 px-3 py-2 rounded text-sm text-left transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg)" }}
            onClick={() => onRunCommand(cmd)}
          >
            <IconComponent size={16} style={{ color: "var(--theme-fg-muted)" }} />
            <span className="flex-1">{label}</span>
            <span className="font-mono text-xs" style={{ color: "var(--theme-fg-faint)" }}>
              {cmd}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
