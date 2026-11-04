import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { LightningIcon, SpinnerIcon } from "@phosphor-icons/react";
import { liveColumnsDirAtom, FLEET_DIR } from "../../stores/editorStore";
import { enterFleetAtom, hubThreadAtom } from "../../stores/fleetStore";
import { PulseDots } from "../PulseDots";

const ELECTRIC = "#5cd3ff";
const STRIKE = `@media (prefers-reduced-motion: no-preference) {
  .bolt-row { transition: color 150ms, background-color 150ms; }
  @keyframes bolt-strike {
    0%, 1%, 4%, 19%, 22%, 55%, 58%, 59%, 62%, 83%, 86%, 100% { color: inherit; filter: none; }
    2%, 60% { color: #fff; filter: drop-shadow(0 0 3px #fff) drop-shadow(0 0 6px #fff); }
    20%, 84% { color: #fff; filter: drop-shadow(0 0 2px #fff); }
    57% { color: #cfefff; filter: none; }
  }
  .bolt-strike { animation: bolt-strike 5.3s linear infinite; }
  @keyframes bolt-surge {
    0% { background-position: 130% 0, 0 0; box-shadow: 0 0 0 0 transparent; }
    20% { box-shadow: 0 0 12px 1px ${ELECTRIC}; }
    45%, 100% { background-position: -30% 0, 0 0; box-shadow: 0 0 0 0 transparent; }
  }
  .bolt-surge { animation: bolt-surge 2.2s cubic-bezier(0.5, 0, 0.2, 1); }
  @keyframes bolt-surge-loop {
    0%, 18%, 56%, 82% { background-position: 130% 0, 0 0; box-shadow: 0 0 0 0 transparent; }
    6%, 24%, 62%, 88% { box-shadow: 0 0 12px 1px ${ELECTRIC}; }
    16%, 17.9%, 34%, 55.9%, 72%, 81.9%, 98%, 100% { background-position: -30% 0, 0 0; box-shadow: 0 0 0 0 transparent; }
  }
  .bolt-surge-loop { animation: bolt-surge-loop 5.3s cubic-bezier(0.5, 0, 0.2, 1) infinite; }
}`;
const ON_ELECTRIC = "#032536";

export const FleetRow: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const active = useAtomValue(liveColumnsDirAtom) === FLEET_DIR;
  const enterFleet = useSetAtom(enterFleetAtom);
  const jobs = useAtomValue(hubThreadAtom).filter((e) => e.kind === "job" && e.status === "running");
  const waiting = jobs.some((e) => e.kind === "job" && e.steps.some((s) => s.status === "waiting"));
  const loading = jobs.length > 0 && !waiting;

  return (
    <div className="flex-shrink-0 px-1 pt-1.5 pb-2">
      <style>{STRIKE}</style>
      <div
        onClick={() => enterFleet()}
        title="Bolt — the board and your Bolt commands"
        className="bolt-row relative mx-1 p-2 rounded-md cursor-pointer"
        style={{
          background: active ? "#5294b1" : "rgba(255, 255, 255, 0.035)",
          boxShadow: "0 1px 3px rgba(0, 0, 0, 0.35)",
          "--chip-scrim": "rgba(0, 0, 0, 0.35)",
          "--chip-fg": "rgba(255, 255, 255, 0.72)",
        } as React.CSSProperties}
      >
        {/* Own box for --pulse-color, or it would cascade into the Fleet chips' badges. */}
        <span aria-hidden className="pointer-events-none absolute inset-0" style={{ "--pulse-color": ELECTRIC } as React.CSSProperties}>
          <PulseDots on={jobs.length > 0} waiting={waiting} radius={6} />
        </span>
        <div
          className={`${loading ? "bolt-surge-loop" : active ? "bolt-surge" : ""} flex items-center gap-2.5 rounded-md px-2 py-1.5`}
          style={{
            background: loading
              ? `linear-gradient(55deg, transparent 35%, rgba(255, 255, 255, 0.6) 50%, transparent 65%) -30% 0 / 250% 100% no-repeat, linear-gradient(55deg, #9be5ff, ${ELECTRIC})`
              : `linear-gradient(55deg, transparent 35%, rgba(255, 255, 255, 0.35) 50%, transparent 65%) -30% 0 / 250% 100% no-repeat, transparent`,
            color: loading ? ON_ELECTRIC : active ? "var(--theme-fg)" : "var(--theme-fg-muted)",
            fontWeight: active || loading ? 600 : undefined,
          }}
        >
          <LightningIcon size={14} weight="fill" className={`flex-shrink-0 ${loading ? "bolt-strike" : ""}`} style={loading ? undefined : { color: "rgba(92, 211, 255, 0.7)" }} />
          <span className="truncate text-sm font-bold" style={loading ? undefined : { color: "#fff" }}>Bolt</span>
          {jobs.length === 0 && (
            <span className="ml-auto text-[10px] opacity-50" style={{ color: "var(--theme-fg-muted)" }}>
              {"⌘"}1
            </span>
          )}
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
        {children}
      </div>
    </div>
  );
};
