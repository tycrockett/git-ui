import { useEffect, useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { claudePidOf, terminalStatusAtom } from "../stores/editorStore";
import { applyTailEventsAtom, resetTranscriptAtom } from "../stores/transcriptStore";

// Every claude terminal is tailed from here, not from its panel, so a panel opened later still shows the session from its start.
// Claude's transcripts only: other agents have no tail to read.
export function useTranscriptTails() {
  const status = useAtomValue(terminalStatusAtom);
  const apply = useSetAtom(applyTailEventsAtom);
  const reset = useSetAtom(resetTranscriptAtom);
  const started = useRef(new Map<string, number>());

  useEffect(() => window.claude.onTail(apply), [apply]);

  // ponytail: keyed on the claude pid, so a /clear inside the same claude keeps tailing the old session.
  useEffect(() => {
    for (const [termId, pid] of started.current) {
      if (claudePidOf(status[termId]) === pid) continue;
      started.current.delete(termId);
      void window.claude.tailStop(termId);
    }
    for (const [termId, info] of Object.entries(status)) {
      const pid = claudePidOf(info);
      if (!pid || started.current.has(termId)) continue;
      started.current.set(termId, pid);
      reset(termId);
      void window.claude.tailStart(termId, pid);
    }
  }, [status, reset]);
}
