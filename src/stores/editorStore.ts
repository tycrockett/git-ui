import { atom, getDefaultStore } from "jotai";
import type { Atom, Getter, Setter } from "jotai";
import { atomFamily, selectAtom } from "jotai/utils";
import { loadKeybindingsAtom } from "../services/keybindings/keybindings";
import { settingsAtom } from "./directoryStore";
import { shellQuote } from "../services/ontology/prompt";
import { getTerminalBuffer, pendingScrollback, replayOnMount } from "../services/terminalBuffer";
import { getWebviewScroll, setWebviewScroll } from "../services/webviewScroll";
import { addToMruAtom } from "./mruStore";
import { termGraphsAtom, type TermGraph } from "./termGraphStore";
import { renameBoardMember } from "./boardStore";
import { gitStatusRefreshTriggerAtom } from "./gitStatusTriggerStore";
import {
  adjacentGroupIndex,
  adjacentTabIndex,
  equalWidths,
  isAvailable,
  maximizedWidths,
  MAXIMIZE_STEPS,
  nextMaximizeStep,
  type PaneAction,
} from "../services/panes/paneActions";

type EditorMode = "file" | "diff" | "terminal" | "settings" | "debug" | "image" | "changes" | "bolt" | "web" | "fleet" | "boltManager" | "transcripts" | "repoConfig" | "none";

type EditorState = {
  mode: EditorMode;
  visible: boolean;
  filePath: string;
  content: string;
  language: string;
  isDirty: boolean;
  diff: {
    original: string;
    modified: string;
    filePath: string;
    language: string;
  } | null;
};

export type Tab = {
  id: string;
  mode: EditorMode;
  filePath: string;
  content: string;
  language: string;
  isDirty: boolean;
  diff: { original: string; modified: string; filePath: string; language: string } | null;
  terminalSessionId?: string;
  terminalLabel?: string;
  terminalAgentResume?: AgentResume;
  terminalName?: string;
  url?: string;
  isVirtual?: boolean;
  externallyChanged?: boolean;
  externalContent?: string;
};

export type EditorGroup = {
  id: string;
  tabs: Tab[];
  activeIndex: number;
};

export type EditorColumns = {
  groups: EditorGroup[];
  activeGroupId: string;
};

const DEFAULT_STATE: EditorState = {
  mode: "none",
  visible: false,
  filePath: "",
  content: "",
  language: "plaintext",
  isDirty: false,
  diff: null,
};

const extensionToLanguage: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  json: "json",
  md: "markdown",
  css: "css",
  scss: "scss",
  less: "less",
  html: "html",
  xml: "xml",
  yaml: "yaml",
  yml: "yaml",
  py: "python",
  rb: "ruby",
  rs: "rust",
  go: "go",
  dart: "dart",
  java: "java",
  c: "c",
  cpp: "cpp",
  h: "c",
  hpp: "cpp",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  sql: "sql",
  graphql: "graphql",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  php: "php",
  cs: "csharp",
  lua: "lua",
  scala: "scala",
  ex: "elixir",
  exs: "elixir",
  m: "objective-c",
  proto: "proto",
  sol: "sol",
  tf: "hcl",
  svg: "xml",
  toml: "ini",
  env: "ini",
  gitignore: "ini",
  dockerfile: "dockerfile",
  makefile: "makefile",
};

const IMAGE_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "bmp", "ico", "webp", "svg", "avif", "tiff", "tif",
]);

export function isImageFile(filePath: string): boolean {
  const ext = filePath.split(".").pop()?.toLowerCase() || "";
  return IMAGE_EXTENSIONS.has(ext);
}

export function detectLanguage(filePath: string): string {
  const name = filePath.split("/").pop() || "";
  const lower = name.toLowerCase();
  if (lower === "dockerfile") return "dockerfile";
  if (lower === "makefile") return "makefile";
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return extensionToLanguage[ext] || "plaintext";
}

// --- Group helpers ---

let groupCounter = 0;
function createGroupId(): string {
  return `group-${++groupCounter}`;
}

function getActiveGroup(state: EditorColumns): EditorGroup | undefined {
  return state.groups.find((g) => g.id === state.activeGroupId);
}

export function updateGroup(
  state: EditorColumns,
  groupId: string,
  updater: (group: EditorGroup) => EditorGroup
): EditorColumns {
  return {
    ...state,
    groups: state.groups.map((g) => (g.id === groupId ? updater(g) : g)),
  };
}

function findTabById(state: EditorColumns, tabId: string): { groupId: string; tabIndex: number } | null {
  for (const group of state.groups) {
    const idx = group.tabs.findIndex((t) => t.id === tabId);
    if (idx !== -1) return { groupId: group.id, tabIndex: idx };
  }
  return null;
}

export function ensureGroup(state: EditorColumns, newColumn = false): { state: EditorColumns; groupId: string } {
  if (state.groups.length > 0 && state.activeGroupId) {
    if (!newColumn) return { state, groupId: state.activeGroupId };
    const id = createGroupId();
    const groups = [...state.groups];
    groups.splice(groups.findIndex((g) => g.id === state.activeGroupId) + 1, 0, { id, tabs: [], activeIndex: -1 });
    return { state: { groups, activeGroupId: id }, groupId: id };
  }
  const id = createGroupId();
  return {
    state: {
      groups: [{ id, tabs: [], activeIndex: -1 }],
      activeGroupId: id,
    },
    groupId: id,
  };
}

export const opensNewColumn = (get: Getter) => get(settingsAtom).openInNewColumn === true;

// Non-null while a go-to-definition search is in flight.
// Carries position info so the editor can show an inline spinner.
export const definitionLoadingAtom = atom<{
  filePath: string;
  line: number;
  column: number;
} | null>(null);

// True when the current definition lookup was triggered by an explicit user
// action (Cmd+click, F12), not by Monaco's Cmd-hover link preview.
export const definitionClickedAtom = atom(false);

// --- Main state atom ---

export const columnsStateAtom = atom<EditorColumns>({
  groups: [],
  activeGroupId: "",
});

// The workspace path that columnsStateAtom currently holds. Tracked apart from
// settingsAtom.directory because the directory pointer advances one render
// before the columns are swapped on a workspace switch; keying terminal grouping
// off this keeps the outgoing dir's terminals from being attributed to the
// incoming dir mid-switch.
export const liveColumnsDirAtom = atom<string>("");

// Not a path: switchWorkspaceAtom keys columnsStateAtom by any string, so a workspace can have no directory.
export const FLEET_DIR = "fleet://";

// --- Derived atoms ---

// columnsStateAtom gets a new groups array on every keystroke and tab switch; keep the old value when the result is unchanged so subscribers skip the render.
const sameJson = <T,>(a: Atom<T>) => selectAtom(a, (v) => v, (x, y) => JSON.stringify(x) === JSON.stringify(y));

export const activeGroupAtom = atom((get) => {
  const state = get(columnsStateAtom);
  return getActiveGroup(state) || null;
});

// The chip-backed tab the editor currently shows, as {dir, tab id} — the sidebar
// draws its single selection dot on that chip. `dir` resolves the same way the
// grouping atoms below do, or the dot hunts in the wrong card mid-switch.
// Every mode except the Monaco ones has a chip, so the guard lists what doesn't.
export const activeChipAtom = sameJson(atom((get) => {
  const group = get(activeGroupAtom);
  const tab = group?.tabs[group.activeIndex];
  if (!tab || tab.mode === "file" || tab.mode === "diff" || tab.mode === "none") return null;
  return { dir: get(liveColumnsDirAtom) || get(settingsAtom).directory, id: tab.id };
}));

export const editorVisibleAtom = atom((get) => {
  const state = get(columnsStateAtom);
  return state.groups.length > 0 && state.groups.some((g) => g.tabs.length > 0);
});

export const editorStateAtom = selectAtom(
  atom<EditorState>((get) => {
    const group = get(activeGroupAtom);
    if (!group || group.activeIndex < 0 || group.activeIndex >= group.tabs.length)
      return DEFAULT_STATE;
    const tab = group.tabs[group.activeIndex];
    return {
      mode: tab.mode,
      visible: true,
      filePath: tab.filePath,
      content: tab.content,
      language: tab.language,
      isDirty: tab.isDirty,
      diff: tab.diff,
    };
  }),
  (v) => v,
  (a, b) => (Object.keys(a) as (keyof EditorState)[]).every((k) => a[k] === b[k])
);

// --- Action atoms ---

export const setActiveGroupAtom = atom(null, (get, set, groupId: string) => {
  const state = get(columnsStateAtom);
  if (state.groups.some((g) => g.id === groupId)) {
    set(columnsStateAtom, { ...state, activeGroupId: groupId });
  }
});

// `background` opens the tab without switching to it -- the file is there when you
// want it and whatever you were reading stays on screen.
export const openFileAtom = atom(
  null,
  async (get, set, payload: string | { filePath: string; background?: boolean }) => {
    const filePath = typeof payload === "string" ? payload : payload.filePath;
    const background = typeof payload === "string" ? false : !!payload.background;
    // A group that has nothing in it yet has activeIndex -1, and leaving it there
    // would show an empty pane rather than the tab just added.
    const landing = (g: { tabs: unknown[]; activeIndex: number }) =>
      background && g.tabs.length > 0 ? g.activeIndex : g.tabs.length;
    const state = get(columnsStateAtom);

    // Check all groups for existing tab
    for (const group of state.groups) {
      const existingIndex = group.tabs.findIndex((t) => t.id === filePath);
      if (existingIndex !== -1) {
        if (!background) {
          set(columnsStateAtom, {
            ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: existingIndex })),
            activeGroupId: group.id,
          });
        }
        set(addToMruAtom, filePath);
        return;
      }
    }

    // Image files get a special tab mode
    if (isImageFile(filePath)) {
      const newTab: Tab = {
        id: filePath,
        mode: "image",
        filePath,
        content: filePath,
        language: "",
        isDirty: false,
        diff: null,
      };
      const { state: ensured, groupId } = ensureGroup(state, opensNewColumn(get));
      set(
        columnsStateAtom,
        { ...updateGroup(ensured, groupId, (g) => ({
          ...g,
          tabs: [...g.tabs, newTab],
          activeIndex: landing(g),
        })), activeGroupId: background && state.activeGroupId ? state.activeGroupId : groupId }
      );
      set(addToMruAtom, filePath);
      return;
    }

    const content = await window.file.read(filePath);
    const language = detectLanguage(filePath);
    const newTab: Tab = {
      id: filePath,
      mode: "file",
      filePath,
      content,
      language,
      isDirty: false,
      diff: null,
    };

    const { state: ensured, groupId } = ensureGroup(get(columnsStateAtom), opensNewColumn(get));
    set(
      columnsStateAtom,
      { ...updateGroup(ensured, groupId, (g) => ({
        ...g,
        tabs: [...g.tabs, newTab],
        activeIndex: landing(g),
      })), activeGroupId: background && state.activeGroupId ? state.activeGroupId : groupId }
    );
    set(addToMruAtom, filePath);
  },
);

export const openContentTabAtom = atom(
  null,
  (get, set, payload: { id: string; content: string; language: string; label?: string }) => {
    const state = get(columnsStateAtom);

    // Check all groups for existing tab with same id
    for (const group of state.groups) {
      const existingIndex = group.tabs.findIndex((t) => t.id === payload.id);
      if (existingIndex !== -1) {
        // Update content in place and focus
        set(columnsStateAtom, {
          ...updateGroup(state, group.id, (g) => ({
            ...g,
            tabs: g.tabs.map((t, i) =>
              i === existingIndex ? { ...t, content: payload.content } : t
            ),
            activeIndex: existingIndex,
          })),
          activeGroupId: group.id,
        });
        return;
      }
    }

    const newTab: Tab = {
      id: payload.id,
      mode: "file",
      filePath: payload.label || payload.id,
      content: payload.content,
      language: payload.language,
      isDirty: false,
      diff: null,
      isVirtual: true,
    };

    const { state: ensured, groupId } = ensureGroup(state, opensNewColumn(get));
    set(
      columnsStateAtom,
      updateGroup(ensured, groupId, (g) => ({
        ...g,
        tabs: [...g.tabs, newTab],
        activeIndex: g.tabs.length,
      }))
    );
  }
);

export const openDiffAtom = atom(
  null,
  (get, set, payload: { original: string; modified: string; filePath: string }) => {
    const state = get(columnsStateAtom);
    const id = `diff:${payload.filePath}`;

    // Check all groups for existing tab
    for (const group of state.groups) {
      const existingIndex = group.tabs.findIndex((t) => t.id === id);
      if (existingIndex !== -1) {
        set(columnsStateAtom, {
          ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: existingIndex })),
          activeGroupId: group.id,
        });
        return;
      }
    }

    const language = detectLanguage(payload.filePath);
    const newTab: Tab = {
      id,
      mode: "diff",
      filePath: payload.filePath,
      content: "",
      language,
      isDirty: false,
      diff: {
        original: payload.original,
        modified: payload.modified,
        filePath: payload.filePath,
        language,
      },
    };

    const { state: ensured, groupId } = ensureGroup(state, opensNewColumn(get));
    set(
      columnsStateAtom,
      updateGroup(ensured, groupId, (g) => ({
        ...g,
        tabs: [...g.tabs, newTab],
        activeIndex: g.tabs.length,
      }))
    );
  }
);

export const openWebAtom = atom(null, (get, set, url: string) => {
  const state = get(columnsStateAtom);
  // Blank tabs can't share the url-keyed dedupe id, or a second `web` would
  // refocus the first blank tab wherever it has since navigated to.
  const id = url ? `web:${url}` : `web:new:${Date.now()}`;

  for (const group of state.groups) {
    const existingIndex = group.tabs.findIndex((t) => t.id === id);
    if (existingIndex !== -1) {
      set(columnsStateAtom, {
        ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: existingIndex })),
        activeGroupId: group.id,
      });
      return;
    }
  }

  const newTab: Tab = {
    id,
    mode: "web",
    filePath: url,
    url,
    content: "",
    language: "plaintext",
    isDirty: false,
    diff: null,
  };

  const { state: ensured, groupId } = ensureGroup(state, opensNewColumn(get));
  set(
    columnsStateAtom,
    updateGroup(ensured, groupId, (g) => ({
      ...g,
      tabs: [...g.tabs, newTab],
      activeIndex: g.tabs.length,
    }))
  );
});

// The tab id stays pinned to the URL it was opened with (that's the dedupe key);
// only `url` follows the guest, so a workspace switch reopens where you were
// rather than back at the compare page.
export const updateTabUrlAtom = atom(null, (get, set, payload: { id: string; url: string }) => {
  const state = get(columnsStateAtom);
  const group = state.groups.find((g) => g.tabs.some((t) => t.id === payload.id));
  if (!group) return;
  // GitHub fires did-navigate-in-page constantly; without this every hash change
  // rewrites the columns atom and re-renders the whole editor tree.
  if (group.tabs.find((t) => t.id === payload.id)?.url === payload.url) return;
  set(
    columnsStateAtom,
    updateGroup(state, group.id, (g) => ({
      ...g,
      tabs: g.tabs.map((t) =>
        t.id === payload.id ? { ...t, url: payload.url, filePath: payload.url } : t
      ),
    }))
  );
});

function withTerminalTab(state: EditorColumns, sessionId: string, cwd: string, newColumn = false): EditorColumns {
  const newTab: Tab = {
    id: `terminal:${sessionId}`,
    mode: "terminal",
    filePath: cwd,
    content: "",
    language: "",
    isDirty: false,
    diff: null,
    terminalSessionId: sessionId,
  };
  const { state: ensured, groupId } = ensureGroup(state, newColumn);
  return updateGroup(ensured, groupId, (g) => ({
    ...g,
    tabs: [...g.tabs, newTab],
    activeIndex: g.tabs.length,
  }));
}

export const openTerminalAtom = atom(null, async (get, set, cwd: string): Promise<string> => {
  const { sessionId } = await window.pty.spawn(cwd);
  set(columnsStateAtom, withTerminalTab(get(columnsStateAtom), sessionId, cwd, opensNewColumn(get)));
  return sessionId;
});

// Unlike openTerminalAtom, the terminal lands in `dir`'s own workspace even when that
// workspace isn't the one on screen, and the user stays where they are.
export const openWorkspaceTerminalAtom = atom(null, async (get, set, dir: string): Promise<string> => {
  const { sessionId } = await window.pty.spawn(dir);
  if (dir === (get(liveColumnsDirAtom) || get(settingsAtom).directory)) {
    set(columnsStateAtom, withTerminalTab(get(columnsStateAtom), sessionId, dir, opensNewColumn(get)));
    return sessionId;
  }
  replayOnMount.add(sessionId);
  const workspaces = get(workspacesAtom);
  const saved = workspaces[dir] || { groups: [], activeGroupId: "" };
  set(workspacesAtom, { ...workspaces, [dir]: withTerminalTab(saved, sessionId, dir) });
  return sessionId;
});

export const attachExistingTerminalAtom = atom(
  null,
  async (get, set, payload: { sessionId: string; cwd: string }): Promise<string | null> => {
    const state = get(columnsStateAtom);
    for (const group of state.groups) {
      const existingIndex = group.tabs.findIndex((t) => t.terminalSessionId === payload.sessionId);
      if (existingIndex !== -1) {
        set(columnsStateAtom, {
          ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: existingIndex })),
          activeGroupId: group.id,
        });
        return payload.sessionId;
      }
    }

    let replay: string | undefined;
    try {
      const result = await window.pty.attach(payload.sessionId);
      replay = result?.replay;
    } catch {
      return null;
    }

    if (replay) {
      pendingScrollback.set(payload.sessionId, replay);
    }

    const newTab: Tab = {
      id: `terminal:${payload.sessionId}`,
      mode: "terminal",
      filePath: payload.cwd,
      content: "",
      language: "",
      isDirty: false,
      diff: null,
      terminalSessionId: payload.sessionId,
    };

    const { state: ensured, groupId } = ensureGroup(get(columnsStateAtom), opensNewColumn(get));
    set(
      columnsStateAtom,
      updateGroup(ensured, groupId, (g) => ({
        ...g,
        tabs: [...g.tabs, newTab],
        activeIndex: g.tabs.length,
      }))
    );
    return payload.sessionId;
  }
);

export const openSettingsAtom = atom(null, (get, set) => {
  const state = get(columnsStateAtom);
  const settingsId = "settings:code";

  // Check all groups for existing settings tab
  for (const group of state.groups) {
    const existingIndex = group.tabs.findIndex((t) => t.id === settingsId);
    if (existingIndex !== -1) {
      set(columnsStateAtom, {
        ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: existingIndex })),
        activeGroupId: group.id,
      });
      return;
    }
  }

  const newTab: Tab = {
    id: settingsId,
    mode: "settings",
    filePath: "",
    content: "",
    language: "",
    isDirty: false,
    diff: null,
  };

  const { state: ensured, groupId } = ensureGroup(state, opensNewColumn(get));
  set(
    columnsStateAtom,
    updateGroup(ensured, groupId, (g) => ({
      ...g,
      tabs: [...g.tabs, newTab],
      activeIndex: g.tabs.length,
    }))
  );
});

export const openDebugAtom = atom(null, (get, set) => {
  const state = get(columnsStateAtom);
  const debugId = "debug:panel";

  // Check all groups for existing debug tab
  for (const group of state.groups) {
    const existingIndex = group.tabs.findIndex((t) => t.id === debugId);
    if (existingIndex !== -1) {
      set(columnsStateAtom, {
        ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: existingIndex })),
        activeGroupId: group.id,
      });
      return;
    }
  }

  const newTab: Tab = {
    id: debugId,
    mode: "debug",
    filePath: "",
    content: "",
    language: "",
    isDirty: false,
    diff: null,
  };

  const { state: ensured, groupId } = ensureGroup(state, opensNewColumn(get));
  set(
    columnsStateAtom,
    updateGroup(ensured, groupId, (g) => ({
      ...g,
      tabs: [...g.tabs, newTab],
      activeIndex: g.tabs.length,
    }))
  );
});

export const openRepoConfigAtom = atom(null, (get, set) => {
  const state = get(columnsStateAtom);
  const id = "repoConfig";

  for (const group of state.groups) {
    const existingIndex = group.tabs.findIndex((t) => t.id === id);
    if (existingIndex !== -1) {
      set(columnsStateAtom, {
        ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: existingIndex })),
        activeGroupId: group.id,
      });
      return;
    }
  }

  const newTab: Tab = {
    id,
    mode: "repoConfig",
    filePath: "",
    content: "",
    language: "",
    isDirty: false,
    diff: null,
  };

  const { state: ensured, groupId } = ensureGroup(state, opensNewColumn(get));
  set(
    columnsStateAtom,
    updateGroup(ensured, groupId, (g) => ({
      ...g,
      tabs: [...g.tabs, newTab],
      activeIndex: g.tabs.length,
    }))
  );
});

export const openChangesAtom = atom(null, (get, set) => {
  const state = get(columnsStateAtom);
  const changesId = PANEL_IDS.changes;

  // Check all groups for existing changes tab
  for (const group of state.groups) {
    const existingIndex = group.tabs.findIndex((t) => t.id === changesId);
    if (existingIndex !== -1) {
      set(columnsStateAtom, {
        ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: existingIndex })),
        activeGroupId: group.id,
      });
      return;
    }
  }

  const newTab: Tab = {
    id: changesId,
    mode: "changes",
    filePath: "",
    content: "",
    language: "",
    isDirty: false,
    diff: null,
  };

  const { state: ensured, groupId } = ensureGroup(state, opensNewColumn(get));
  set(
    columnsStateAtom,
    updateGroup(ensured, groupId, (g) => ({
      ...g,
      tabs: [...g.tabs, newTab],
      activeIndex: g.tabs.length,
    }))
  );
});

// The ids session restore rebuilds these panels under, so a restored tab is the
// same tab the open actions find.
const PANEL_IDS = { bolt: "bolt:panel", changes: "changes:panel" } as const;

// Returns true when it created the tab, false when it revealed an existing one.
export const openBoltAtom = atom(null, (get, set) => {
  const state = get(columnsStateAtom);
  const boltId = PANEL_IDS.bolt;

  for (const group of state.groups) {
    const existingIndex = group.tabs.findIndex((t) => t.id === boltId);
    if (existingIndex !== -1) {
      set(columnsStateAtom, {
        ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: existingIndex })),
        activeGroupId: group.id,
      });
      return false;
    }
  }

  const newTab: Tab = {
    id: boltId,
    mode: "bolt",
    filePath: "",
    content: "",
    language: "",
    isDirty: false,
    diff: null,
  };

  const { state: ensured, groupId } = ensureGroup(state, opensNewColumn(get));
  set(
    columnsStateAtom,
    updateGroup(ensured, groupId, (g) => ({
      ...g,
      tabs: [...g.tabs, newTab],
      activeIndex: g.tabs.length,
    }))
  );
  return true;
});

export const switchTabAtom = atom(null, (get, set, index: number) => {
  const state = get(columnsStateAtom);
  const group = getActiveGroup(state);
  if (!group) return;
  if (index >= 0 && index < group.tabs.length) {
    set(columnsStateAtom, updateGroup(state, group.id, (g) => ({ ...g, activeIndex: index })));
  }
});

export const prevTabAtom = atom(null, (get, set) => {
  const state = get(columnsStateAtom);
  const group = getActiveGroup(state);
  if (!group || state.groups.length === 0) return;
  if (group.activeIndex > 0) {
    set(columnsStateAtom, updateGroup(state, group.id, (g) => ({ ...g, activeIndex: g.activeIndex - 1 })));
  } else {
    const groupIdx = state.groups.findIndex((g) => g.id === group.id);
    const prevIdx = (groupIdx - 1 + state.groups.length) % state.groups.length;
    const prevGroup = state.groups[prevIdx];
    set(columnsStateAtom, {
      ...updateGroup(state, prevGroup.id, (g) => ({ ...g, activeIndex: g.tabs.length - 1 })),
      activeGroupId: prevGroup.id,
    });
  }
});

export const nextTabAtom = atom(null, (get, set) => {
  const state = get(columnsStateAtom);
  const group = getActiveGroup(state);
  if (!group || state.groups.length === 0) return;
  console.log("[nextTab]", {
    groups: state.groups.length,
    activeGroupId: state.activeGroupId,
    activeIndex: group.activeIndex,
    tabsLen: group.tabs.length,
    atLastTab: group.activeIndex >= group.tabs.length - 1,
  });
  if (group.activeIndex < group.tabs.length - 1) {
    set(columnsStateAtom, updateGroup(state, group.id, (g) => ({ ...g, activeIndex: g.activeIndex + 1 })));
  } else {
    const groupIdx = state.groups.findIndex((g) => g.id === group.id);
    const nextIdx = (groupIdx + 1) % state.groups.length;
    const nextGroup = state.groups[nextIdx];
    console.log("[nextTab] CROSS-GROUP", { fromGroup: group.id, toGroup: nextGroup.id, nextIdx });
    set(columnsStateAtom, {
      ...updateGroup(state, nextGroup.id, (g) => ({ ...g, activeIndex: 0 })),
      activeGroupId: nextGroup.id,
    });
  }
});

export const closeTabAtom = atom(null, (get, set, index: number) => {
  const state = get(columnsStateAtom);
  const group = getActiveGroup(state);
  if (!group) return;
  if (index < 0 || index >= group.tabs.length) return;

  const tab = group.tabs[index];
  if (tab.mode === "terminal" && tab.terminalSessionId) {
    window.pty.kill(tab.terminalSessionId);
  }

  const newTabs = group.tabs.filter((_, i) => i !== index);

  if (newTabs.length === 0) {
    // Remove the group entirely
    const newGroups = state.groups.filter((g) => g.id !== group.id);
    if (newGroups.length === 0) {
      set(columnsStateAtom, { groups: [], activeGroupId: "" });
    } else {
      const oldIndex = state.groups.findIndex((g) => g.id === group.id);
      const newActiveIndex = oldIndex > 0 ? oldIndex - 1 : 0;
      set(columnsStateAtom, {
        groups: newGroups,
        activeGroupId: newGroups[newActiveIndex].id,
      });
    }
  } else {
    let newActive: number;
    if (group.activeIndex === index) {
      newActive = index > 0 ? index - 1 : 0;
    } else if (group.activeIndex > index) {
      newActive = group.activeIndex - 1;
    } else {
      newActive = group.activeIndex;
    }
    set(
      columnsStateAtom,
      updateGroup(state, group.id, () => ({
        ...group,
        tabs: newTabs,
        activeIndex: newActive,
      }))
    );
  }
});

export const closeEditorAtom = atom(null, (get, set) => {
  const group = get(activeGroupAtom);
  if (group && group.activeIndex >= 0 && group.activeIndex < group.tabs.length) {
    set(closeTabAtom, group.activeIndex);
  }
});

export const updateContentAtom = atom(null, (get, set, payload: { tabId: string; content: string }) => {
  const { tabId, content } = payload;
  const state = get(columnsStateAtom);
  const found = findTabById(state, tabId);
  if (!found) return;
  const { groupId, tabIndex } = found;
  const group = state.groups.find((g) => g.id === groupId)!;
  if (group.tabs[tabIndex].content === content) return;
  set(
    columnsStateAtom,
    updateGroup(state, groupId, (g) => ({
      ...g,
      tabs: g.tabs.map((tab, i) =>
        i === tabIndex ? { ...tab, content, isDirty: true } : tab
      ),
    }))
  );
});

export const saveFileAtom = atom(null, async (get, set, arg?: string | { tabId?: string; skipStatusRefresh?: boolean }) => {
  const tabId = typeof arg === "string" ? arg : arg?.tabId;
  const skipStatusRefresh = typeof arg === "object" && arg?.skipStatusRefresh === true;
  const state = get(columnsStateAtom);

  let tab: Tab;
  let targetTabId: string;

  if (tabId) {
    const found = findTabById(state, tabId);
    if (!found) return;
    tab = state.groups.find((g) => g.id === found.groupId)!.tabs[found.tabIndex];
  } else {
    const group = getActiveGroup(state);
    if (!group || group.activeIndex < 0 || group.activeIndex >= group.tabs.length) return;
    tab = group.tabs[group.activeIndex];
  }
  targetTabId = tab.id;

  if (tab.mode !== "file" || !tab.filePath || tab.isVirtual) return;

  let contentToSave = tab.content;
  const settings = get(settingsAtom);
  const langSettings = settings.languages?.[tab.language];
  const shouldFormat = langSettings?.formatOnSave !== undefined
    ? langSettings.formatOnSave
    : settings.formatOnSave !== false;
  if (shouldFormat) {
    const result = await window.format.prettier(
      tab.filePath, tab.content,
      settings.directory, tab.language,
      langSettings ? { tabSize: langSettings.tabSize, insertSpaces: langSettings.insertSpaces } : undefined
    );
    if (result.success && result.formatted !== undefined) {
      contentToSave = result.formatted;
    }
  }

  await window.file.write(tab.filePath, contentToSave);

  // Re-find the tab by ID after async operations (active group may have changed)
  const freshState = get(columnsStateAtom);
  const freshFound = findTabById(freshState, targetTabId);
  if (!freshFound) return;
  set(
    columnsStateAtom,
    updateGroup(freshState, freshFound.groupId, (g) => ({
      ...g,
      tabs: g.tabs.map((t, i) => (i === freshFound.tabIndex ? { ...t, content: contentToSave, isDirty: false, externallyChanged: false, externalContent: undefined } : t)),
    }))
  );

  if (tab.filePath.endsWith("keybindings.json")) {
    getDefaultStore().set(loadKeybindingsAtom);
  }

  if (!skipStatusRefresh) {
    set(gitStatusRefreshTriggerAtom, (prev: number) => prev + 1);
  }

  return contentToSave;
});

// Save every dirty file tab across all groups. Returns a map of
// tabId → formatted content so callers (e.g. the focused Monaco editor) can
// sync their model proactively and avoid a flash.
export const saveAllDirtyAtom = atom(null, async (get, set) => {
  const state = get(columnsStateAtom);
  const dirtyTabIds: string[] = [];
  for (const group of state.groups) {
    for (const tab of group.tabs) {
      if (tab.isDirty && tab.mode === "file" && tab.filePath && !tab.isVirtual) {
        dirtyTabIds.push(tab.id);
      }
    }
  }

  const results = await Promise.all(
    dirtyTabIds.map(async (id) => {
      const formatted = await set(saveFileAtom, { tabId: id, skipStatusRefresh: true });
      return [id, formatted] as const;
    })
  );

  const map = new Map<string, string | undefined>();
  for (const [id, formatted] of results) {
    map.set(id, formatted);
  }

  if (dirtyTabIds.length > 0) {
    set(gitStatusRefreshTriggerAtom, (prev: number) => prev + 1);
  }
  return map;
});

export const toggleEditorAtom = atom(null, (get, set) => {
  const state = get(columnsStateAtom);
  if (state.groups.length > 0) {
    state.groups.forEach((group) => {
      group.tabs.forEach((tab) => {
        if (tab.mode === "terminal" && tab.terminalSessionId) {
          window.pty.kill(tab.terminalSessionId);
        }
      });
    });
    set(columnsStateAtom, { groups: [], activeGroupId: "" });
  }
});

function splitActiveTab(get: Getter, set: Setter, offset: 0 | 1) {
  const state = get(columnsStateAtom);
  const group = getActiveGroup(state);
  if (!group || group.tabs.length <= 1) return;
  if (group.activeIndex < 0 || group.activeIndex >= group.tabs.length) return;

  const tab = group.tabs[group.activeIndex];
  const remainingTabs = group.tabs.filter((_, i) => i !== group.activeIndex);
  const newActiveIndex = group.activeIndex > 0 ? group.activeIndex - 1 : 0;

  const newId = createGroupId();
  const groupIdx = state.groups.findIndex((g) => g.id === group.id);
  const newGroups = [...state.groups];
  // Update the current group (remove the tab)
  newGroups[groupIdx] = { ...group, tabs: remainingTabs, activeIndex: newActiveIndex };
  // offset 0 puts the new group before the source, 1 after it
  newGroups.splice(groupIdx + offset, 0, { id: newId, tabs: [tab], activeIndex: 0 });

  set(columnsStateAtom, { groups: newGroups, activeGroupId: newId });

  // If any resulting group contains a terminal, apply defaultWidth as a pixel width (stored as negative)
  const settings = get(settingsAtom);
  const defaultWidth = (settings.defaultWidth as number) || 0;
  if (defaultWidth > 0) {
    const currentWidths = get(columnWidthsAtom);
    const terminalGroupIds = new Set(
      newGroups.filter(g => g.tabs.some(t => t.mode === "terminal")).map(g => g.id)
    );
    if (terminalGroupIds.size > 0) {
      const newWidths: Record<string, number> = {};
      for (const g of newGroups) {
        newWidths[g.id] = terminalGroupIds.has(g.id) ? -defaultWidth : (currentWidths[g.id] || 1);
      }
      set(columnWidthsAtom, newWidths);
    }
  }
}

export const rotateSplitsAtom = atom(null, (get, set) => {
  const state = get(columnsStateAtom);
  if (state.groups.length <= 1) return;

  // Rotate groups: each group shifts one position to the right,
  // the last group wraps to the first position
  const last = state.groups[state.groups.length - 1];
  const rotated = [last, ...state.groups.slice(0, -1)];

  set(columnsStateAtom, { groups: rotated, activeGroupId: state.activeGroupId });
});

export const reorderTabAtom = atom(
  null,
  (get, set, payload: { groupId: string; fromIndex: number; toIndex: number }) => {
    const { groupId, fromIndex, toIndex } = payload;
    if (fromIndex === toIndex) return;
    const state = get(columnsStateAtom);
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) return;
    if (fromIndex < 0 || fromIndex >= group.tabs.length) return;
    if (toIndex < 0 || toIndex >= group.tabs.length) return;

    const tabs = [...group.tabs];
    const [moved] = tabs.splice(fromIndex, 1);
    tabs.splice(toIndex, 0, moved);

    // Update activeIndex to follow the active tab
    let newActive = group.activeIndex;
    if (group.activeIndex === fromIndex) {
      newActive = toIndex;
    } else if (fromIndex < group.activeIndex && toIndex >= group.activeIndex) {
      newActive = group.activeIndex - 1;
    } else if (fromIndex > group.activeIndex && toIndex <= group.activeIndex) {
      newActive = group.activeIndex + 1;
    }

    set(columnsStateAtom, updateGroup(state, groupId, () => ({ ...group, tabs, activeIndex: newActive })));
  }
);

export const moveTabToGroupAtom = atom(
  null,
  (get, set, payload: { fromGroupId: string; tabIndex: number; toGroupId: string; insertIndex?: number }) => {
    const { fromGroupId, tabIndex, toGroupId, insertIndex } = payload;
    if (fromGroupId === toGroupId) return;
    const state = get(columnsStateAtom);
    const srcGroup = state.groups.find((g) => g.id === fromGroupId);
    const dstGroup = state.groups.find((g) => g.id === toGroupId);
    if (!srcGroup || !dstGroup) return;
    if (tabIndex < 0 || tabIndex >= srcGroup.tabs.length) return;

    const tab = srcGroup.tabs[tabIndex];
    const srcTabs = srcGroup.tabs.filter((_, i) => i !== tabIndex);

    // Build new destination group with optional insertion index
    const dstTabs = [...dstGroup.tabs];
    const idx = insertIndex !== undefined ? Math.min(insertIndex, dstTabs.length) : dstTabs.length;
    dstTabs.splice(idx, 0, tab);
    const newDst: EditorGroup = {
      ...dstGroup,
      tabs: dstTabs,
      activeIndex: idx,
    };

    if (srcTabs.length === 0) {
      // Source group is now empty — remove it, keep destination
      const newGroups = state.groups
        .filter((g) => g.id !== fromGroupId)
        .map((g) => (g.id === toGroupId ? newDst : g));
      set(columnsStateAtom, { groups: newGroups, activeGroupId: toGroupId });
    } else {
      const newSrcActive =
        srcGroup.activeIndex >= srcTabs.length
          ? srcTabs.length - 1
          : srcGroup.activeIndex > tabIndex
            ? srcGroup.activeIndex - 1
            : srcGroup.activeIndex;
      const newSrc: EditorGroup = { ...srcGroup, tabs: srcTabs, activeIndex: newSrcActive };
      const newGroups = state.groups.map((g) =>
        g.id === fromGroupId ? newSrc : g.id === toGroupId ? newDst : g
      );
      set(columnsStateAtom, { groups: newGroups, activeGroupId: toGroupId });
    }
  }
);

export const splitWithTabAtom = atom(
  null,
  (get, set, payload: { fromGroupId: string; tabIndex: number }) => {
    const { fromGroupId, tabIndex } = payload;
    const state = get(columnsStateAtom);
    const group = state.groups.find((g) => g.id === fromGroupId);
    if (!group) return;
    if (tabIndex < 0 || tabIndex >= group.tabs.length) return;
    if (group.tabs.length <= 1 && state.groups.length <= 1) return; // Don't split the only tab in the only group

    const tab = group.tabs[tabIndex];
    const remainingTabs = group.tabs.filter((_, i) => i !== tabIndex);
    const newActiveIndex = group.activeIndex >= remainingTabs.length
      ? remainingTabs.length - 1
      : group.activeIndex > tabIndex
        ? group.activeIndex - 1
        : group.activeIndex;

    const newId = createGroupId();
    const groupIdx = state.groups.findIndex((g) => g.id === fromGroupId);

    if (remainingTabs.length === 0) {
      // Source group is now empty — remove it, place new group at same position
      const newGroups = [...state.groups];
      newGroups[groupIdx] = { id: newId, tabs: [tab], activeIndex: 0 };
      set(columnsStateAtom, { groups: newGroups, activeGroupId: newId });
    } else {
      const newGroups = [...state.groups];
      newGroups[groupIdx] = { ...group, tabs: remainingTabs, activeIndex: newActiveIndex };
      newGroups.splice(groupIdx + 1, 0, { id: newId, tabs: [tab], activeIndex: 0 });
      set(columnsStateAtom, { groups: newGroups, activeGroupId: newId });
    }

    // If any resulting group contains a terminal, apply defaultWidth as a pixel width (stored as negative)
    const finalState = get(columnsStateAtom);
    const settings = get(settingsAtom);
    const defaultWidth = (settings.defaultWidth as number) || 0;
    if (defaultWidth > 0) {
      const currentWidths = get(columnWidthsAtom);
      const terminalGroupIds = new Set(
        finalState.groups.filter(g => g.tabs.some(t => t.mode === "terminal")).map(g => g.id)
      );
      if (terminalGroupIds.size > 0) {
        const newWidths: Record<string, number> = {};
        for (const g of finalState.groups) {
          newWidths[g.id] = terminalGroupIds.has(g.id) ? -defaultWidth : (currentWidths[g.id] || 1);
        }
        set(columnWidthsAtom, newWidths);
      }
    }
  }
);

// --- Workspace persistence (per-directory editor state) ---

export const columnWidthsAtom = atom<Record<string, number>>({});

// Snapshot of the widths the width cycle replaced, keyed by the group set it was taken from
// so a split or close in between can never restore ids that no longer exist.
let maximizeSnapshot: { ids: string; widths: Record<string, number>; step: number } | null = null;

export const paneActionAtom = atom(null, (get, set, action: PaneAction) => {
  const state = get(columnsStateAtom);
  if (!isAvailable(state, action)) return;
  const group = getActiveGroup(state)!;

  switch (action) {
    case "split-left":
      splitActiveTab(get, set, 0);
      return;
    case "split-right":
      splitActiveTab(get, set, 1);
      return;
    case "move-left":
    case "move-right": {
      const to = state.groups[adjacentGroupIndex(state, action === "move-left" ? -1 : 1)];
      set(moveTabToGroupAtom, { fromGroupId: group.id, tabIndex: group.activeIndex, toGroupId: to.id });
      return;
    }
    case "focus-left":
    case "focus-right": {
      const to = state.groups[adjacentGroupIndex(state, action === "focus-left" ? -1 : 1)];
      set(setActiveGroupAtom, to.id);
      return;
    }
    case "reorder-left":
    case "reorder-right": {
      const toIndex = adjacentTabIndex(state, action === "reorder-left" ? -1 : 1);
      set(reorderTabAtom, { groupId: group.id, fromIndex: group.activeIndex, toIndex });
      return;
    }
    case "rotate":
      set(rotateSplitsAtom);
      return;
    case "equalize":
      maximizeSnapshot = null;
      set(columnWidthsAtom, equalWidths(state));
      return;
    case "maximize": {
      const ids = state.groups.map((g) => g.id).join(",");
      const snapshot = maximizeSnapshot?.ids === ids ? maximizeSnapshot : null;
      const step = nextMaximizeStep(snapshot ? snapshot.step : null);
      if (step === null) {
        set(columnWidthsAtom, snapshot!.widths);
        maximizeSnapshot = null;
      } else {
        // Carry the original widths forward — re-snapshotting mid-cycle would make restore a no-op.
        maximizeSnapshot = { ids, widths: snapshot ? snapshot.widths : get(columnWidthsAtom), step };
        set(columnWidthsAtom, maximizedWidths(state, MAXIMIZE_STEPS[step]));
      }
      return;
    }
  }
});

export const workspacesAtom = atom<Record<string, EditorColumns>>({});
const workspaceWidthsAtom = atom<Record<string, Record<string, number>>>({});

// Directories that still hold open files/terminals but have no tab in the header
// and aren't the active directory — i.e. their editor state is currently
// unreachable. Surfaced by the header so the user can re-open them.
export const orphanedWorkspacesAtom = atom((get) => {
  const settings = get(settingsAtom);
  const activeDir = settings.directory;
  const allTabs = [...(settings.tabs || []), ...(settings.pinned || [])];
  // Pinned dirs are reachable via the pin toggle, so they aren't orphans either.
  const tabPaths = new Set(
    allTabs.map((t: any) => (typeof t === "string" ? t : t.path))
  );
  const workspaces = get(workspacesAtom);
  const countFor = (path: string) =>
    (workspaces[path]?.groups || []).reduce((n, g) => n + g.tabs.length, 0);

  const orphans: { path: string; name: string; count: number }[] = [];
  for (const [path, columns] of Object.entries(workspaces)) {
    if (path === activeDir || tabPaths.has(path)) continue;
    const count = columns.groups.reduce((n, g) => n + g.tabs.length, 0);
    if (count === 0) continue;
    orphans.push({ path, name: path.split("/").pop() || path, count });
  }
  // Explicitly hidden tabs surface here too — even with no open editor state —
  // so a hidden tab is always restorable. They live in tabs/pinned, so the loop
  // above already skipped them via tabPaths. A group's home is hidden too, but its
  // group draws it, so it is not unreachable.
  const seen = new Set(orphans.map((o) => o.path));
  const groups: string[] = settings.groups || [];
  for (const t of allTabs) {
    if (typeof t === "string" || !t.hidden || t.path === activeDir || seen.has(t.path)) continue;
    if (t.home && t.group && groups.includes(t.group)) continue;
    seen.add(t.path);
    orphans.push({ path: t.path, name: t.name || t.path.split("/").pop() || t.path, count: countFor(t.path) });
  }
  return orphans;
});

export type WorkspaceTerminal = { sessionId: string; cwd: string; id: string; name?: string };

// Per-terminal indicator state, as reported by window.pty.status():
//   idle    — bare shell, nothing in the foreground (amber)
//   working — any foreground job, including an agent parked at its own prompt
//             (accent, no pulse — accent is the theme's cursor color, often grey)
//   agent   — an agent CLI is actively producing output (green + pulse)
export type TermStatus = "idle" | "working" | "agent";
// Which agent CLI main recognized in the foreground (src/agents). Only Claude has
// transcripts, briefs and forks behind it; claudePidOf gates those.
export type AgentId = "claude" | "omp";
// What restore needs to relaunch an agent on its session after the daemon died:
// target is the agent's own `--resume` argument (claude: session id; omp: session file).
export type AgentResume = { agent: AgentId; target: string };
// The label is the agent's session title and last prompt for agent terminals, or the
// last shell command (via shell integration) for plain shells; empty → use the status word.
// prompt is the agent's last typed prompt on its own (the terminal's prompt card); null for shells.
// needsInput splits the overloaded `working` bucket: only ever true for an agent,
// and only when it's waiting on the user rather than thinking. Rendered as an
// outline over the existing color, not a color of its own.
// agentPid is the terminal's foreground agent process, when it has one — the
// link from an agent session back to the Bolt terminal hosting it.
// agentResume is what `--resume` takes for that agent's session (see AgentResume).
// lastOutputAt is when this terminal last printed anything, 0 if it never has. It is
// how "the session I'm actually using" is told from the one opened first.
export type TermInfo = {
  status: TermStatus;
  label: string;
  prompt: string | null;
  needsInput: boolean;
  agent: AgentId | null;
  agentPid: number | null;
  agentSessionId: string | null;
  agentResume: string | null;
  lastOutputAt: number;
};

/** The foreground claude's pid, for the features that read Claude's own files. */
export const claudePidOf = (info: TermInfo | undefined): number | null =>
  info?.agent === "claude" ? info.agentPid : null;

// Live per-terminal status/label. Polled once in App (gated on any terminal
// existing) and read by both the workspaces sidebar and the editor terminal tabs.
export const terminalStatusAtom = atom<Record<string, TermInfo>>({});

/** Everything in TermInfo except lastOutputAt, which the poll bumps every tick. */
export const sameTermInfo = (x?: TermInfo, y?: TermInfo): boolean =>
  x === y ||
  (!!x &&
    !!y &&
    x.status === y.status &&
    x.label === y.label &&
    x.prompt === y.prompt &&
    x.needsInput === y.needsInput &&
    x.agent === y.agent &&
    x.agentPid === y.agentPid &&
    x.agentSessionId === y.agentSessionId &&
    x.agentResume === y.agentResume);

export const sameTerminalStatus = (
  a: Record<string, TermInfo>,
  b: Record<string, TermInfo>,
): boolean => {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => sameTermInfo(a[k], b[k]));
};

// One subscription per terminal. Reading the whole map and indexing it made any
// session's status change re-render every other session's tab.
export const termInfoAtom = atomFamily((sessionId: string) =>
  selectAtom(terminalStatusAtom, (m) => m[sessionId], sameTermInfo),
);

// The terminal the user last put focus in, sticky: clicking a file, the flow
// canvas or the sidebar leaves it alone, so "the session you are working in"
// survives every gesture except focusing another terminal. A closed terminal
// falls out of terminalStatusAtom, so readers self-heal without clearing this.
export const focusedTerminalAtom = atom<string | null>(null);

export const termBg = (status: TermStatus): string =>
  status === "agent"
    ? "var(--theme-success, #98c379)"
    : status === "working"
      ? "var(--theme-accent)"
      : "var(--theme-warning, #e5c07b)";

// Every non-Monaco tab type that isn't a terminal or a web view. Chips for
// these render off `mode` alone; the editor tab bar keys its icon off the same
// list, so a mode missing here is a mode with no icon anywhere.
const PANEL_MODES = ["settings", "debug", "changes", "bolt", "image", "repoConfig"] as const;
export type PanelMode = (typeof PANEL_MODES)[number];

const PANEL_LABELS: Record<PanelMode, string> = {
  settings: "Settings",
  debug: "Debug",
  changes: "Changes",
  bolt: "Bolt",
  image: "",
  repoConfig: "Repo config",
};

export const isPanelMode = (mode: string): mode is PanelMode =>
  (PANEL_MODES as readonly string[]).includes(mode);

// `image` is the one panel tab that is per-file rather than a workspace
// singleton, so its label comes from the path instead of the table.
export const panelTabLabel = (mode: PanelMode, filePath: string): string =>
  PANEL_LABELS[mode] || filePath.split("/").pop() || "Untitled";

export type WorkspacePanel = { id: string; mode: PanelMode; label: string };

export const collectPanelTabs = (cols: EditorColumns): WorkspacePanel[] =>
  cols.groups
    .flatMap((g) => g.tabs)
    .filter((t) => isPanelMode(t.mode))
    .map((t) => ({ id: t.id, mode: t.mode as PanelMode, label: panelTabLabel(t.mode as PanelMode, t.filePath) }));

// Group whatever `collect` pulls out of an EditorColumns by workspace directory.
// The active directory's tabs come from the live columnsStateAtom; every other
// directory's come from its saved workspacesAtom snapshot. Directories that
// collect nothing are omitted.
const groupByWorkspace = <T,>(get: Getter, collect: (cols: EditorColumns) => T[]): Record<string, T[]> => {
  const activeDir = get(liveColumnsDirAtom) || get(settingsAtom).directory;
  const map: Record<string, T[]> = {};
  for (const [path, cols] of Object.entries(get(workspacesAtom))) {
    if (path === activeDir) continue; // active dir is authoritative from columnsState
    const found = collect(cols);
    if (found.length) map[path] = found;
  }
  const active = collect(get(columnsStateAtom));
  if (active.length) map[activeDir] = active;
  return map;
};

export const terminalsByWorkspaceAtom = sameJson(atom((get) =>
  groupByWorkspace(get, (cols) =>
    cols.groups
      .flatMap((g) => g.tabs)
      .filter((t) => t.mode === "terminal" && t.terminalSessionId)
      .map((t) => ({ sessionId: t.terminalSessionId as string, cwd: t.filePath, id: t.id, name: t.terminalName }) as WorkspaceTerminal)
  )
));

export type WorkspaceWeb = { id: string; url: string };

// A web tab's filePath is its URL, not a cwd, so there is nothing to key on
// besides which directory's snapshot the tab lives in.
export const webTabsByWorkspaceAtom = sameJson(atom((get) =>
  groupByWorkspace(get, (cols) =>
    cols.groups
      .flatMap((g) => g.tabs)
      .filter((t) => t.mode === "web")
      .map((t) => ({ id: t.id, url: t.url || t.filePath }) as WorkspaceWeb)
  )
));

export const panelTabsByWorkspaceAtom = sameJson(atom((get) => groupByWorkspace(get, collectPanelTabs)));

// Paths with an open PR. App owns the fetch (usePr + useTabPrs), and publishes
// it here so the atom below counts a PR chip like any other.
export const prPathsAtom = atom<string[]>([]);

// The workspaces drawing a chip list under their card. Both maps above omit
// empty entries, so their keys are the answer. One source for the panel, the
// ⌘0 cycle and the ⌘1-9 numbering, or the digits drift off the badges.
export const chippedWorkspacesAtom = atom(
  (get) =>
    new Set([
      ...Object.keys(get(terminalsByWorkspaceAtom)),
      ...Object.keys(get(webTabsByWorkspaceAtom)),
      ...get(prPathsAtom),
    ])
);

// Focus an existing terminal/web tab from its sidebar chip. For a background
// workspace the edit lands on its snapshot rather than racing switchWorkspaceAtom
// (a layout effect, so it runs after the caller's `cd` resolves) — the swap then
// pops a workspace that is already focused on the right tab.
export const focusChipAtom = atom(null, (get, set, payload: { dir: string; tabId: string }) => {
  const focus = (cols: EditorColumns): EditorColumns | null => {
    const hit = findTabById(cols, payload.tabId);
    if (!hit) return null;
    return {
      ...updateGroup(cols, hit.groupId, (g) => ({ ...g, activeIndex: hit.tabIndex })),
      activeGroupId: hit.groupId,
    };
  };

  if (payload.dir === (get(liveColumnsDirAtom) || get(settingsAtom).directory)) {
    const next = focus(get(columnsStateAtom));
    if (next) set(columnsStateAtom, next);
    return;
  }

  const workspaces = get(workspacesAtom);
  const saved = workspaces[payload.dir];
  if (!saved) return;
  const next = focus(saved);
  if (next) set(workspacesAtom, { ...workspaces, [payload.dir]: next });
});

// Drop terminal tabs whose PTY the daemon no longer has, returning the ids that
// were dropped. Only a *mounted* TerminalTab hears pty:exit, so a shell that
// dies while its workspace is in the background (typed `exit`, daemon eviction,
// daemon restart) would otherwise leave its tab — and its sidebar chip — behind
// forever. Driven by the status poll in App, which owns the live-id set.
const pruneColumns = (cols: EditorColumns, deadIds: Set<string>, dropped: string[]): EditorColumns | null => {
  let changed = false;
  const groups: EditorGroup[] = [];
  for (const group of cols.groups) {
    const dead = group.tabs.filter(
      (t) => t.mode === "terminal" && t.terminalSessionId && deadIds.has(t.terminalSessionId)
    );
    if (dead.length === 0) {
      groups.push(group);
      continue;
    }
    changed = true;
    dead.forEach((t) => dropped.push(t.terminalSessionId as string));
    const tabs = group.tabs.filter((t) => !dead.includes(t));
    if (tabs.length === 0) continue;
    // Follow the previously active tab rather than clamping the index, so
    // pruning a terminal doesn't yank the user to a different file.
    const activeId = group.tabs[group.activeIndex]?.id;
    const idx = tabs.findIndex((t) => t.id === activeId);
    groups.push({ ...group, tabs, activeIndex: idx >= 0 ? idx : Math.min(group.activeIndex, tabs.length - 1) });
  }
  if (!changed) return null;
  const activeGroupId = groups.some((g) => g.id === cols.activeGroupId)
    ? cols.activeGroupId
    : groups[0]?.id ?? "";
  return { groups, activeGroupId };
};

export const pruneDeadTerminalsAtom = atom(null, (get, set, deadIds: Set<string>): string[] => {
  const dropped: string[] = [];

  const active = pruneColumns(get(columnsStateAtom), deadIds, dropped);
  if (active) set(columnsStateAtom, active);

  const workspaces = get(workspacesAtom);
  let next: Record<string, EditorColumns> | null = null;
  for (const [dir, cols] of Object.entries(workspaces)) {
    const pruned = pruneColumns(cols, deadIds, dropped);
    if (!pruned) continue;
    next = next || { ...workspaces };
    next[dir] = pruned;
  }
  if (next) set(workspacesAtom, next);

  return dropped;
});

export const switchWorkspaceAtom = atom(
  null,
  (get, set, payload: { from: string; to: string }) => {
    const { from, to } = payload;
    if (from === to) return;

    // Save the outgoing directory's live state; drop the incoming directory from
    // the snapshots since it's about to become live in columnsStateAtom. Leaving
    // a stale copy behind makes its terminals show under two directories.
    const current = get(columnsStateAtom);
    const currentWidths = get(columnWidthsAtom);
    const { [to]: savedCols, ...restWorkspaces } = get(workspacesAtom);
    const { [to]: savedWidths, ...restWidths } = get(workspaceWidthsAtom);
    set(workspacesAtom, { ...restWorkspaces, [from]: current });
    set(workspaceWidthsAtom, { ...restWidths, [from]: currentWidths });

    // Restore the new directory's saved state (or start empty), and record that
    // columnsStateAtom now represents `to` — terminalsByWorkspaceAtom reads this
    // so grouping stays correct even before settingsAtom.directory catches up.
    set(columnsStateAtom, savedCols || { groups: [], activeGroupId: "" });
    set(columnWidthsAtom, savedWidths || {});
    set(liveColumnsDirAtom, to);
  }
);

// --- Line reveal ---

export const pendingRevealAtom = atom<{ filePath: string; line: number; column: number } | null>(null);

export const openFileAtLineAtom = atom(
  null,
  async (_get, set, payload: { filePath: string; line: number; column: number }) => {
    await set(openFileAtom, payload.filePath);
    set(pendingRevealAtom, { filePath: payload.filePath, line: payload.line, column: payload.column });
  }
);

// --- File refresh (external changes) ---

export const refreshFileAtom = atom(null, async (get, set, filePath: string) => {
  const state = get(columnsStateAtom);

  let newContent: string | null = null;
  let needsUpdate = false;
  let dirtyExternalChange = false;

  for (const group of state.groups) {
    for (const tab of group.tabs) {
      if (tab.id === filePath && tab.mode === "file") {
        if (newContent === null) {
          try {
            newContent = await window.file.read(filePath);
          } catch {
            return; // file may have been deleted
          }
        }
        if (newContent !== tab.content) {
          if (tab.isDirty) {
            dirtyExternalChange = true;
          } else {
            needsUpdate = true;
          }
        }
        break;
      }
    }
  }

  if (newContent === null || (!needsUpdate && !dirtyExternalChange)) return;

  const freshState = get(columnsStateAtom);
  set(columnsStateAtom, {
    ...freshState,
    groups: freshState.groups.map((g) => ({
      ...g,
      tabs: g.tabs.map((tab) => {
        if (tab.id !== filePath || tab.mode !== "file") return tab;
        if (tab.isDirty) {
          return { ...tab, externallyChanged: true, externalContent: newContent! };
        }
        return { ...tab, content: newContent! };
      }),
    })),
  });
});

export const reloadExternalChangeAtom = atom(null, (get, set, tabId: string) => {
  const state = get(columnsStateAtom);
  const found = findTabById(state, tabId);
  if (!found) return;
  const tab = state.groups.find((g) => g.id === found.groupId)!.tabs[found.tabIndex];
  if (!tab.externallyChanged || !tab.externalContent) return;
  set(columnsStateAtom, updateGroup(state, found.groupId, (g) => ({
    ...g,
    tabs: g.tabs.map((t, i) =>
      i === found.tabIndex
        ? { ...t, content: t.externalContent!, isDirty: false, externallyChanged: false, externalContent: undefined }
        : t
    ),
  })));
});

export const dismissExternalChangeAtom = atom(null, (get, set, tabId: string) => {
  const state = get(columnsStateAtom);
  const found = findTabById(state, tabId);
  if (!found) return;
  set(columnsStateAtom, updateGroup(state, found.groupId, (g) => ({
    ...g,
    tabs: g.tabs.map((t, i) =>
      i === found.tabIndex
        ? { ...t, externallyChanged: false, externalContent: undefined }
        : t
    ),
  })));
});

export const diffExternalChangeAtom = atom(null, (get, set, tabId: string) => {
  const state = get(columnsStateAtom);
  const found = findTabById(state, tabId);
  if (!found) return;
  const tab = state.groups.find((g) => g.id === found.groupId)!.tabs[found.tabIndex];
  if (!tab.externallyChanged || !tab.externalContent) return;
  set(openDiffAtom, {
    original: tab.content,
    modified: tab.externalContent,
    filePath: tab.filePath,
  });
});

// --- Session persistence (survive sleep / restart) ---

type SerializedTab =
  | { mode: "file"; filePath: string }
  | {
      mode: "terminal";
      cwd: string;
      scrollback?: string;
      daemonSessionId?: string;
      label?: string;
      name?: string;
      graph?: TermGraph;
      agentResume?: AgentResume;
      // Written by builds before omp could resume; read on restore only.
      claudeSessionId?: string;
    }
  | { mode: "web"; url: string; scrollY?: number }
  // The panel carries nothing: what it shows lives in bolt.json.
  | { mode: "bolt" }
  // Same: changesStore re-resolves working-tree vs branch range on load.
  | { mode: "changes" };

const persistable = (tab: Tab) =>
  (tab.mode === "file" && !!tab.filePath) ||
  (tab.mode === "terminal" && !!tab.filePath) ||
  (tab.mode === "web" && !!tab.url) ||
  tab.mode === "bolt" ||
  tab.mode === "changes";

type SerializedGroup = {
  tabs: SerializedTab[];
  activeIndex: number;
};

type SerializedSession = {
  groups: SerializedGroup[];
  activeGroupIndex: number;
};

type SerializedWorkspaces = {
  activeDirectory: string;
  active: SerializedSession;
  workspaces: Record<string, SerializedSession>;
};

function serializeSession(state: EditorColumns): SerializedSession | null {
  const groups: SerializedGroup[] = [];
  for (const group of state.groups) {
    const tabs: SerializedTab[] = [];
    let activeOffset = 0;
    for (let i = 0; i < group.tabs.length; i++) {
      const tab = group.tabs[i];
      if (tab.mode === "file" && tab.filePath) {
        tabs.push({ mode: "file", filePath: tab.filePath });
      } else if (tab.mode === "terminal" && tab.filePath) {
        const entry: SerializedTab & { mode: "terminal" } = { mode: "terminal", cwd: tab.filePath };
        // A restart always kills the PTYs, so the live label is gone by the time
        // the tab comes back. Carry the last one over as the fallback name.
        const info = tab.terminalSessionId
          ? getDefaultStore().get(terminalStatusAtom)[tab.terminalSessionId]
          : undefined;
        const label = (info?.label || tab.terminalLabel || "").trim();
        // Live info wins; a terminal the poll hasn't reached yet keeps what it was restored with.
        const agentResume: AgentResume | undefined = info
          ? info.agent && info.agentResume
            ? { agent: info.agent, target: info.agentResume }
            : undefined
          : tab.terminalAgentResume;
        if (agentResume) entry.agentResume = agentResume;
        if (label) entry.label = label;
        if (tab.terminalName) entry.name = tab.terminalName;
        if (tab.terminalSessionId) {
          entry.daemonSessionId = tab.terminalSessionId;
          const graph = getDefaultStore().get(termGraphsAtom)[tab.terminalSessionId];
          if (graph?.nodes.length) entry.graph = graph;
          const lines = getTerminalBuffer(tab.terminalSessionId, 100);
          if (lines.length > 0) {
            entry.scrollback = lines.join("\n");
          }
        }
        tabs.push(entry);
      } else if (tab.mode === "web" && tab.url) {
        const entry: SerializedTab & { mode: "web" } = { mode: "web", url: tab.url };
        const scrollY = getWebviewScroll(tab.id);
        if (scrollY) entry.scrollY = scrollY;
        tabs.push(entry);
      } else if (tab.mode === "bolt") {
        tabs.push({ mode: "bolt" });
      } else if (tab.mode === "changes") {
        tabs.push({ mode: "changes" });
      } else if (i < group.activeIndex) {
        activeOffset++;
      }
    }
    if (tabs.length > 0) {
      groups.push({
        tabs,
        activeIndex: Math.max(0, Math.min(group.activeIndex - activeOffset, tabs.length - 1)),
      });
    }
  }
  if (groups.length === 0) return null;

  const origActiveIdx = state.groups.findIndex((g) => g.id === state.activeGroupId);
  // Find the closest persisted group to the original active one
  let activeGroupIndex = 0;
  if (origActiveIdx >= 0) {
    let persistedIdx = 0;
    for (let i = 0; i < state.groups.length; i++) {
      const group = state.groups[i];
      const hasPersistableTabs = group.tabs.some(persistable);
      if (i === origActiveIdx) {
        activeGroupIndex = hasPersistableTabs ? persistedIdx : Math.max(0, persistedIdx - 1);
        break;
      }
      if (hasPersistableTabs) persistedIdx++;
    }
  }

  return { groups, activeGroupIndex: Math.min(activeGroupIndex, groups.length - 1) };
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let sessionReady = false;

export function flushSessionSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!sessionReady) return;
  const store = getDefaultStore();
  const settings = store.get(settingsAtom);
  const allWorkspaces = store.get(workspacesAtom);

  // On the fleet, columnsStateAtom holds pages -- saving it as `active` would file an empty session under the real directory.
  const live = store.get(liveColumnsDirAtom);
  const state =
    live === FLEET_DIR
      ? (allWorkspaces[settings.directory] ?? { groups: [], activeGroupId: "" })
      : store.get(columnsStateAtom);
  const session = serializeSession(state);

  const serializedWorkspaces: Record<string, SerializedSession> = {};
  for (const [dir, ws] of Object.entries(allWorkspaces)) {
    // Already went out as `active`: writing it twice restores its terminals under two keys.
    if (live === FLEET_DIR && dir === settings.directory) continue;
    const s = serializeSession(ws);
    if (s) serializedWorkspaces[dir] = s;
  }

  if (session || Object.keys(serializedWorkspaces).length > 0) {
    const payload: SerializedWorkspaces = {
      activeDirectory: settings.directory,
      active: session || { groups: [], activeGroupIndex: 0 },
      workspaces: serializedWorkspaces,
    };
    window.store.write("session.json", payload);
  } else {
    window.store.write("session.json", null);
  }
}

export function debouncedSaveSession() {
  if (!sessionReady) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSessionSave, 500);
}

export function initSessionListeners() {
  window.addEventListener("beforeunload", flushSessionSave);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushSessionSave();
  });
}

// claude runs through the user's agentCommand (default `c`, their claude alias); omp has no
// setting of its own, so it is invoked by name.
function resumeCommand({ agent, target }: AgentResume): string {
  const bin = agent === "claude" ? getDefaultStore().get(settingsAtom).agentCommand || "c" : "omp";
  return `${bin} --resume ${shellQuote(target)}`;
}

async function restoreSession(
  session: SerializedSession,
  daemonSessionMap: Map<string, { sessionId: string }>,
): Promise<EditorColumns | null> {
  const groups: EditorGroup[] = [];
  for (const sg of session.groups) {
    const tabs: Tab[] = [];
    for (const st of sg.tabs) {
      if (st.mode === "terminal") {
        try {
          let sessionId: string;
          const resume: AgentResume | undefined =
            st.agentResume ?? (st.claudeSessionId ? { agent: "claude", target: st.claudeSessionId } : undefined);

          if (st.daemonSessionId && daemonSessionMap.has(st.daemonSessionId)) {
            const result = await window.pty.attach(st.daemonSessionId);
            sessionId = result.sessionId;
            if (result.replay) {
              pendingScrollback.set(sessionId, result.replay);
            }
            daemonSessionMap.delete(st.daemonSessionId);
          } else {
            const result = await window.pty.spawn(st.cwd);
            sessionId = result.sessionId;
            if (resume) {
              // The daemon died with an agent in it; relaunch it on the same session instead of leaving a bare shell.
              const command = resumeCommand(resume);
              const id = sessionId;
              void import("./terminalSendStore").then(({ dispatchToTerminals }) => {
                const store = getDefaultStore();
                dispatchToTerminals(store.get, store.set, [id], command);
              });
            } else if (st.scrollback) {
              pendingScrollback.set(sessionId, st.scrollback.replace(/\n/g, "\r\n"));
            }
          }

          tabs.push({
            id: `terminal:${sessionId}`,
            mode: "terminal",
            filePath: st.cwd,
            content: "",
            language: "",
            isDirty: false,
            diff: null,
            terminalSessionId: sessionId,
            terminalLabel: st.label,
            terminalAgentResume: resume,
            terminalName: st.name,
          });
          if (st.graph) {
            const store = getDefaultStore();
            store.set(termGraphsAtom, { ...store.get(termGraphsAtom), [sessionId]: st.graph });
          }
          if (st.daemonSessionId) renameBoardMember(st.daemonSessionId, sessionId);
        } catch {
          // PTY spawn/attach failed — skip
        }
      } else if (st.mode === "bolt") {
        tabs.push({
          id: PANEL_IDS.bolt,
          mode: "bolt",
          filePath: "",
          content: "",
          language: "",
          isDirty: false,
          diff: null,
        });
      } else if (st.mode === "changes") {
        tabs.push({
          id: PANEL_IDS.changes,
          mode: "changes",
          filePath: "",
          content: "",
          language: "",
          isDirty: false,
          diff: null,
        });
      } else if (["flow", "flows", "plan", "agents", "whiteboard"].includes((st as { mode: string }).mode)) {
        // Written before the flow and plan panels became one. Skipped rather than
        // left to the file branch below, which would read an undefined path and take
        // the whole column with it when this was its only tab.
      } else if (st.mode === "web") {
        // Keyed off the restored id, which pins to the last url the guest was on
        // rather than the id the tab carried when it was saved.
        if (st.scrollY) setWebviewScroll(`web:${st.url}`, st.scrollY);
        tabs.push({
          id: `web:${st.url}`,
          mode: "web",
          filePath: st.url,
          url: st.url,
          content: "",
          language: "plaintext",
          isDirty: false,
          diff: null,
        });
      } else {
        try {
          const content = await window.file.read(st.filePath);
          const language = detectLanguage(st.filePath);
          tabs.push({
            id: st.filePath,
            mode: "file",
            filePath: st.filePath,
            content,
            language,
            isDirty: false,
            diff: null,
          });
        } catch {
          // File no longer exists — skip
        }
      }
    }
    if (tabs.length > 0) {
      groups.push({
        id: createGroupId(),
        tabs,
        activeIndex: Math.min(sg.activeIndex, tabs.length - 1),
      });
    }
  }

  if (groups.length === 0) return null;

  const activeIdx = Math.min(session.activeGroupIndex ?? 0, groups.length - 1);
  return { groups, activeGroupId: groups[activeIdx].id };
}

function collectTerminalSessionIds(columns: EditorColumns): string[] {
  const ids: string[] = [];
  for (const group of columns.groups) {
    for (const tab of group.tabs) {
      if (tab.terminalSessionId) ids.push(tab.terminalSessionId);
    }
  }
  return ids;
}

// Tell the daemon which sessions we still own so it can kill orphaned PTYs left
// behind by reloads, crashes, or the old respawn bug. Best-effort: never block
// or fail session restore over GC.
async function reconcileDaemonSessions(keep: string[]): Promise<void> {
  try {
    await window.pty.reconcile(keep);
  } catch {
    // Daemon may be absent or mid-reconnect — nothing to reclaim.
  }
}

// StrictMode runs App's mount effect twice. Two concurrent restores each spawn a
// fresh PTY (and retype `omp --resume`) for every saved terminal, and only one
// set of tabs survives, so the restore runs once per renderer load.
let sessionLoad: Promise<void> | null = null;

export const loadSessionAtom = atom(null, (_get, set) => (sessionLoad ??= loadSession(set)));

async function loadSession(set: Setter): Promise<void> {
  const raw: SerializedSession | SerializedWorkspaces | null = await window.store.read("session.json");
  if (!raw) {
    await reconcileDaemonSessions([]);
    sessionReady = true;
    return;
  }

  let daemonSessions: Array<{ sessionId: string; pid: number; cwd: string; alive: boolean }> = [];
  try {
    const result = await window.pty.list();
    daemonSessions = (result.sessions || []).filter((s: any) => s.alive);
  } catch {
    // Daemon not running — all terminals will be freshly spawned
  }
  const daemonSessionMap = new Map(daemonSessions.map((s) => [s.sessionId, s]));

  // Support legacy format (pre-workspace persistence)
  const isNewFormat = "activeDirectory" in raw && "workspaces" in raw;
  const activeSession: SerializedSession = isNewFormat
    ? (raw as SerializedWorkspaces).active
    : (raw as SerializedSession);
  const savedWorkspaces: Record<string, SerializedSession> = isNewFormat
    ? (raw as SerializedWorkspaces).workspaces
    : {};

  if (!activeSession?.groups?.length && Object.keys(savedWorkspaces).length === 0) {
    await reconcileDaemonSessions([]);
    sessionReady = true;
    return;
  }

  const keepIds: string[] = [];

  // Restore active workspace
  if (activeSession?.groups?.length) {
    const restored = await restoreSession(activeSession, daemonSessionMap);
    if (restored) {
      set(columnsStateAtom, restored);
      if (isNewFormat) set(liveColumnsDirAtom, (raw as SerializedWorkspaces).activeDirectory);
      keepIds.push(...collectTerminalSessionIds(restored));
    }
  }

  // Restore inactive workspaces
  const restoredWorkspaces: Record<string, EditorColumns> = {};
  for (const [dir, ws] of Object.entries(savedWorkspaces)) {
    const restored = await restoreSession(ws, daemonSessionMap);
    if (restored) {
      restoredWorkspaces[dir] = restored;
      keepIds.push(...collectTerminalSessionIds(restored));
    }
  }
  if (Object.keys(restoredWorkspaces).length > 0) {
    set(workspacesAtom, restoredWorkspaces);
  }

  // Whatever restore didn't attach to is owned by no tab. Reconcile can't reap it:
  // main.js is one daemon client attached to every session it ever spawned, so
  // nothing it made ever reads as detached. Sessions spawned after the snapshot
  // above aren't in the map, so a terminal opened mid-restore is left alone.
  for (const sessionId of daemonSessionMap.keys()) {
    void window.pty.kill(sessionId).catch(() => {});
  }
  await reconcileDaemonSessions(keepIds);
  sessionReady = true;
}

// --- Context menu helpers ---

export const closeTabsByPathPrefixAtom = atom(null, (get, set, prefix: string) => {
  const state = get(columnsStateAtom);
  let newState = { ...state, groups: [...state.groups] };

  for (let gi = 0; gi < newState.groups.length; gi++) {
    const group = newState.groups[gi];
    const matching = group.tabs.filter((t) => t.id === prefix || t.id.startsWith(prefix + "/"));
    if (matching.length === 0) continue;

    matching.forEach((tab) => {
      if (tab.mode === "terminal" && tab.terminalSessionId) {
        window.pty.kill(tab.terminalSessionId);
      }
    });

    const newTabs = group.tabs.filter((t) => t.id !== prefix && !t.id.startsWith(prefix + "/"));
    if (newTabs.length === 0) {
      newState.groups = newState.groups.filter((_, i) => i !== gi);
      gi--;
    } else {
      const newActive = Math.min(group.activeIndex, newTabs.length - 1);
      newState.groups[gi] = { ...group, tabs: newTabs, activeIndex: newActive };
    }
  }

  if (newState.groups.length === 0) {
    set(columnsStateAtom, { groups: [], activeGroupId: "" });
  } else {
    if (!newState.groups.some((g) => g.id === newState.activeGroupId)) {
      newState.activeGroupId = newState.groups[0].id;
    }
    set(columnsStateAtom, newState);
  }
});

// Close everything belonging to a tab/directory: kill its terminals and drop
// its entire editor state. The active directory lives in columnsStateAtom; all
// other directories live in workspacesAtom.
export const closeWorkspaceAtom = atom(
  null,
  (get, set, payload: { path: string; activeDirectory: string }) => {
    const { path, activeDirectory } = payload;
    const isActive = path === activeDirectory;

    const workspaces = get(workspacesAtom);
    const widths = get(workspaceWidthsAtom);
    const target = isActive ? get(columnsStateAtom) : workspaces[path];

    if (target) {
      collectTerminalSessionIds(target).forEach((id) => window.pty.kill(id));
    }

    if (isActive) {
      set(columnsStateAtom, { groups: [], activeGroupId: "" });
      set(columnWidthsAtom, {});
    }

    if (workspaces[path]) {
      const { [path]: _omit, ...rest } = workspaces;
      set(workspacesAtom, rest);
    }
    if (widths[path]) {
      const { [path]: _omitW, ...restW } = widths;
      set(workspaceWidthsAtom, restW);
    }
  }
);

export const renameTabPathAtom = atom(null, (get, set, payload: { oldPath: string; newPath: string }) => {
  const { oldPath, newPath } = payload;
  const state = get(columnsStateAtom);
  set(columnsStateAtom, {
    ...state,
    groups: state.groups.map((g) => ({
      ...g,
      tabs: g.tabs.map((tab) => {
        if (tab.id === oldPath || tab.id.startsWith(oldPath + "/")) {
          const newId = tab.id === oldPath ? newPath : newPath + tab.id.slice(oldPath.length);
          const newFilePath = tab.filePath === oldPath ? newPath : (tab.filePath.startsWith(oldPath + "/") ? newPath + tab.filePath.slice(oldPath.length) : tab.filePath);
          return {
            ...tab,
            id: newId,
            filePath: newFilePath,
            language: tab.mode === "file" ? detectLanguage(newFilePath) : tab.language,
          };
        }
        return tab;
      }),
    })),
  });
});

export const renameTerminalAtom = atom(null, (get, set, payload: { tabId: string; name: string }) => {
  const state = get(columnsStateAtom);
  const hit = findTabById(state, payload.tabId);
  if (!hit) return;
  const terminalName = payload.name.trim() || undefined;
  set(
    columnsStateAtom,
    updateGroup(state, hit.groupId, (g) => ({
      ...g,
      tabs: g.tabs.map((t, i) => (i === hit.tabIndex ? { ...t, terminalName } : t)),
    }))
  );
});

// --- Sidebar ---

export const sidebarVisibleAtom = atom(true);

export const toggleSidebarAtom = atom(null, (get, set) => {
  set(sidebarVisibleAtom, !get(sidebarVisibleAtom));
});

export const sidebarWidthNudgeAtom = atom(0);

let nudgeTimer: ReturnType<typeof setTimeout> | undefined;

export const nudgeSidebarWidthAtom = atom(null, (_get, set) => {
  set(sidebarWidthNudgeAtom, 12);
  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(() => set(sidebarWidthNudgeAtom, 0), 200);
});

// --- PR panel ---

export const prPanelCollapsedAtom = atom(false);

export const togglePrPanelAtom = atom(null, (get, set) => {
  set(prPanelCollapsedAtom, !get(prPanelCollapsedAtom));
});
