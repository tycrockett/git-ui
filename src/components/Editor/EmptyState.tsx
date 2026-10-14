import React, { useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import type { Icon } from "@phosphor-icons/react";
import { liveColumnsDirAtom, FLEET_DIR } from "../../stores/editorStore";
import { enterFleetAtom, type BoltPage } from "../../stores/fleetStore";
import { CommandInput } from "../App/CommandInput";
import {
  TerminalWindowIcon,
  SparkleIcon,
  GitDiffIcon,
  LightningIcon,
  BookmarkSimpleIcon,
  LinkIcon,
  ChatsCircleIcon,
  CodeIcon,
  ScribbleIcon,
} from "@phosphor-icons/react";

export const BOLT_PAGES: { label: string; page: BoltPage; icon: Icon }[] = [
  { label: "Board", page: "fleet", icon: ChatsCircleIcon },
  { label: "Scripts", page: "boltManager", icon: CodeIcon },
];

const ACTIONS: { label: string; cmd: string; icon: Icon }[] = [
  { label: "Terminal", cmd: "terminal", icon: TerminalWindowIcon },
  { label: "Open Claude Code", cmd: ":c", icon: SparkleIcon },
  { label: "Changes", cmd: "changes", icon: GitDiffIcon },
  { label: "Bolt", cmd: "bolt", icon: LightningIcon },
  { label: "Whiteboard", cmd: "whiteboard", icon: ScribbleIcon },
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
  const onBolt = useAtomValue(liveColumnsDirAtom) === FLEET_DIR;
  const enterFleet = useSetAtom(enterFleetAtom);
  const actions = [
    ...(onBolt ? BOLT_PAGES.map(({ label, page, icon }) => ({ label, cmd: "", icon, run: () => enterFleet(page) })) : []),
    ...ACTIONS.map((a) => ({ ...a, run: () => onRunCommand(a.cmd) })),
  ];
  return (
    <div className="h-full flex items-center justify-center">
      <div className="flex flex-col gap-1 w-96">
        {SHOW_COMMAND_INPUT && (
          <div className="mb-2">
            <CommandInput {...inputProps} inputRef={inputRef ?? localRef} />
          </div>
        )}
        {actions.map(({ label, cmd, icon: IconComponent, run }) => (
          <button
            key={label}
            className="flex items-center gap-3 px-3 py-2 rounded text-sm text-left transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg)" }}
            onClick={run}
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
