import { atom } from "jotai";
import type { Settings, Tab } from "../types/app";
import {
  applyGroup,
  applyHide,
  applyMove,
  applyPin,
  isAvailable,
  type WorkspaceAction,
  type WorkspaceState,
} from "../services/workspaces/workspaceActions";

const DEFAULT_SETTINGS: Settings = { directory: "", home: "" };

const settingsBaseAtom = atom<Settings>(DEFAULT_SETTINGS);

// Motion tier lives on the root element, not in React — every arcade rule is
// CSS gated on [data-arcade], so no component has to know the setting exists.
function applyArcadeAttr(settings: any) {
  document.documentElement.toggleAttribute("data-arcade", !!settings?.arcadeMode);
}

// load persisted settings once (call this on startup)
export const loadSettingsAtom = atom(null, async (_get, set) => {
  const stored = await window.store.read("settings.json");

  const homeDirectory = await window.env.homeDir();

  const directory = stored?.directory || homeDirectory;

  // A directory is either pinned or a regular tab, never both. Drop any overlap
  // from tabs (pinned wins) so it can't render twice in the strip — this also
  // heals state left over from earlier versions where pinning didn't move tabs.
  const pinnedPaths = new Set(
    (Array.isArray(stored?.pinned) ? stored.pinned : []).map((t: any) =>
      typeof t === "string" ? t : t.path
    )
  );
  const cleanedTabs = Array.isArray(stored?.tabs)
    ? stored.tabs.filter((t: any) => !pinnedPaths.has(typeof t === "string" ? t : t.path))
    : stored?.tabs;

  const data = {
    ...DEFAULT_SETTINGS,
    ...stored,
    tabs: cleanedTabs,
    directory,
    home: homeDirectory,
  };

  set(settingsBaseAtom, data as Settings);
  applyArcadeAttr(data);
});

// the one your UI uses
export const settingsAtom = atom(
  (get) => get(settingsBaseAtom),
  async (_get, set, next: Settings) => {
    set(settingsBaseAtom, next); // <-- UI updates immediately
    applyArcadeAttr(next);
    await window.store.write("settings.json", next); // <-- then persist
  }
);

// Cut worktrees are named <project>--<branch>; the tab shows just <branch>.
export const tabNameFor = (path: string) => {
  const leaf = path.split("/").pop() || path;
  return leaf.split("--").pop() || leaf;
};

// Legacy settings.json stores tabs as raw path strings.
export const normalizeTab = (t: any): Tab =>
  typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t;

export type RemovedTab = { tab: Tab; list: "tabs" | "pinned"; index: number };

// Closing a tab is optimistic — the git work behind it can still fail, so the
// removal carries the whole Tab and its slot back to restoreTab verbatim.
export const dropTab = (
  settings: Settings,
  path: string
): { settings: Settings; removed: RemovedTab | null } => {
  const tabs = (settings.tabs || []).map(normalizeTab);
  const pinned = (settings.pinned || []).map(normalizeTab);
  const list: "tabs" | "pinned" = pinned.some((t) => t.path === path) ? "pinned" : "tabs";
  const source = list === "pinned" ? pinned : tabs;
  const index = source.findIndex((t) => t.path === path);
  return {
    settings: {
      ...settings,
      tabs: tabs.filter((t) => t.path !== path),
      pinned: pinned.filter((t) => t.path !== path),
    },
    removed: index === -1 ? null : { tab: source[index], list, index },
  };
};

export const restoreTab = (settings: Settings, removed: RemovedTab | null): Settings => {
  if (!removed) return settings;
  const list = (settings[removed.list] || []).map(normalizeTab);
  if (list.some((t: Tab) => t.path === removed.tab.path)) return settings;
  list.splice(Math.min(removed.index, list.length), 0, removed.tab);
  return { ...settings, [removed.list]: list };
};

// The ⌘; overlay's dispatch sink. Lives here, with the data, the way
// paneActionAtom lives in editorStore. `prev`/`next`/`close` are not here —
// they need `cd` and the confirm modal, so App.tsx passes those to the overlay.
export const workspaceStateFrom = (settings: Settings): WorkspaceState<Tab> => ({
  tabs: (settings.tabs || []).map(normalizeTab),
  pinned: (settings.pinned || []).map(normalizeTab),
  directory: settings.directory,
  groups: settings.groups || [],
});

export const workspaceActionAtom = atom(null, (get, set, action: WorkspaceAction) => {
  const settings = get(settingsBaseAtom);
  const state = workspaceStateFrom(settings);
  if (!isAvailable(state, action)) return;
  const next =
    action === "move-up"
      ? applyMove(state, -1)
      : action === "move-down"
        ? applyMove(state, 1)
        : action === "pin"
          ? applyPin(state)
          : action === "hide"
            ? applyHide(state)
            : action === "group"
              ? applyGroup(state)
              : null;
  if (!next) return;
  void set(settingsAtom, { ...settings, ...next });
});
