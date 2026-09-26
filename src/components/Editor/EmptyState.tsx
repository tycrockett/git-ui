import React, { useRef } from "react";
import type { Icon } from "@phosphor-icons/react";
import { CommandInput } from "../App/CommandInput";
import {
  TerminalWindowIcon,
  SparkleIcon,
  GitDiffIcon,
  LightningIcon,
  BookmarkSimpleIcon,
  LinkIcon,
} from "@phosphor-icons/react";

const ACTIONS: { label: string; cmd: string; icon: Icon }[] = [
  { label: "Terminal", cmd: "terminal", icon: TerminalWindowIcon },
  { label: "Open Claude Code", cmd: ":c", icon: SparkleIcon },
  { label: "Changes", cmd: "changes", icon: GitDiffIcon },
  { label: "Bolt", cmd: "bolt", icon: LightningIcon },
  { label: "Bookmarks", cmd: "bm", icon: BookmarkSimpleIcon },
  { label: "Repo config", cmd: "repo", icon: LinkIcon },
];

// The cmd+; Bolt palette replaced it.
const SHOW_COMMAND_INPUT = false;

interface EmptyStateProps {
  cmd: string;
  loading: boolean;
  directory?: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  // Omitted while the palette is open so the shared ref points at the palette's input.
  inputRef?: React.RefObject<HTMLInputElement>;
  onRunCommand: (cmd: string) => void;
}

export function EmptyState({ inputRef, onRunCommand, ...inputProps }: EmptyStateProps) {
  const localRef = useRef<HTMLInputElement>(null);
  return (
    <div className="h-full flex items-center justify-center">
      <div className="flex flex-col gap-1 w-96">
        {SHOW_COMMAND_INPUT && (
          <div className="mb-2">
            <CommandInput {...inputProps} inputRef={inputRef ?? localRef} />
          </div>
        )}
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
