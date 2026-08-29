import { useCallback, useEffect } from "react";
import { useAtom } from "jotai";
import { ArrowsClockwise, Graph, Trash } from "@phosphor-icons/react";
import {
  storedFlowsAtom,
  liveSessionsAtom,
  openStoredFlowAtom,
  deleteFlowRecordAtom,
  type StoredFlow,
} from "../../stores/flowStore";
import { settingsAtom } from "../../stores/directoryStore";
import { formatAge } from "../../utils/timeUtils";

export function FlowGallery() {
  const [flows] = useAtom(storedFlowsAtom);
  const [, setSessions] = useAtom(liveSessionsAtom);
  const [, openStoredFlow] = useAtom(openStoredFlowAtom);
  const [, deleteFlowRecord] = useAtom(deleteFlowRecordAtom);
  const [settings] = useAtom(settingsAtom);

  // The gallery can open before the flow tab ever has, and nothing else fills
  // the live listing that marks a row as still running.
  const refresh = useCallback(() => {
    window.claude.sessions("").then(setSessions).catch(() => setSessions([]));
  }, [setSessions]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 3000);
    return () => clearInterval(id);
  }, [refresh]);

  return (
    <div className="flex-1 flex flex-col h-full" style={{ background: "var(--theme-bg)" }}>
      <div
        className="flex items-center gap-2 px-3 py-1.5 flex-shrink-0"
        style={{ borderBottom: "1px solid var(--theme-border)" }}
      >
        <Graph size={13} style={{ color: "var(--theme-fg-faint)" }} />
        <span className="text-[11px]" style={{ color: "var(--theme-fg-muted)" }}>
          {flows.length === 1 ? "1 flow" : `${flows.length} flows`}
        </span>
        <button
          onClick={refresh}
          className="ml-auto p-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
          style={{ color: "var(--theme-fg-faint)" }}
          title="Refresh"
        >
          <ArrowsClockwise size={14} />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto py-1" data-hint-group="flow-gallery">
        {flows.length === 0 ? (
          <div className="text-[11px] px-3 py-2" style={{ color: "var(--theme-fg-faint)" }}>
            No flows drawn yet. Ask Claude to draw one with setFlow.
          </div>
        ) : (
          flows.map((f) => (
            <FlowRow
              key={f.sessionId}
              flow={f}
              home={settings.home}
              onOpen={() => openStoredFlow(f.sessionId)}
              onDelete={() => deleteFlowRecord(f.sessionId)}
            />
          ))
        )}
      </div>
    </div>
  );
}

function FlowRow({
  flow,
  home,
  onOpen,
  onDelete,
}: {
  flow: StoredFlow;
  home: string;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const name = flow.label ?? flow.sessionId.slice(0, 8);
  const dir = home ? flow.directory.replace(home, "~") : flow.directory;

  return (
    <div
      onClick={onOpen}
      className="group flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-[var(--theme-bg-hover)]"
      title={flow.directory}
    >
      <span
        className="w-1.5 h-1.5 rounded-full flex-shrink-0"
        style={{ background: flow.live ? "var(--theme-accent)" : "var(--theme-border)" }}
      />
      <span className="text-[11px] truncate max-w-[220px]" style={{ color: "var(--theme-fg)" }}>
        {name}
      </span>
      <span className="text-[10px] truncate flex-1" style={{ color: "var(--theme-fg-faint)" }}>
        {dir}
      </span>
      {flow.hasDraft && (
        <span className="text-[10px] flex-shrink-0" style={{ color: "var(--theme-accent)" }}>
          draft
        </span>
      )}
      <span className="text-[10px] flex-shrink-0" style={{ color: "var(--theme-fg-muted)" }}>
        {flow.steps === 1 ? "1 step" : `${flow.steps} steps`}
      </span>
      {flow.updatedAt && (
        <span className="text-[10px] flex-shrink-0 w-12 text-right" style={{ color: "var(--theme-fg-faint)" }}>
          {formatAge(Date.now() - flow.updatedAt)}
        </span>
      )}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        className="p-1 rounded cursor-pointer opacity-0 group-hover:opacity-100 hover:bg-[var(--theme-bg-hover)]"
        style={{ color: "var(--theme-fg-faint)" }}
        title="Forget this flow"
      >
        <Trash size={12} />
      </button>
    </div>
  );
}
