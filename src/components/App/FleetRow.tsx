import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { FlowArrowIcon, SpinnerIcon } from "@phosphor-icons/react";
import { liveColumnsDirAtom, FLEET_DIR } from "../../stores/editorStore";
import { enterFleetAtom, hubThreadAtom } from "../../stores/fleetStore";

const ELECTRIC = "#5cd3ff";
const ON_ELECTRIC = "#032536";

export const FleetRow: React.FC = () => {
  const active = useAtomValue(liveColumnsDirAtom) === FLEET_DIR;
  const enterFleet = useSetAtom(enterFleetAtom);
  const jobs = useAtomValue(hubThreadAtom).filter((e) => e.kind === "job" && e.status === "running");
  const waiting = jobs.some((e) => e.kind === "job" && e.steps.some((s) => s.status === "waiting"));
  const loading = jobs.length > 0 && !waiting;

  return (
    <div className="flex-shrink-0 px-1 pt-1">
      <div
        onClick={() => enterFleet()}
        title="Bolt — the board and your Bolt commands"
        className="flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors"
        style={{
          background: loading ? ELECTRIC : active ? "var(--theme-bg-surface)" : "rgba(255, 255, 255, 0.035)",
          color: loading ? ON_ELECTRIC : active ? "var(--theme-fg)" : "var(--theme-fg-muted)",
          fontWeight: active || loading ? 600 : undefined,
        }}
      >
        <FlowArrowIcon size={12} className="flex-shrink-0" />
        <span className="truncate text-sm">Bolt</span>
        {jobs.length > 0 && (
          <span
            className="ml-auto flex items-center gap-1 text-[10px]"
            title={waiting ? "A run is waiting on you" : `${jobs.length} running`}
            style={{ color: waiting ? "var(--theme-warning, #e5c07b)" : ON_ELECTRIC }}
          >
            {!waiting && <SpinnerIcon size={11} className="animate-spin" />}
            {waiting ? "waiting" : jobs.length > 1 ? jobs.length : null}
          </span>
        )}
      </div>
    </div>
  );
};
