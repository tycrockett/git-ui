import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { FlowArrowIcon } from "@phosphor-icons/react";
import { liveColumnsDirAtom, FLEET_DIR } from "../../stores/editorStore";
import { enterFleetAtom } from "../../stores/fleetStore";

export const FleetRow: React.FC = () => {
  const active = useAtomValue(liveColumnsDirAtom) === FLEET_DIR;
  const enterFleet = useSetAtom(enterFleetAtom);

  return (
    <div className="flex-shrink-0 px-1 pt-1">
      <div
        onClick={() => enterFleet()}
        title="Bolt — the board and your Bolt commands"
        className="flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors"
        style={{
          background: active ? "var(--theme-bg-surface)" : "rgba(255, 255, 255, 0.035)",
          color: active ? "var(--theme-fg)" : "var(--theme-fg-muted)",
          fontWeight: active ? 600 : undefined,
        }}
      >
        <FlowArrowIcon size={12} className="flex-shrink-0" />
        <span className="truncate text-sm">Bolt</span>
      </div>
    </div>
  );
};
