import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { CircleNotchIcon, RobotIcon } from "@phosphor-icons/react";
import { agentsViewActiveAtom, cardsAtom, openAgentsViewAtom } from "../../stores/agentsStore";
import { terminalStatusAtom } from "../../stores/editorStore";

const IDLE_BG = "rgba(0, 0, 0, 0.22)";

// The Agents page as a place in the strip rather than a button in the footer. Not a
// workspace: no data-tab-path and no register(), because the drag slots and the FLIP
// keys are both keyed by path and would take this for a tab.
export const AgentsRow: React.FC = () => {
  const active = useAtomValue(agentsViewActiveAtom);
  const open = useSetAtom(openAgentsViewAtom);
  const status = useAtomValue(terminalStatusAtom);
  const cards = useAtomValue(cardsAtom);

  const waiting = Object.values(status).filter((i) => i?.needsInput).length;
  const running = cards.some((c) => c.turns[c.turns.length - 1]?.status === "running");

  return (
    <div className="relative mx-1 mb-2 [-webkit-app-region:no-drag]" data-hint-group="sidebar-chrome">
      <button
        onClick={() => open()}
        title="Agents"
        className="group w-full flex items-center gap-2 rounded-md p-2 cursor-pointer transition-colors"
        style={{
          background: active ? "var(--theme-bg-surface)" : IDLE_BG,
          color: active ? "var(--theme-fg)" : "var(--theme-fg-muted)",
        }}
        onMouseEnter={(e) => {
          if (!active) e.currentTarget.style.background = "var(--theme-bg-hover)";
        }}
        onMouseLeave={(e) => {
          if (!active) e.currentTarget.style.background = IDLE_BG;
        }}
      >
        {running ? (
          <CircleNotchIcon size={14} weight="bold" className="animate-spin" style={{ color: "var(--theme-accent)" }} />
        ) : (
          <RobotIcon size={14} weight="bold" />
        )}
        <span className="truncate flex-1 text-left text-sm">Agents</span>
        {waiting > 0 && (
          <span
            className="flex h-4 min-w-4 items-center justify-center rounded px-1 text-[10px] font-medium flex-shrink-0"
            title={`${waiting} terminal${waiting === 1 ? "" : "s"} waiting on you`}
            style={{
              background: "var(--theme-warning, #d19a66)",
              color: "var(--theme-bg)",
            }}
          >
            {waiting}
          </span>
        )}
      </button>
    </div>
  );
};
