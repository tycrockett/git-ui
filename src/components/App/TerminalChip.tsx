import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { LightningIcon, TerminalIcon } from "@phosphor-icons/react";
import { terminalStatusAtom, termBg, type WorkspaceTerminal } from "../../stores/editorStore";
import {
  pendingSendsAtom,
  selectedTerminalsAtom,
  toggleTerminalAtom,
} from "../../stores/terminalSendStore";
import { PulseDots, WAITING_CYAN } from "../PulseDots";
import { deliverJobAtom, hubTargetsAtom, hubThreadAtom, type HubEntry } from "../../stores/fleetStore";

interface TerminalChipProps {
  term: WorkspaceTerminal;
  index: number;
  onOpen?: () => void;
}

export const TerminalChip: React.FC<TerminalChipProps> = ({ term, index, onOpen }) => {
  const info = useAtomValue(terminalStatusAtom)[term.sessionId];
  const selected = useAtomValue(selectedTerminalsAtom).includes(term.sessionId);
  const queued = useAtomValue(pendingSendsAtom)[term.sessionId]?.length ?? 0;
  const toggleTerminal = useSetAtom(toggleTerminalAtom);
  const deliverJob = useSetAtom(deliverJobAtom);
  const replies = useAtomValue(hubThreadAtom).filter(
    (e): e is Extract<HubEntry, { kind: "job" }> => e.kind === "job" && e.from === term.sessionId && e.status === "done" && !e.delivered,
  );

  const handle = useAtomValue(hubTargetsAtom).find((t) => t.kind === "terminal" && t.members[0]?.sessionId === term.sessionId)?.handle;

  const status = info?.status ?? "idle";
  const streaming = status === "agent";
  const background = info?.needsInput ? WAITING_CYAN : termBg(status);
  const fallback = status === "agent" ? `${info?.agent ?? "agent"} working` : status === "working" ? "working" : "idle";
  const label = [term.name, info?.label?.trim()].filter(Boolean).join(" · ") || fallback;

  return (
    <div
      data-chip-id={term.id}
      title={`${handle ? `@${handle}` : `Terminal ${index + 1}`} — ${term.cwd} (${label})${info?.needsInput ? " — waiting for you" : ""}${queued ? ` — ${queued} queued` : ""}\n⌘-click to select`}
      className="relative flex items-center gap-1.5 w-full min-w-0 rounded-[3px] cursor-pointer"
      onClick={(e) => {
        e.stopPropagation();
        // Plain click still focuses the terminal; selecting is deliberately a modifier
        // so the fleet gesture never costs the single-terminal one.
        if (e.metaKey || e.ctrlKey) {
          toggleTerminal(term.sessionId);
          return;
        }
        onOpen?.();
      }}
    >
      {/* In the gutter rather than in the flow: a marker that reserved width would
          shift every chip out of the caret's column whether selected or not. */}
      {selected && (
        <span
          aria-hidden
          className="pointer-events-none absolute rounded-full"
          style={{ left: -7, top: "50%", marginTop: -2, width: 4, height: 4, background: "var(--theme-accent)" }}
        />
      )}
      <span
        className={`flex items-center justify-center flex-shrink-0 rounded-[3px] relative`}
        style={{ width: 12, height: 12, background, color: "var(--theme-bg)" }}
      >
        <TerminalIcon size={9} weight="bold" />
        <PulseDots on={streaming || !!info?.needsInput} waiting={info?.needsInput} />
      </span>
      {handle && (
        <span className="flex-shrink-0 text-[10px] tabular-nums" style={{ color: "var(--chip-fg, var(--theme-fg-muted))", opacity: 0.6 }}>
          /{handle.slice(handle.lastIndexOf("/") + 1)}
        </span>
      )}
      <span className="truncate text-xs" style={{ color: "var(--chip-fg, var(--theme-fg-muted))" }}>
        {label}
      </span>
      {replies.length > 0 && (
        <span
          className="ml-auto flex-shrink-0 flex items-center gap-0.5 rounded px-1 text-[10px] leading-none cursor-pointer"
          title={`${replies.map((e) => `@${e.to}`).join(", ")} replied — click to send to this session`}
          style={{ background: "var(--theme-accent)", color: "var(--theme-bg)" }}
          onClick={(e) => {
            e.stopPropagation();
            replies.forEach((r) => deliverJob(r.id));
          }}
        >
          <LightningIcon size={9} weight="fill" />
          {replies.length > 1 && replies.length}
        </span>
      )}
      {queued > 0 && (
        <span
          className={`${replies.length ? "" : "ml-auto "}flex-shrink-0 rounded px-1 text-[10px] leading-none tabular-nums`}
          title={`${queued} waiting for this terminal to reach a prompt`}
          style={{ background: "var(--theme-accent)", color: "var(--theme-bg)" }}
        >
          {queued}
        </span>
      )}
    </div>
  );
};
