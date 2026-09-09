import { atom, getDefaultStore } from "jotai";
import {
  toggleEditorAtom,
  closeEditorAtom,
  toggleSidebarAtom,
  nudgeSidebarWidthAtom,
  openTerminalAtom,
  prevTabAtom,
  nextTabAtom,
} from "../../stores/editorStore";
import { toggleSearchPanelAtom, togglePinnedCollapsedAtom, collapsedGroupsAtom, toggleGroupCollapsedAtom } from "../../stores/searchStore";
import { bucketByGroup, numberedRows } from "../workspaces/workspaceActions";
import { activateHintsAtom } from "../../stores/hintStore";
import { activatePaneOverlayAtom } from "../../stores/paneOverlayStore";
import { activateWorkspaceOverlayAtom } from "../../stores/workspaceOverlayStore";
import type { Tab } from "../../types/app";

// --- Types ---

export type KeyBinding = {
  key: string;       // "cmd+s", "ctrl+c", "cmd+shift+e"
  command: string;   // "editor.save", "editor.toggle"
  when?: string;     // "editorFocus", "!terminalFocus", "editorFocus && !inputFocus"
  args?: any;
};

export type KeyCombo = {
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
  key: string;  // normalized lowercase: "s", "backslash", "backquote", etc.
};

// --- Key combo parsing ---

const isMac = (window as any).env?.platform === "darwin";

const SPECIAL_KEYS: Record<string, string> = {
  "\\": "\\",
  "`": "`",
  backslash: "\\",
  backquote: "`",
};

export function parseKeyCombo(str: string): KeyCombo {
  const combo: KeyCombo = { ctrl: false, meta: false, shift: false, alt: false, key: "" };
  const parts = str.toLowerCase().split("+");

  for (const part of parts) {
    switch (part) {
      case "cmd":
      case "meta":
        if (isMac) {
          combo.meta = true;
        } else {
          combo.ctrl = true;
        }
        break;
      case "ctrl":
      case "control":
        combo.ctrl = true;
        break;
      case "shift":
        combo.shift = true;
        break;
      case "alt":
      case "opt":
      case "option":
        combo.alt = true;
        break;
      default:
        combo.key = SPECIAL_KEYS[part] || part;
        break;
    }
  }

  return combo;
}

// --- Event matching ---

export function matchesEvent(event: KeyboardEvent, combo: KeyCombo): boolean {
  if (event.metaKey !== combo.meta) return false;
  if (event.ctrlKey !== combo.ctrl) return false;
  if (event.shiftKey !== combo.shift) return false;
  if (event.altKey !== combo.alt) return false;
  // Shift reshapes the printed key (⌘⇧1 arrives as "!"), so digits match on code.
  if (/^[0-9]$/.test(combo.key) && event.code === `Digit${combo.key}`) return true;
  return event.key.toLowerCase() === combo.key;
}

// --- When clause evaluation ---

export function evaluateWhen(when: string | undefined, context: Record<string, boolean>): boolean {
  if (!when) return true;

  const conditions = when.split("&&").map((s) => s.trim());

  for (const cond of conditions) {
    if (cond.startsWith("!")) {
      const flag = cond.slice(1).trim();
      if (context[flag]) return false;
    } else {
      if (!context[cond]) return false;
    }
  }

  return true;
}

// --- Default keybindings ---

export const DEFAULT_KEYBINDINGS: KeyBinding[] = [
  { key: "cmd+e",  command: "editor.toggle" },
  { key: "ctrl+e", command: "editor.toggle" },
  { key: "cmd+w",  command: "editor.closeTab" },
  { key: "ctrl+w", command: "editor.closeTab" },
  { key: "cmd+shift+[",  command: "editor.prevTab" },
  { key: "cmd+shift+]", command: "editor.nextTab" },
  { key: "cmd+b",  command: "sidebar.toggle" },
  { key: "ctrl+b", command: "sidebar.toggle" },
  { key: "cmd+shift+f", command: "search.toggle" },
  { key: "ctrl+shift+f", command: "search.toggle" },
  { key: "cmd+t",  command: "input.focus" },
  { key: "ctrl+t", command: "input.focus" },
  { key: "cmd+shift+o",  command: "branch.openRemote" },
  { key: "ctrl+shift+o", command: "branch.openRemote" },
  { key: "cmd+'", command: "panes.activate" },
  { key: "ctrl+'", command: "panes.activate" },
  { key: "cmd+;", command: "hints.bolt" },
  { key: "ctrl+;", command: "hints.bolt" },
  { key: "cmd+`",  command: "editor.openTerminal" },
  { key: "ctrl+`", command: "editor.openTerminal" },
  { key: "cmd+shift+u",  command: "sidebar.nudgeWidth" },
  { key: "ctrl+shift+u", command: "sidebar.nudgeWidth" },
  { key: "cmd+shift+r", command: "app.restart" },
  { key: "ctrl+shift+r", command: "app.restart" },
  { key: "cmd+enter", command: "hints.activate" },
  { key: "ctrl+enter", command: "hints.activate" },
  { key: "cmd+/", command: "workspaces.activate" },
  { key: "ctrl+/", command: "workspaces.activate" },
  { key: "cmd+0", command: "pinned.toggle" },
  { key: "ctrl+0", command: "pinned.toggle" },
  { key: "cmd+shift+x", command: "workspace.closeTab" },
  { key: "ctrl+shift+x", command: "workspace.closeTab" },
  { key: "ctrl+c", command: "input.clear", when: "!terminalFocus" },
  ...Array.from({ length: 9 }, (_, i) => [
    {
      key: `cmd+${i + 1}`,
      command: "workspace.switchTab",
      args: { index: i },
    },
    {
      key: `ctrl+${i + 1}`,
      command: "workspace.switchTab",
      args: { index: i },
    },
    {
      key: `cmd+shift+${i + 1}`,
      command: "group.toggle",
      args: { index: i },
    },
    {
      key: `ctrl+shift+${i + 1}`,
      command: "group.toggle",
      args: { index: i },
    },
  ]).flat(),
];

// --- Pre-parsed keybindings ---

export type ParsedKeyBinding = KeyBinding & { combo: KeyCombo };

export function parseKeybindings(bindings: KeyBinding[]): ParsedKeyBinding[] {
  return bindings.map((kb) => ({ ...kb, combo: parseKeyCombo(kb.key) }));
}

// --- Keybindings store ---

const keybindingsBaseAtom = atom<ParsedKeyBinding[]>(
  parseKeybindings(DEFAULT_KEYBINDINGS)
);

export const keybindingsAtom = atom((get) => get(keybindingsBaseAtom));

export const loadKeybindingsAtom = atom(null, async (_get, set) => {
  const stored = await window.store.read("keybindings.json");
  let bindings: KeyBinding[];
  if (Array.isArray(stored) && stored.length > 0) {
    // Merge in any new default bindings whose keys aren't already present
    const storedKeys = new Set(stored.map((kb: KeyBinding) => kb.key));
    const missing = DEFAULT_KEYBINDINGS.filter((kb) => !storedKeys.has(kb.key));
    bindings = [...stored, ...missing];
  } else {
    bindings = DEFAULT_KEYBINDINGS;
  }
  set(keybindingsBaseAtom, parseKeybindings(bindings));
});

// --- Command handler type ---

export type CommandHandler = (args?: any) => void;

// --- Default command handlers factory ---

export function createCommandHandlers(deps: {
  setCmd: (cmd: string) => void;
  submit: (cmd: string, setCmd: (cmd: string) => void) => Promise<void>;
  inputRef: React.RefObject<HTMLInputElement>;
  settingsRef: React.MutableRefObject<any>;
  openPalette: () => void;
  requestCloseTab: (tab: Tab) => void;
}): Record<string, CommandHandler> {
  const { setCmd, submit, inputRef, settingsRef, openPalette, requestCloseTab } = deps;
  const store = getDefaultStore();

  return {
    "editor.toggle": () => {
      store.set(toggleEditorAtom);
    },
    "editor.closeTab": () => {
      store.set(closeEditorAtom);
    },
    "editor.prevTab": () => {
      store.set(prevTabAtom);
    },
    "editor.nextTab": () => {
      store.set(nextTabAtom);
    },
    "sidebar.toggle": () => {
      store.set(toggleSidebarAtom);
    },
    "sidebar.nudgeWidth": () => {
      store.set(nudgeSidebarWidthAtom);
    },
    "search.toggle": () => {
      store.set(toggleSearchPanelAtom);
    },
    "input.focus": () => {
      openPalette();
      requestAnimationFrame(() => inputRef.current?.focus());
    },
    "panes.activate": () => {
      store.set(activatePaneOverlayAtom);
    },
    "workspaces.activate": () => {
      store.set(activateWorkspaceOverlayAtom);
    },
    "editor.openTerminal": () => {
      store.set(openTerminalAtom, settingsRef.current?.directory || "");
    },
    "app.restart": () => {
      window.lifecycle.relaunch();
    },
    "input.clear": () => {
      setCmd("");
    },
    "hints.activate": () => {
      store.set(activateHintsAtom);
    },
    "hints.bolt": () => {
      store.set(activateHintsAtom, ["bolt-node", "bolt", "bolt-card", "overlay"]);
    },
    "pinned.toggle": () => {
      store.set(togglePinnedCollapsedAtom);
    },
    "branch.openRemote": () => {
      void submit("open", setCmd);
    },
    "workspace.closeTab": () => {
      const norm = (t: any) =>
        typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t;
      const directory = settingsRef.current?.directory;
      if (!directory) return;
      const tabs = (settingsRef.current?.tabs || []).map(norm);
      const pinned = (settingsRef.current?.pinned || []).map(norm);
      const active = [...pinned, ...tabs].find((t: any) => t.path === directory);
      if (active) requestCloseTab(active);
    },
    "workspace.switchTab": (args?: { index: number }) => {
      if (args === undefined) return;
      const norm = (t: any) =>
        typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t;
      // ⌘1–9 number the unpinned tabs only, so the digits don't shift when pinned
      // is collapsed. Hidden tabs leave the strip, so they leave the numbering too.
      // A collapsed group's rows leave it the same way — same ordinal the panel
      // paints on the cards, so ⌘1 is always the top row you can see.
      const tabs = (settingsRef.current?.tabs || []).map(norm).filter((t: any) => !t.hidden);
      const pinnedPaths = new Set(
        (settingsRef.current?.pinned || []).map(norm).map((p: any) => p.path)
      );
      const visible = numberedRows(
        bucketByGroup(
          tabs.filter((t: any) => !pinnedPaths.has(t.path)),
          settingsRef.current?.groups || []
        ),
        store.get(collapsedGroupsAtom)
      );
      if (visible[args.index]) {
        void submit(`cd ${visible[args.index].path} --absolute`, setCmd);
      }
    },
    "group.toggle": (args?: { index: number }) => {
      if (args === undefined) return;
      // Headers are the `groups` names, not rows — every name draws one, empty
      // or not, so the digit doesn't move when a group loses its last tab.
      const name = settingsRef.current?.groups?.[args.index];
      if (name) store.set(toggleGroupCollapsedAtom, name);
    },
  };
}
