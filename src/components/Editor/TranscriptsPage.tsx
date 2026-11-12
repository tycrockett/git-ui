import { useMemo, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { claudePidOf, terminalStatusAtom } from "../../stores/editorStore";
import { hubTargetsAtom } from "../../stores/fleetStore";
import { sendToTerminalAtom } from "../../stores/terminalSendStore";
import { mergeTranscripts, transcriptsAtom } from "../../stores/transcriptStore";
import { TranscriptView } from "./TranscriptPanel";

export function TranscriptsPage({ visible }: { visible: boolean }) {
  const all = useAtomValue(transcriptsAtom);
  const status = useAtomValue(terminalStatusAtom);
  const targets = useAtomValue(hubTargetsAtom);
  const send = useSetAtom(sendToTerminalAtom);
  const [asking, setAsking] = useState<string | null>(null);
  const [text, setText] = useState("");
  const { t, labels, idle, wave } = useMemo(() => {
    const live = Object.fromEntries(Object.entries(all).filter(([id]) => claudePidOf(status[id])));
    const labels: Record<string, string> = {};
    for (const id of Object.keys(live)) labels[id] = status[id]?.label?.trim() || "claude";
    for (const target of targets) {
      const id = target.kind === "terminal" ? target.members[0]?.sessionId : null;
      if (id && live[id]) labels[id] = target.label;
    }
    // A session never finishes like an agent does, so its card is busy only while its terminal says so.
    const idle = new Set(Object.keys(live).filter((id) => status[id]?.status !== "agent").map((id) => `${id}/main`));
    const wave = Object.values(live).reduce((n, x) => n + x.turns, 0);
    return { t: mergeTranscripts(live, labels), labels, idle, wave };
  }, [all, status, targets]);
  const close = () => {
    setAsking(null);
    setText("");
  };
  return (
    <div className="absolute inset-0" style={{ display: visible ? "block" : "none" }}>
      <TranscriptView t={t} empty={t.nodes.length <= 1} emptyText="No claude running in any terminal" onSession={setAsking} idle={idle} wave={wave} />
      {asking && (
        <form
          className="absolute left-1/2 bottom-6 -translate-x-1/2 w-[min(560px,calc(100%-32px))] z-30 flex items-center gap-2 px-3 py-2 rounded-xl shadow-2xl"
          style={{ background: "var(--theme-bg-surface)", border: "1px solid var(--theme-accent)" }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            send({ sessionId: asking, text });
            close();
          }}
        >
          <span className="shrink-0 text-xs font-semibold" style={{ color: "var(--theme-accent)" }}>
            {labels[asking] ?? "claude"}
          </span>
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && close()}
            onBlur={() => !text.trim() && close()}
            placeholder="Send a prompt"
            className="flex-1 min-w-0 bg-transparent outline-none text-sm"
            style={{ color: "var(--theme-fg)" }}
          />
        </form>
      )}
    </div>
  );
}
