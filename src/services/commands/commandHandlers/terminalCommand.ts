import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openTerminalAtom, columnsStateAtom } from "../../../stores/editorStore";
import { loadChangedFilesAtom } from "../../../stores/changesStore";
import { refreshExpandedAtom } from "../../../stores/fileTreeStore";
import { gitStatusRefreshTriggerAtom } from "../../../stores/gitStatusTriggerStore";
import { getFlag } from "../../git/gitUtils";

type PtySession = {
  sessionId: string;
  pid: number;
  cwd: string;
  alive: boolean;
};

type OrphanEntry = {
  sessionId: string;
  pid: number;
  cwd: string;
  reasons: ("cwd-missing" | "no-tab")[];
  attached: boolean;
  startedAt: number | null;
};

const parseSessionStart = (sessionId: string): number | null => {
  const match = /^pty-(\d+)-/.exec(sessionId);
  if (!match) return null;
  const ts = Number(match[1]);
  return Number.isFinite(ts) ? ts : null;
};

const listOrphans = async (): Promise<OrphanEntry[]> => {
  const { sessions = [] } = (await window.pty.list()) as { sessions: PtySession[] };
  const alive = sessions.filter((s) => s.alive);

  const store = getDefaultStore();
  const columns = store.get(columnsStateAtom);
  const attachedIds = new Set<string>();
  for (const group of columns.groups) {
    for (const tab of group.tabs) {
      if (tab.terminalSessionId) attachedIds.add(tab.terminalSessionId);
    }
  }

  const entries: OrphanEntry[] = [];
  for (const s of alive) {
    const reasons: ("cwd-missing" | "no-tab")[] = [];
    const attached = attachedIds.has(s.sessionId);
    if (!attached) reasons.push("no-tab");

    let cwdExists = true;
    if (s.cwd) {
      try {
        const stat = await window.file.stat(s.cwd);
        cwdExists = !!stat?.exists;
      } catch {
        cwdExists = false;
      }
    } else {
      cwdExists = false;
    }
    if (!cwdExists) reasons.push("cwd-missing");

    if (reasons.length > 0) {
      entries.push({
        sessionId: s.sessionId,
        pid: s.pid,
        cwd: s.cwd,
        reasons,
        attached,
        startedAt: parseSessionStart(s.sessionId),
      });
    }
  }
  return entries;
};

export const terminalCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const orphanFlag = getFlag(context, "--orphan", "-o");

  if (orphanFlag.present) {
    const entries = await listOrphans();
    context.add?.({
      type: "output",
      key: "orphanTerminals",
      result: entries,
      id: Date.now(),
    });
    return;
  }

  const store = getDefaultStore();
  const sessionId = await store.set(openTerminalAtom, context.directory);

  const unsub = window.pty.onExit(({ sessionId: sid }) => {
    if (sid !== sessionId) return;
    unsub();
    store.set(loadChangedFilesAtom);
    store.set(refreshExpandedAtom);
    store.set(gitStatusRefreshTriggerAtom, (prev: number) => prev + 1);
  });
};
