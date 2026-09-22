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

export const sendToPageAtom = atom(null, (get, set, payload: { pageId: string; text: string }) => {
  const page = get(fleetPagesAtom)[payload.pageId];
  if (!page) return;
  dispatchToTerminals(get, set, page.sessionIds, payload.text);
  set(fleetPagesAtom, {
    ...get(fleetPagesAtom),
    [payload.pageId]: { ...page, messages: [...page.messages, payload.text] },
  });
});
