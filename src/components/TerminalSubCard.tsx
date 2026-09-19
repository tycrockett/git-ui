import React, { useEffect, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { ArrowSquareOutIcon, PlayIcon, TerminalIcon } from "@phosphor-icons/react";
import {
  openWorkspaceTerminalAtom,
  termBg,
  terminalStatusAtom,
  terminalsByWorkspaceAtom,
  type TermInfo,
  type TermStatus,
} from "../stores/editorStore";
import { byRecency, queueWrite, type Target } from "../stores/agentsStore";
import { StackCaret } from "./StackCaret";

// The rollup a workspace's dot shows when it holds more than one terminal.
const worst = (infos: TermInfo[]): TermStatus =>
  infos.some((i) => i?.status === "claude")
    ? "claude"
    : infos.some((i) => i?.status === "working")
      ? "working"
      : "idle";

const Dot: React.FC<{ status: TermStatus; needsInput: boolean }> = ({ status, needsInput }) => (
  <span
    className={`flex h-3 w-3 flex-shrink-0 items-center justify-center rounded-[3px] ${
      status === "claude" ? "terminal-pulse" : ""
    } ${needsInput ? "terminal-needs-input" : ""}`}
    style={{ background: termBg(status) }}
  >
    <TerminalIcon size={9} weight="bold" />
  </span>
);

interface TerminalSubCardProps {
  target: Target;
  onOpenTerminal: (workspacePath: string, tabId: string) => void;
}

export const TerminalSubCard: React.FC<TerminalSubCardProps> = ({ target, onOpenTerminal }) => {
  const status = useAtomValue(terminalStatusAtom);
  const byWorkspace = useAtomValue(terminalsByWorkspaceAtom);
  const openTerminal = useSetAtom(openWorkspaceTerminalAtom);
  const [open, setOpen] = useState(false);
  const [brief, setBrief] = useState<SessionBrief | null>(null);

  const terminals = byRecency(byWorkspace[target.path] || [], status);
  const infos = terminals.map((t) => status[t.sessionId]).filter(Boolean) as TermInfo[];
  // The one worth speaking for: whichever is blocked, else whichever is claude, else
  // the most recently active -- `terminals` is already in that order.
  const lead =
    terminals.find((t) => status[t.sessionId]?.needsInput) ??
    terminals.find((t) => status[t.sessionId]?.claudePid) ??
    terminals[0];
  const info = lead ? status[lead.sessionId] : undefined;
  const claudePid = info?.claudePid ?? null;

  // Only when expanded: the collapsed line is already in terminalStatusAtom's label.
  useEffect(() => {
    if (!open || !claudePid) return;
    let cancelled = false;
    void window.claude.sessionBrief(claudePid).then((b) => {
      if (!cancelled) setBrief(b);
    });
    return () => {
      cancelled = true;
    };
  }, [open, claudePid, info?.label]);

  const pending = brief?.pendingQuestion ?? null;

  return (
    <div
      className="rounded-md px-2 py-1.5"
      style={{
        background: "var(--theme-bg)",
        border: `1px solid ${info?.needsInput ? "var(--theme-warning, #d19a66)" : "var(--theme-border)"}`,
      }}
    >
      <div className="flex items-center gap-1.5">
        <Dot status={infos.length ? worst(infos) : "idle"} needsInput={!!info?.needsInput} />
        <span className="truncate text-xs" style={{ color: target.color || "var(--theme-fg)" }}>
          {target.name}
        </span>
        {terminals.length > 1 && (
          <span className="text-[10px]" style={{ color: "var(--theme-fg-faint)" }}>
            ×{terminals.length}
          </span>
        )}
        {lead && (
          <button
            onClick={() => onOpenTerminal(target.path, lead.id)}
            title={`Open ${target.name}`}
            className="ml-auto flex-shrink-0 rounded p-0.5 cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-faint)" }}
          >
            <ArrowSquareOutIcon size={11} />
          </button>
        )}
      </div>

      {!lead ? (
        <div className="mt-1 flex items-center gap-2">
          <span className="text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
            No terminal running
          </span>
          <button
            onClick={() => void openTerminal(target.path)}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ border: "1px solid var(--theme-border)", color: "var(--theme-fg-muted)" }}
          >
            <PlayIcon size={9} />
            Start one
          </button>
        </div>
      ) : (
        <>
          <button
            onClick={() => setOpen((v) => !v)}
            className="mt-1 flex w-full items-start gap-1 text-left cursor-pointer"
          >
            <StackCaret open={open} size={10} className="mt-[3px] flex-shrink-0" />
            <span
              className={`text-[11px] ${open ? "" : "line-clamp-2"}`}
              style={{ color: "var(--theme-fg-muted)" }}
            >
              {info?.label?.trim() ||
                (info?.status === "claude" ? "claude working" : info?.status === "working" ? "working" : "idle")}
            </span>
          </button>

          {open && (
            <div className="mt-1.5 flex flex-col gap-1.5 border-t pt-1.5" style={{ borderColor: "var(--theme-border)" }}>
              {brief?.messages.length ? (
                brief.messages.map((m, i) => (
                  <div key={i} className="text-[11px]">
                    <span
                      className="mr-1 font-mono text-[10px]"
                      style={{ color: m.role === "user" ? "var(--theme-accent)" : "var(--theme-fg-faint)" }}
                    >
                      {m.role === "user" ? "›" : "‹"}
                    </span>
                    <span
                      className="whitespace-pre-wrap"
                      style={{ color: m.role === "user" ? "var(--theme-fg-muted)" : "var(--theme-fg)" }}
                    >
                      {m.text}
                    </span>
                  </div>
                ))
              ) : (
                <span className="text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
                  {claudePid ? "Reading…" : "No claude session in this terminal."}
                </span>
              )}
            </div>
          )}
        </>
      )}

      {/* A blocked session gets its real options here rather than in a separate card. */}
      {info?.needsInput && (
        <div className="mt-1.5 border-t pt-1.5" style={{ borderColor: "var(--theme-border)" }}>
          {pending ? (
            <>
              <p className="text-[11px]" style={{ color: "var(--theme-fg)" }}>
                {pending.header ? `${pending.header} — ` : ""}
                {pending.question}
              </p>
              <div className="mt-1 flex flex-col gap-1">
                {pending.options.map((o, i) => (
                  <button
                    key={o.label}
                    onClick={() => void queueWrite(lead!.sessionId, `${i + 1}\r`)}
                    className="rounded px-1.5 py-1 text-left text-[11px] cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                    style={{ border: "1px solid var(--theme-border)" }}
                  >
                    <span style={{ color: "var(--theme-accent)" }}>{i + 1}.</span>{" "}
                    <span style={{ color: "var(--theme-fg)" }}>{o.label}</span>
                    {o.description && (
                      <span className="mt-0.5 block" style={{ color: "var(--theme-fg-faint)" }}>
                        {o.description}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <BlockedLine claudePid={claudePid} onLoaded={setBrief} />
          )}
        </div>
      )}
    </div>
  );
};

// A blocked terminal must show its question without waiting to be expanded.
const BlockedLine: React.FC<{
  claudePid: number | null;
  onLoaded: (b: SessionBrief | null) => void;
}> = ({ claudePid, onLoaded }) => {
  useEffect(() => {
    if (!claudePid) return;
    let cancelled = false;
    void window.claude.sessionBrief(claudePid).then((b) => {
      if (!cancelled) onLoaded(b);
    });
    return () => {
      cancelled = true;
    };
  }, [claudePid, onLoaded]);

  return (
    <span className="text-[11px]" style={{ color: "var(--theme-warning, #d19a66)" }}>
      Waiting on you — open it to answer.
    </span>
  );
};
