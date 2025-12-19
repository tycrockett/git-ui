import { atom } from "jotai";

type Settings = { directory: string; home: string };

const DEFAULT_SETTINGS: Settings = { directory: "", home: "" };

const settingsBaseAtom = atom<Settings>(DEFAULT_SETTINGS);

// load persisted settings once (call this on startup)
export const loadSettingsAtom = atom(null, async (_get, set) => {
  const stored = await window.store.read("settings.json");

  const homeDirectory = await window.env.homeDir();

  const directory = stored?.directory || homeDirectory;

  const data = {
    ...DEFAULT_SETTINGS,
    ...stored,
    directory,
    home: homeDirectory,
  };

  set(settingsBaseAtom, data as Settings);
});

// the one your UI uses
export const settingsAtom = atom(
  (get) => get(settingsBaseAtom),
  async (_get, set, next: Settings) => {
    set(settingsBaseAtom, next); // <-- UI updates immediately
    await window.store.write("settings.json", next); // <-- then persist
  }
);
