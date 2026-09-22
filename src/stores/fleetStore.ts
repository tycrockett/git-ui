import { atom, type Getter } from "jotai";
import {
  columnsStateAtom,
  ensureGroup,
  liveColumnsDirAtom,
  switchWorkspaceAtom,
  updateGroup,
  FLEET_DIR,
  type Tab,
} from "./editorStore";
import { settingsAtom } from "./directoryStore";
import { dispatchToTerminals } from "./terminalSendStore";

// Payload lives here, not on Tab, the way bolt and agents keep theirs in workflowStore.
export type FleetPage = {
  prompt: string;
  // Frozen at send time: a record of who that broadcast actually reached.
  sessionIds: string[];
  messages: string[];
};

export const fleetPagesAtom = atom<Record<string, FleetPage>>({});

// Two sends land in the same millisecond, and a colliding id overwrites the first page's targets.
let seq = 0;

const liveDir = (get: Getter) => get(liveColumnsDirAtom) || get(settingsAtom).directory;

export const enterFleetAtom = atom(null, (get, set) => {
  const from = liveDir(get);
  if (from === FLEET_DIR) return;
  set(switchWorkspaceAtom, { from, to: FLEET_DIR });
});

// Every submit is its own page, so unlike openBoltAtom there is no singleton to reveal.
export const openFleetPageAtom = atom(
  null,
  (get, set, payload: { prompt: string; sessionIds: string[] }) => {
    set(enterFleetAtom);

    const id = `fleet:${Date.now()}-${++seq}`;
    set(fleetPagesAtom, {
      ...get(fleetPagesAtom),
      [id]: { prompt: payload.prompt, sessionIds: payload.sessionIds, messages: [payload.prompt] },
    });

    const newTab: Tab = {
      id,
      mode: "fleet",
      filePath: "",
      content: "",
      language: "",
      isDirty: false,
      diff: null,
    };

    const { state: ensured, groupId } = ensureGroup(get(columnsStateAtom));
    set(
      columnsStateAtom,
      updateGroup(ensured, groupId, (g) => ({
        ...g,
        tabs: [...g.tabs, newTab],
        activeIndex: g.tabs.length,
      })),
    );
    return id;
  },
);

// `sessionIds` narrows the send to the terminals the text @-mentioned; empty means all.
export const sendToPageAtom = atom(
  null,
  (get, set, payload: { pageId: string; text: string; sessionIds?: string[] }) => {
    const page = get(fleetPagesAtom)[payload.pageId];
    if (!page) return;
    const targets = payload.sessionIds?.length
      ? payload.sessionIds.filter((id) => page.sessionIds.includes(id))
      : page.sessionIds;
    dispatchToTerminals(get, set, targets, payload.text);
    set(fleetPagesAtom, {
      ...get(fleetPagesAtom),
      [payload.pageId]: { ...page, messages: [...page.messages, payload.text] },
    });
  },
);

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// One @handle per terminal: its given name, else its repo, numbered when a repo holds more
// than one -- two terminals in the same repo have to stay separately addressable.
export function mentionHandles(
  terms: { sessionId: string; cwd: string; name?: string }[],
  repoNames: Record<string, string>,
): Record<string, string> {
  const seen = new Map<string, number>();
  const out: Record<string, string> = {};
  for (const t of terms) {
    const source = t.name || repoNames[t.cwd] || t.cwd.split("/").filter(Boolean).pop() || "";
    const base = slug(source) || "terminal";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out[t.sessionId] = n === 1 ? base : `${base}-${n}`;
  }
  return out;
}

// A mention addresses, it is not content, so the handle comes back out of the text. An @word
// matching no terminal is left alone -- prose and email addresses still send as typed.
export function parseMentions(text: string, handles: Record<string, string>) {
  const byHandle = new Map(Object.entries(handles).map(([id, h]) => [h, id]));
  const sessionIds: string[] = [];
  const body = text
    .replace(/@([a-z0-9-]+)[ \t]?/gi, (whole, handle: string) => {
      const id = byHandle.get(handle.toLowerCase());
      if (!id) return whole;
      if (!sessionIds.includes(id)) sessionIds.push(id);
      return "";
    })
    .trim();
  return { sessionIds, body };
}
