import { useEffect, useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { terminalStatusAtom } from "../stores/editorStore";
import { applyTailEventsAtom, resetTranscriptAtom } from "../stores/transcriptStore";

// Every claude terminal is tailed from here, not from its panel, so the Transcripts page sees sessions whose panel is closed.
export function useTranscriptTails() {
  const status = useAtomValue(terminalStatusAtom);
  const apply = useSetAtom(applyTailEventsAtom);
  const reset = useSetAtom(resetTranscriptAtom);
  const started = useRef(new Map<string, number>());

  useEffect(() => window.claude.onTail(apply), [apply]);

  // ponytail: keyed on claudePid, so a /clear inside the same claude keeps tailing the old session.
  useEffect(() => {
    for (const [termId, pid] of started.current) {
      if (status[termId]?.claudePid === pid) continue;
      started.current.delete(termId);
      void window.claude.tailStop(termId);
    }
    for (const [termId, info] of Object.entries(status)) {
      if (!info.claudePid || started.current.has(termId)) continue;
      started.current.set(termId, info.claudePid);
      reset(termId);
      void window.claude.tailStart(termId, info.claudePid);
    }
  }, [status, reset]);
}
