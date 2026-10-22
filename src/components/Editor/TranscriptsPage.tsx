import { useMemo } from "react";
import { useAtomValue } from "jotai";
import { terminalStatusAtom } from "../../stores/editorStore";
import { hubTargetsAtom } from "../../stores/fleetStore";
import { mergeTranscripts, transcriptsAtom } from "../../stores/transcriptStore";
import { TranscriptView } from "./TranscriptPanel";

export function TranscriptsPage({ visible }: { visible: boolean }) {
  const all = useAtomValue(transcriptsAtom);
  const status = useAtomValue(terminalStatusAtom);
  const targets = useAtomValue(hubTargetsAtom);
  const t = useMemo(() => {
    const live = Object.fromEntries(Object.entries(all).filter(([id]) => status[id]?.claudePid));
    const labels: Record<string, string> = {};
    for (const id of Object.keys(live)) labels[id] = status[id]?.label?.trim() || "claude";
    for (const target of targets) {
      const id = target.kind === "terminal" ? target.members[0]?.sessionId : null;
      if (id && live[id]) labels[id] = target.label;
    }
    return mergeTranscripts(live, labels);
  }, [all, status, targets]);
  return (
    <div className="absolute inset-0" style={{ display: visible ? "block" : "none" }}>
      <TranscriptView t={t} empty={t.nodes.length <= 1} emptyText="No claude running in any terminal" />
    </div>
  );
}
