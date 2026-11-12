import { useEffect } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { terminalStatusAtom } from "../stores/editorStore";
import { refreshNotesAtom } from "../stores/notesStore";

const anyOmpAtom = selectAtom(terminalStatusAtom, (m) => Object.values(m).some((i) => i.agent === "omp"));

// The notes strip only shows under omp terminals, so the folder is only re-read while one runs.
// A poll rather than a watcher: watch:start/stop are keyed by directory with no refcount, so
// opening a note in the editor and closing it again would stop a watcher shared with this.
export function useNotesPoll() {
  const active = useAtomValue(anyOmpAtom);
  const refresh = useSetAtom(refreshNotesAtom);
  useEffect(() => {
    if (!active) return;
    void refresh();
    const id = setInterval(() => void refresh(), 3000);
    return () => clearInterval(id);
  }, [active, refresh]);
}
