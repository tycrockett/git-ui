import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dropTab, loadSettingsAtom, restoreTab, settingsAtom, type RemovedTab } from "./stores/directoryStore";
import { loadOntologyAtom, initOntologyListeners } from "./stores/ontologyStore";
import { flushBoltCommands, initBoltCommands } from "./stores/boltCommandStore";
import { loadThemeAtom } from "./stores/themeStore";
import { loadKeybindingsAtom } from "./services/keybindings/keybindings";
import { loadSnippetsAtom } from "./services/snippets/snippetStore";
import { useLspDiagnostics } from "./hooks/useLspDiagnostics";
import { useMcpBridge } from "./hooks/useMcpBridge";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { usePorts } from "./common/usePorts";
import { WorkspacesPanel, SidebarTabs, SidebarFooter, ResultsDropdown } from "./components/App";
import {
  useCommandExecution,
  useKeyboardShortcuts,
  useGitStatus,
  usePr,
  useTabBranchStatuses,
  useTabPrs,
} from "./hooks";
import { createCommandRegistry, isNonResultCommand } from "./services/commands";
import type { CommandResult } from "./types/commands";
import type { Tab } from "./types/app";
import { groupHomeOf, groupKey, regroup } from "./services/workspaces/workspaceActions";
import { deleteGroupSessionData, refreshGroupHome, syncGroupMembers, type GroupMember } from "./stores/groupSessionStore";

const normalizeTab = (t: any): Tab =>
  typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t;
import {
  columnsStateAtom,
  editorVisibleAtom,
  loadSessionAtom,
  debouncedSaveSession,
  flushSessionSave,
  initSessionListeners,
  sidebarVisibleAtom,
  switchWorkspaceAtom,
  liveColumnsDirAtom,
  FLEET_DIR,
  closeWorkspaceAtom,
  orphanedWorkspacesAtom,
  focusChipAtom,
  terminalsByWorkspaceAtom,
  terminalStatusAtom,
  termInfoAtom,
  sameTerminalStatus,
  pruneDeadTerminalsAtom,
  prPathsAtom,
  openWebAtom,
} from "./stores/editorStore";
import { gitStatusRefreshTriggerAtom } from "./stores/gitStatusTriggerStore";
import { getCurrentBranch } from "./services/git/gitOperations";
import { getWorktreeContext, deleteWorktreeAndBranch } from "./services/git/gitWorktreeOperations";
import { EditorPanel, EmptyState } from "./components/Editor";
import { BookmarkView } from "./components/BookmarkView";
import { bookmarkViewActiveAtom, closeBookmarkViewAtom } from "./stores/bookmarkViewStore";
import { flushBoards, initBoards } from "./stores/boardStore";
import { askChoiceAtom, boltPaletteAtom, enterFleetAtom, patchChoiceImagesAtom, flushHubThread, ingestAsksAtom, initHubThread } from "./stores/fleetStore";
import { respawnAllTerminals, disposeTerminalInstance } from "./components/Editor/TerminalTab";
import { FileTree } from "./components/FileTree";
import { SearchPanel } from "./components/Search";
import { flushCollapseState, initCollapseState, sidebarModeAtom } from "./stores/searchStore";
import {
  treeStateAtom,
  loadTreeStateAtom,
  debouncedSaveTreeState,
  flushTreeSave,
  initTreeListeners,
} from "./stores/fileTreeStore";
import {
  mruListAtom,
  loadMruAtom,
  debouncedSaveMru,
  flushMruSave,
  initMruListeners,
} from "./stores/mruStore";
import {
  commandHistoryAtom,
  addToCommandHistoryAtom,
  loadCommandHistoryAtom,
  debouncedSaveCommandHistory,
  flushCommandHistorySave,
  initCommandHistoryListeners,
} from "./stores/commandHistoryStore";
import { groupFileSearchResults } from "./services/fileSearch";
import { useSplitPane } from "./hooks/useSplitPane";
import { useWebviewKeys } from "./hooks/useWebviewKeys";
import { getDefaultStore } from "jotai";
import { HintOverlay } from "./components/HintOverlay/HintOverlay";
import { BoltCompose } from "./components/BoltCompose/BoltCompose";
import { BoltPalette } from "./components/BoltCompose/BoltPalette";
import { PrStatusBox } from "./components/PrStatus/PrStatusBox";
import { PaneOverlay } from "./components/PaneOverlay/PaneOverlay";
import { WorkspaceOverlay } from "./components/WorkspaceOverlay/WorkspaceOverlay";
import { matchThumbnails } from "./services/browserThumbs";
import { termGraphsAtom } from "./stores/termGraphStore";
import { useTranscriptTails } from "./hooks/useTranscriptTails";
import { useNotesPoll } from "./hooks/useNotesPoll";

// The cmd+; Bolt palette replaced it; kept so it can come back.
const SHOW_RESULTS_DROPDOWN = false;

function App() {
  const [settings, setSettings] = useAtom(settingsAtom);
  const [, closeWorkspace] = useAtom(closeWorkspaceAtom);
  const orphanedWorkspaces = useAtomValue(orphanedWorkspacesAtom);
  const askChoice = useSetAtom(askChoiceAtom);

  // Single entry point for the close-tab choice in the Bolt composer — used by
  // the tab's X button, the cmd+shift+x shortcut, and commands (e.g. `del -b`).
  // "Close all" deletes the tab's worktree + branch (or runs `onConfirm` instead);
  // "Close tab" never deletes anything.
  const fromMcp = useRef(false);
  const requestCloseTab = useCallback(
    (raw: Tab, onConfirm?: () => Promise<boolean>) => {
      const tab = normalizeTab(raw);
      // Claude asked for the delete outright, so there is no one to answer the choice.
      if (fromMcp.current) return closeTabAll(tab, onConfirm);
      askChoice({
        title: "Close tab",
        detail: tab.name,
        options: [
          { key: "a", label: "Close all", hint: "Close the tab, its files & terminals, and delete its worktree & branch", tone: "var(--theme-error)" },
          { key: "s", label: "Close tab", hint: "Remove the tab but keep its files & terminals", tone: "var(--theme-accent)" },
          { key: "d", label: "Cancel", hint: "Keep the tab", tone: "var(--theme-fg-muted)" },
        ],
        onPick: (key) => {
          if (key === "a") void closeTabAll(tab, onConfirm ?? (() => deleteTabWorktree(tab.path)));
          else if (key === "s") void closeTabOnly(tab);
        },
      });
    },
    [askChoice],
  );
  const [cmd, setCmd] = useState<string>("");
  const inputRef = useRef<HTMLInputElement>(null);
  const commandTriggerRef = useRef<HTMLButtonElement>(null);
  const [resultsOpen, setResultsOpen] = useState<boolean>(false);
  const fileListCacheRef = useRef<{
    dir: string;
    files: string[];
    ts: number;
  } | null>(null);

  const [, loadSettings] = useAtom(loadSettingsAtom);
  const [, loadTheme] = useAtom(loadThemeAtom);
  const [, loadKeybindings] = useAtom(loadKeybindingsAtom);
  const [, loadSession] = useAtom(loadSessionAtom);
  const [, loadTreeState] = useAtom(loadTreeStateAtom);
  const [, loadOntology] = useAtom(loadOntologyAtom);
  const [, loadSnippets] = useAtom(loadSnippetsAtom);
  const [, loadMru] = useAtom(loadMruAtom);
  const [, loadCommandHistory] = useAtom(loadCommandHistoryAtom);
  useEffect(() => {
    void loadSettings();
    void loadTheme();
    void loadKeybindings();
    void loadSession();
    void loadTreeState();
    void loadOntology();
    void loadSnippets();
    void loadMru();
    void loadCommandHistory();
  }, [loadSettings, loadTheme, loadKeybindings, loadSession, loadTreeState, loadOntology, loadSnippets, loadMru, loadCommandHistory]);

  // Window ids and titles go stale the moment anyone touches a browser, so the
  // list is fetched per open rather than cached.
  const patchChoiceImages = useSetAtom(patchChoiceImagesAtom);
  useEffect(
    () =>
      window.browsers.onPick(async (url) => {
        const list = await window.browsers.list().catch(() => []);
        // Nothing to choose from (Automation permission denied, say) — a null target
        // makes main fall back to the OS default rather than swallowing the open.
        if (list.length === 0) return void window.browsers.open(null, url);
        const id = askChoice({
          title: "Open in",
          detail: url,
          options: [
            ...list.map((t) => ({ key: t.key, label: t.app, hint: t.title })),
            { key: "I", label: "Bolt", hint: "web tab" },
            { key: "Y", label: "Copy link", hint: url },
          ],
          onPick: (key) => {
            if (key === "I") return void getDefaultStore().set(openWebAtom, url);
            if (key === "Y") return void navigator.clipboard.writeText(url);
            const target = list.find((t) => t.key === key);
            if (target) void window.browsers.open(target, url);
          },
        });

        // Thumbnails are strictly second: the card is already up, so a slow capture only delays the pictures.
        if (!list.some((t) => t.windowId !== null)) return;
        const sources = await window.browsers.thumbnails().catch(() => []);
        patchChoiceImages({ id, images: matchThumbnails(list, sources) });
      }),
    [askChoice, patchChoiceImages],
  );

  // LSP diagnostics listener
  useLspDiagnostics();

  // Push workspace folder to MCP server when directory changes
  useEffect(() => {
    if (settings.directory) {
      window.mcp.setWorkspace([settings.directory]);
    }
  }, [settings.directory]);

  // Subscribe to state changes and debounce-save to disk
  useEffect(() => {
    initSessionListeners();
    initTreeListeners();
    initOntologyListeners();
    initMruListeners();
    initCommandHistoryListeners();
    const store = getDefaultStore();
    const unsubEditor = store.sub(columnsStateAtom, debouncedSaveSession);
    const unsubGraphs = store.sub(termGraphsAtom, debouncedSaveSession);
    const unsubTree = store.sub(treeStateAtom, debouncedSaveTreeState);
    const unsubMru = store.sub(mruListAtom, debouncedSaveMru);
    const unsubHistory = store.sub(commandHistoryAtom, debouncedSaveCommandHistory);
    let unsubCommands = () => {};
    void initBoltCommands().then((off) => (unsubCommands = off));
    let unsubThread = () => {};
    void initHubThread().then((off) => (unsubThread = off));
    let unsubBoards = () => {};
    void initBoards().then((off) => (unsubBoards = off));
    let unsubCollapse = () => {};
    void initCollapseState().then((off) => (unsubCollapse = off));

    // Flush all pending saves immediately before OS sleep/suspend
    const unsubSuspend = window.lifecycle.onSuspend(() => {
      flushSessionSave();
      flushTreeSave();
      flushMruSave();
      flushCommandHistorySave();
      flushBoltCommands();
      flushHubThread();
      flushBoards();
      flushCollapseState();
    });

    // Respawn terminal PTYs after waking from sleep
    const unsubResume = window.lifecycle.onResume(() => {
      respawnAllTerminals();
    });

    return () => {
      unsubEditor();
      unsubGraphs();
      unsubTree();
      unsubMru();
      unsubHistory();
      unsubCommands();
      unsubThread();
      unsubBoards();
      unsubCollapse();
      unsubSuspend();
      unsubResume();
    };
  }, []);

  // Poll live terminal status/label while any terminal exists; both the
  // workspaces sidebar and the editor terminal tabs read terminalStatusAtom.
  // The same response doubles as the liveness source that prunes terminals whose
  // PTY is gone — nothing else notices when one dies in a background workspace.
  const terminalsByWs = useAtomValue(terminalsByWorkspaceAtom);
  const setTerminalStatus = useSetAtom(terminalStatusAtom);
  const pruneDeadTerminals = useSetAtom(pruneDeadTerminalsAtom);
  const ingestAsks = useSetAtom(ingestAsksAtom);
  const hasTerminals = Object.keys(terminalsByWs).length > 0;
  const missingRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!hasTerminals) {
      setTerminalStatus({});
      missingRef.current.clear();
      return;
    }
    let cancelled = false;
    const poll = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const status = await window.pty.status();
        if (cancelled || !status) return; // null = daemon unreachable, not "all gone"
        // lastOutputAt moves every tick by design, so writing the whole map
        // unconditionally re-rendered the sidebar 40 times a minute.
        // ponytail: recency ordering in byRecency goes stale while two terminals stream in the same state; split the timestamps into their own atom if that ever shows.
        if (!sameTerminalStatus(getDefaultStore().get(terminalStatusAtom), status)) {
          setTerminalStatus(status);
        }

        // Here rather than in FleetPage: a terminal blocking while another workspace is up
        // still has to reach the hub.
        void ingestAsks();

        // Prune only on a second consecutive miss, so the gap while a session is
        // spawning, attaching, or being respawned after wake doesn't look dead.
        // Terminal ids are read from the store, not from a dep, to keep tab
        // changes from restarting the poll.
        const openIds: string[] = Object.values(getDefaultStore().get(terminalsByWorkspaceAtom))
          .flat()
          .map((t) => t.sessionId);
        const missing = openIds.filter((id) => !status[id]);
        const dead = new Set(missing.filter((id) => missingRef.current.has(id)));
        missingRef.current = new Set(missing.filter((id) => !dead.has(id)));
        if (dead.size > 0) {
          pruneDeadTerminals(dead).forEach(disposeTerminalInstance);
          dead.forEach((id) => termInfoAtom.remove(id)); // atomFamily holds every key it is asked for
        }
      } catch {}
    };
    poll();
    const id = setInterval(poll, 1500);
    return () => { cancelled = true; clearInterval(id); };
  }, [hasTerminals, setTerminalStatus, pruneDeadTerminals, ingestAsks]);

  useTranscriptTails();
  useNotesPoll();

  const ports = usePorts(settings.directory);
  const closePort = async (port: string) => {
    await window.cli.run(`lsof -ti:${port} | xargs kill -9`, [], settings.directory);
    await ports.update();
  };
  const {
    status: gitStatus,
    setStatus,
    branchesLoading,
  } = useGitStatus(settings.directory);
  // A command reports failure by rendering an error card, so the MCP runner has no
  // return value to read — onError is the only place the message passes through.
  const lastCommandError = useRef<string | null>(null);
  const { loading, results, setResults, submit } = useCommandExecution({
    settings,
    setSettings,
    ports,
    setStatus,
    // Surface command/PTY-spawn failures even for commands that normally keep
    // the results panel closed (terminal, :cmd).
    onError: (message: string) => {
      lastCommandError.current = message;
      if (!getDefaultStore().get(boltPaletteAtom)) setResultsOpen(true);
    },
    // ...and close it again when a command finished without emitting anything,
    // so a tab-opening or silent command never leaves an empty panel behind.
    onEmpty: () => setResultsOpen(false),
    // Cards from a command whose palette was closed mid-run would otherwise sit hidden.
    onEmitted: (cmd: string) => {
      if (!isNonResultCommand(cmd) && !getDefaultStore().get(boltPaletteAtom)) setResultsOpen(true);
    },
    requestCloseTab,
  });

  const commands = createCommandRegistry();

  const wrappedSubmit = useCallback(
    async (
      cmd: string,
      setCmd: React.Dispatch<React.SetStateAction<string>>,
    ) => {
      if (!cmd.trim()) return;
      setResults((prev) => {
        if (!prev["fileSearch"]) return prev;
        const { fileSearch: _, ...rest } = prev;
        return rest;
      });
      // Only avoids a visible flash for commands known to emit nothing; `onEmpty`
      // is what actually keeps the palette closed, so a missing name here is
      // self-correcting.
      if (isNonResultCommand(cmd)) {
        setResultsOpen(false);
      } else {
        setResultsOpen(true);
      }
      try {
        await submit(cmd, setCmd);
      } finally {
        inputRef.current?.focus();
      }
    },
    [submit, inputRef],
  );

  useMcpBridge(async (cmd: string) => {
    lastCommandError.current = null;
    fromMcp.current = true;
    try {
      await wrappedSubmit(cmd, setCmd);
    } finally {
      fromMcp.current = false;
    }
    return lastCommandError.current;
  });

  const [editorVisible] = useAtom(editorVisibleAtom);
  const bookmarkViewActive = useAtomValue(bookmarkViewActiveAtom);
  const showEmptyState = !bookmarkViewActive && !editorVisible;

  useKeyboardShortcuts({
    cmd,
    setCmd,
    settings,
    commands,
    status: gitStatus,
    submit: (cmd: string) => wrappedSubmit(cmd, setCmd),
    inputRef,
    openPalette: () => {
      if (!showEmptyState) setResultsOpen(true);
    },
    requestCloseTab,
  });

  useWebviewKeys();

  // Recorded here, not in wrappedSubmit — that is also the workspace-switch path
  // (tab clicks, ⌘1-9) and would fill history with synthetic `cd … --absolute`.
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    getDefaultStore().set(addToCommandHistoryAtom, cmd);
    await wrappedSubmit(cmd, setCmd);
  };

  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCmd(e.target.value);
  };

  const handleTabClick = (tab: { name: string; path: string }) => {
    void wrappedSubmit(`cd ${tab.path} --absolute`, setCmd);
  };

  // Clicking a terminal/web chip focuses that tab. Focus first, then cd if the
  // chip belongs to another workspace — focusChipAtom writes that workspace's
  // snapshot, so the switch restores it already pointing at the right tab.
  const handleChipClick = (workspacePath: string, tabId: string) => {
    if (workspacePath === FLEET_DIR) {
      getDefaultStore().set(enterFleetAtom);
      getDefaultStore().set(focusChipAtom, { dir: FLEET_DIR, tabId });
      return;
    }
    getDefaultStore().set(focusChipAtom, { dir: workspacePath, tabId });
    // On the fleet, `cd` is the only path that switches, even to the directory already named.
    const onFleet = getDefaultStore().get(liveColumnsDirAtom) === FLEET_DIR;
    if (onFleet || workspacePath !== settings.directory) {
      void wrappedSubmit(`cd ${workspacePath} --absolute`, setCmd);
    }
  };

  // Re-open a hidden directory (one with editor state but no tab): cd into it so
  // its workspace is restored, then pin it as a tab. Read the freshest settings
  // after cd — its own setSettings would otherwise clobber the new tab.
  const openOrphanAsTab = async (path: string, name: string) => {
    await wrappedSubmit(`cd ${path} --absolute`, setCmd);
    const latest = getDefaultStore().get(settingsAtom);
    const tabs = (latest.tabs || []).map(normalizeTab);
    const pinned = (latest.pinned || []).map(normalizeTab);
    if ([...tabs, ...pinned].some((t) => t.path === path)) {
      // Existing (hidden) tab: un-hide in place so its name/color/pin survive.
      const unhide = (t: Tab): Tab => {
        if (t.path !== path || !t.hidden) return t;
        const { hidden: _omit, ...rest } = t;
        return rest as Tab;
      };
      setSettings({ ...latest, tabs: tabs.map(unhide), pinned: pinned.map(unhide) });
    } else {
      setSettings({ ...latest, tabs: [...tabs, { name, path }] });
    }
  };

  const closeOrphan = (path: string) => {
    closeWorkspace({ path, activeDirectory: settings.directory });
    // Permanently drop the tab too (no-op for genuine untabbed orphans).
    dropTabFromSettings({ path } as Tab);
  };

  const requestRemoveTab = (e: React.MouseEvent<HTMLButtonElement>, tab: Tab) => {
    e.stopPropagation();
    requestCloseTab(tab);
  };

  // Both re-read the store rather than the captured `settings`: an in-flight
  // `cd` (or `del -b`'s own directory switch) would otherwise be reverted.
  const dropTabFromSettings = (tab: Tab): RemovedTab | null => {
    const latest = getDefaultStore().get(settingsAtom);
    const { settings: next, removed } = dropTab(latest, tab.path);
    setSettings(next);
    return removed;
  };

  const restoreTabInSettings = (removed: RemovedTab | null) => {
    if (!removed) return;
    setSettings(restoreTab(getDefaultStore().get(settingsAtom), removed));
  };

  // Hide a tab: flag it in place instead of removing it, so it persists and
  // surfaces in "Open Directories" for restore even with no open editor state.
  const hideTab = (tab: Tab) => {
    const latest = getDefaultStore().get(settingsAtom);
    const flag = (t: Tab): Tab => (t.path === tab.path ? { ...t, hidden: true } : t);
    const tabs = (latest.tabs || []).map(normalizeTab).map(flag);
    const pinned = (latest.pinned || []).map(normalizeTab).map(flag);
    setSettings({ ...latest, tabs, pinned });
  };

  // The tab goes first so the strip reacts to the answer, not to the git work
  // behind it; onConfirm reporting false puts it back where it was.
  const closeTabOnly = async (tab: Tab, onConfirm?: () => Promise<boolean>) => {
    const removed = dropTabFromSettings(tab);
    if (onConfirm && (await onConfirm()) === false) restoreTabInSettings(removed);
  };

  const deleteTabWorktree = async (path: string): Promise<boolean> => {
    try {
      const context = await getWorktreeContext(path).catch(() => null);
      if (!context?.isWorktree) return true;
      const branch = await getCurrentBranch(path);
      await deleteWorktreeAndBranch(context.mainRepoPath, path, branch);
      return true;
    } catch (error) {
      console.error("Close all: worktree delete failed", error);
      return false;
    } finally {
      getDefaultStore().set(gitStatusRefreshTriggerAtom, (prev: number) => prev + 1);
    }
  };

  const closeTabAll = async (tab: Tab, onConfirm?: () => Promise<boolean>) => {
    const removed = dropTabFromSettings(tab);
    // Tear down the workspace while still in it (kills its live terminals)
    // before onConfirm switches the active directory away.
    const activeDirectory = getDefaultStore().get(settingsAtom).directory;
    closeWorkspace({ path: tab.path, activeDirectory });
    if (onConfirm && (await onConfirm()) === false) restoreTabInSettings(removed);
  };

  const groups: string[] = useMemo(() => settings.groups || [], [settings.groups]);

  // The panel only reorders visible tabs; re-append the hidden ones so a drag
  // doesn't silently drop them from settings. Regrouped on the way in because
  // ⌘1-9 numbers tabs by their index here, and the strip draws them grouped.
  const reorderTabs = (tabs: Tab[]) => {
    const hidden = (settings.tabs || []).map(normalizeTab).filter((t) => t.hidden);
    setSettings({ ...settings, tabs: regroup([...tabs, ...hidden], groups) });
  };

  const setTabGroup = (tab: Tab, group: string | null) => {
    const latest = getDefaultStore().get(settingsAtom);
    const tabs = (latest.tabs || []).map(normalizeTab).map((t) => {
      if (t.path !== tab.path) return t;
      if (!group) {
        const { group: _omit, ...rest } = t;
        return rest as Tab;
      }
      return { ...t, group };
    });
    setSettings({ ...latest, tabs: regroup(tabs, latest.groups || []) });
  };

  // Removing a group only unsets it on its tabs — nothing is closed. Its home comes
  // back as an ordinary tab, so the session in it stays reachable. The group's
  // memories go with the group: they belong to it, not to the worktree left behind.
  const removeGroup = (name: string) => {
    const latest = getDefaultStore().get(settingsAtom);
    const nextGroups = (latest.groups || []).filter((g: string) => g !== name);
    const tabs = (latest.tabs || []).map(normalizeTab);
    const home = groupHomeOf(tabs, name, latest.groups || []);
    const released = tabs.map((t) => {
      if (t.group !== name) return t;
      const { group: _g, ...rest } = t;
      if (!t.home) return rest as Tab;
      const { home: _h, hidden: _x, ...shown } = rest;
      return shown as Tab;
    });
    setSettings({ ...latest, groups: nextGroups, tabs: regroup(released, nextGroups) });
    if (home) void deleteGroupSessionData(home.path);
  };

  // Paths, not one tab: coloring a whole group has to land in one settings write.
  const setTabColor = (paths: string[], color: string | null) => {
    // A tab lives in either `tabs` or `pinned` (pinning moves it between them),
    // so apply the color change to both lists to cover the pinned case.
    const targets = new Set(paths);
    const applyColor = (t: Tab): Tab =>
      targets.has(t.path)
        ? color
          ? { ...t, color }
          : (() => { const { color: _omit, ...rest } = t; return rest as Tab; })()
        : t;
    const tabs = (settings.tabs || []).map(normalizeTab).map(applyColor);
    const pinned = (settings.pinned || []).map(normalizeTab).map(applyColor);
    setSettings({ ...settings, tabs, pinned });
  };

  const pinnedDirs = useMemo(
    () => (settings.pinned || []).map(normalizeTab).filter((t) => !t.hidden),
    [settings.pinned],
  );
  const pinnedPathSet = useMemo(
    () => new Set(pinnedDirs.map((p) => p.path)),
    [pinnedDirs],
  );

  // Pinning moves a tab out of the regular strip into `pinned` (hiding it as a
  // tab); unpinning moves it back. The two lists are mutually exclusive by path.
  const togglePin = (tab: Tab) => {
    const tabs = (settings.tabs || []).map(normalizeTab);
    const pinned = (settings.pinned || []).map(normalizeTab);
    const isPinned = pinned.some((p) => p.path === tab.path);
    if (isPinned) {
      setSettings({
        ...settings,
        pinned: pinned.filter((p) => p.path !== tab.path),
        tabs: regroup(tabs.some((t) => t.path === tab.path) ? tabs : [...tabs, tab], groups),
      });
    } else {
      setSettings({
        ...settings,
        tabs: tabs.filter((t) => t.path !== tab.path),
        pinned: pinned.some((p) => p.path === tab.path) ? pinned : [...pinned, tab],
      });
    }
  };

  const reorderPinned = (pinned: Tab[]) => {
    const hidden = (settings.pinned || []).map(normalizeTab).filter((t) => t.hidden);
    setSettings({ ...settings, pinned: [...pinned, ...hidden] });
  };

  const resultsList = Object.values(results).sort(
    (a: CommandResult, b: CommandResult) => (b.id || 0) - (a.id || 0),
  );

  // Stable identity so TabBar's per-tab worktree effect doesn't re-run (and
  // re-spawn git for every tab) on every unrelated App re-render. Pinned dirs
  // are filtered out so a pinned directory never also appears as a regular tab
  // (pinned is authoritative; also guards against stale tabs/pinned overlap).
  const normalizedTabs = useMemo(
    () => (settings.tabs || []).map(normalizeTab).filter((t) => !t.hidden && !pinnedPathSet.has(t.path)),
    [settings.tabs, pinnedPathSet],
  );

  const groupHomes = useMemo(() => {
    const tabs = (settings.tabs || []).map(normalizeTab);
    const homes: Record<string, Tab> = {};
    for (const g of groups) {
      const home = groupHomeOf(tabs, g, groups);
      if (home) homes[g] = home;
    }
    return homes;
  }, [settings.tabs, groups]);

  // Every home carries its group's instructions in .omp/APPEND_SYSTEM.md, so any omp
  // opened there — the card, its +, or `o` typed in the palette — is a group session.
  // Keyed on group→path so it reruns on load, a new home and a rename, not every write.
  const homeKey = Object.entries(groupHomes).map(([g, t]) => `${g}\0${t.path}`).join("\n");
  useEffect(() => {
    for (const [group, home] of Object.entries(groupHomes)) {
      refreshGroupHome(group, home.path).catch((err) =>
        console.error(`Group home ${home.path}: instructions not written`, err),
      );
    }
  }, [homeKey]);

  // Every other tab of a group with a home gets the group's memories prompt, so an omp
  // opened in a member can save memories too. A tab that stops being one (left the
  // group, closed, or its group lost its home) loses the prompt Bolt wrote there.
  const groupMembers = useMemo(
    () =>
      (settings.tabs || []).map(normalizeTab).flatMap((t): GroupMember[] => {
        const group = groupKey(t, groups);
        const home = group && !t.home ? groupHomes[group] : undefined;
        return group && home ? [{ group, homePath: home.path, path: t.path }] : [];
      }),
    [settings.tabs, groups, groupHomes],
  );
  const memberKey = groupMembers.map((m) => `${m.group}\0${m.homePath}\0${m.path}`).join("\n");
  const syncedMemberPaths = useRef<string[]>([]);
  useEffect(() => {
    const memberPaths = new Set(groupMembers.map((m) => m.path));
    const known = [
      ...syncedMemberPaths.current,
      ...[...(settings.tabs || []), ...(settings.pinned || [])].map((t) => normalizeTab(t).path),
    ];
    syncedMemberPaths.current = [...memberPaths];
    void syncGroupMembers(groupMembers, [...new Set(known)].filter((p) => !memberPaths.has(p)));
  }, [memberKey]);

  const allTabPaths = useMemo(
    () => [...pinnedDirs, ...normalizedTabs, ...Object.values(groupHomes)].map((t) => t.path),
    [pinnedDirs, normalizedTabs, groupHomes],
  );
  const tabStatuses = useTabBranchStatuses(allTabPaths, settings.directory);

  // Through the palette, like a tab click's `cd`, so a failure lands in the results.
  const startGroupSession = (group: string) => void wrappedSubmit(`tab session ${group}`, setCmd);

  // Re-focus input when loading finishes (unless a terminal has focus)
  useEffect(() => {
    if (!loading && !document.activeElement?.closest(".xterm")) {
      inputRef.current?.focus();
    }
  }, [loading]);

  // Live file search when typing "edit <query>" or "@<query>"
  useEffect(() => {
    const match = cmd.match(/^(?:edit\s+|@)(.+)/i);
    if (!match) {
      setResults((prev) => {
        if (!prev["fileSearch"]) return prev;
        const { fileSearch: _, ...rest } = prev;
        return rest;
      });
      return;
    }
    const query = match[1].trim();
    if (!query) return;

    const timer = setTimeout(async () => {
      try {
        let allFiles: string[];
        const cached = fileListCacheRef.current;
        if (
          cached &&
          cached.dir === settings.directory &&
          Date.now() - cached.ts < 5000
        ) {
          allFiles = cached.files;
        } else {
          try {
            const result = await window.cli.git(
              ["ls-files", "--cached", "--others", "--exclude-standard"],
              settings.directory
            );
            allFiles = (result.stdout || "")
              .split("\n")
              .map((l: string) => l.trim())
              .filter(Boolean);
            // Only the git list is query-independent and safe to cache
            fileListCacheRef.current = {
              dir: settings.directory,
              files: allFiles,
              ts: Date.now(),
            };
          } catch {
            // Not a git repo — fall back to find (query-specific, not cached)
            const result = await window.cli.run(
              "find",
              [".", "-type", "f", "-iname", `*${query}*`, "-not", "-path", "*/node_modules/*", "-not", "-path", "*/.git/*", "-not", "-path", "*/dist/*"],
              settings.directory
            );
            allFiles = (result.stdout || "")
              .split("\n")
              .map((l: string) => l.trim().replace(/^\.\//, ""))
              .filter(Boolean);
          }
        }
        const store = getDefaultStore();
        const mruList = store.get(mruListAtom);
        const groups = groupFileSearchResults(query, allFiles, mruList, settings.directory);
        setResults((prev) => ({
          ...prev,
          fileSearch: {
            type: "output" as const,
            key: "fileSearch",
            message: `Files matching "${query}"`,
            result: groups,
            directory: settings.directory,
            id: Date.now(),
          },
        }));
        setResultsOpen(true);
      } catch {
        // ignore search errors while typing
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [cmd, settings.directory]);

  const closeBookmarkView = useSetAtom(closeBookmarkViewAtom);
  const [sidebarVisible] = useAtom(sidebarVisibleAtom);
  const [sidebarMode] = useAtom(sidebarModeAtom);
  const [, switchWorkspace] = useAtom(switchWorkspaceAtom);

  const prevDirectoryRef = useRef(settings.directory);
  useLayoutEffect(() => {
    // What columnsStateAtom holds: parking the fleet's pages under prevDirectoryRef would overwrite that workspace.
    const prev = getDefaultStore().get(liveColumnsDirAtom) || prevDirectoryRef.current;
    const next = settings.directory;
    // enterFleetAtom parks the directory on home under the fleet; switching here would kick you off it.
    if (prev && next && prev !== next && !(prev === FLEET_DIR && next === settings.home)) {
      switchWorkspace({ from: prev, to: next });
      // The bm view hides the editor, so leaving it up after a cd would make a
      // sidebar tab click look like it did nothing.
      closeBookmarkView();
    }
    prevDirectoryRef.current = next;
  }, [settings.directory, switchWorkspace]);
  const { width: leftPaneWidth, handleDividerMouseDown } = useSplitPane(300);
  const { pr, loading: prLoading, prDirectory } = usePr(
    settings.directory,
    gitStatus.branches?.current
  );

  // usePr already pays for the active workspace, so useTabPrs skips that path
  // rather than spawning a second `gh pr view` on the same branch — it's handed
  // the landed result instead, and only once it has landed for THIS workspace:
  // mid-switch `pr` still belongs to the tab you left.
  const tabPrs = useTabPrs(
    allTabPaths,
    settings.directory,
    tabStatuses,
    prDirectory === settings.directory && !prLoading ? pr : undefined
  );

  // The active tab still reads from usePr: it carries `threads`, which the
  // cached copy doesn't.
  const prsByPath = useMemo(() => {
    const next = { ...tabPrs };
    if (prDirectory !== settings.directory) return next;
    if (pr) next[settings.directory] = pr;
    else if (!prLoading) delete next[settings.directory];
    return next;
  }, [tabPrs, pr, prLoading, prDirectory, settings.directory]);

  // Keyed on the paths, not the map — every usePr poll rebuilds prsByPath, and a
  // fresh array here would re-render the whole FLIP-animated row list for nothing.
  const setPrPaths = useSetAtom(prPathsAtom);
  const prPathsKey = Object.keys(prsByPath).sort().join("|");
  useEffect(() => {
    setPrPaths(prPathsKey ? prPathsKey.split("|") : []);
  }, [prPathsKey, setPrPaths]);

  return (
    <div className="h-screen flex flex-col" style={{ background: "var(--theme-bg)" }}>
      <div className="flex-1 flex overflow-hidden">
        {/* Left pane: tabs (top) · mode content (scrolls) · footer (bottom). Boxed like the terminal columns, flush to the window. */}
        {sidebarVisible && (
          <div
            className="flex flex-col flex-shrink-0 rounded-[12px] overflow-hidden"
            style={{ width: leftPaneWidth, background: "var(--theme-bg)", border: "1px solid color-mix(in srgb, var(--theme-fg) 9%, transparent)" }}
          >
            <SidebarTabs />
            <div className="relative flex-1 min-h-0">
              <BoltPalette
                results={resultsList}
                status={gitStatus}
                settings={settings}
                metadata={{ ports: ports.data }}
                loading={loading}
                run={(c: string) => submit(c, () => {})}
              />
              {sidebarMode === "workspaces" ? (
                <WorkspacesPanel
                  tabs={normalizedTabs}
                  pinned={pinnedDirs}
                  groups={groups}
                  onTabSetGroup={setTabGroup}
                  onGroupRemove={removeGroup}
                  groupHomes={groupHomes}
                  onStartGroupSession={startGroupSession}
                  currentDirectory={settings.directory}
                  portsByPath={ports.data}
                  onClosePort={closePort}
                  onTabClick={handleTabClick}
                  onTabRemove={requestRemoveTab}
                  onTabReorder={reorderTabs}
                  onPinnedReorder={reorderPinned}
                  onTabColorChange={setTabColor}
                  onTabPinToggle={togglePin}
                  onTabHide={hideTab}
                  onChipClick={handleChipClick}
                  prsByPath={prsByPath}
                  statuses={tabStatuses}
                />
              ) : sidebarMode === "search" ? (
                <SearchPanel />
              ) : (
                <FileTree />
              )}
            </div>
            <SidebarFooter
              currentBranch={gitStatus.branches?.current}
              branches={gitStatus.branches?.list || []}
              branchesLoading={branchesLoading}
              prUrl={pr?.url}
              prLoading={prLoading}
              locStats={gitStatus.locStats}
              onBranchSelect={(branch: string) =>
                wrappedSubmit(`go ${branch}`, setCmd)
              }
              onRunCommand={(cmd: string) => wrappedSubmit(cmd, setCmd)}
              resultsOpen={resultsOpen}
              onResultsOpen={() => setResultsOpen(true)}
              onResultsClose={() => setResultsOpen(false)}
              commandTriggerRef={commandTriggerRef}
              orphanedWorkspaces={orphanedWorkspaces}
              onOpenOrphan={openOrphanAsTab}
              onCloseOrphan={closeOrphan}
            />
          </div>
        )}

        {/* Divider + Editor panel */}
        {sidebarVisible && (
          <div
            className="group w-1 -mx-0.5 z-10 cursor-col-resize flex-shrink-0"
            onMouseDown={handleDividerMouseDown}
          >
            <div
              className="h-full w-px mx-auto opacity-0 group-hover:opacity-100 transition-opacity"
              style={{ background: "var(--theme-border)" }}
            />
          </div>
        )}
        <div className="relative flex-1 min-w-[300px] overflow-hidden">
          {bookmarkViewActive ? (
            <BookmarkView onOpenTab={openOrphanAsTab} />
          ) : showEmptyState ? (
            <EmptyState
              cmd={cmd}
              loading={loading}
              directory={settings.directory}
              onChange={onChange}
              onSubmit={handleSubmit}
              inputRef={resultsOpen ? undefined : inputRef}
              onRunCommand={(cmd: string) => wrappedSubmit(cmd, setCmd)}
            />
          ) : (
            <EditorPanel />
          )}
        </div>
      </div>
      <ResultsDropdown
        open={SHOW_RESULTS_DROPDOWN && resultsOpen}
        onClose={() => {
          setResultsOpen(false);
          inputRef.current?.blur();
        }}
        triggerRef={commandTriggerRef}
        cmd={cmd}
        loading={loading}
        directory={settings.directory}
        onChange={onChange}
        onSubmit={handleSubmit}
        onRecall={setCmd}
        inputRef={inputRef}
        query={cmd}
        settings={settings}
        status={gitStatus}
        results={resultsList}
        metadata={{ ports: ports.data }}
        onRunCommand={(cmd: string) => wrappedSubmit(cmd, setCmd)}
      />
      <HintOverlay />
      <BoltCompose />
      <PrStatusBox
        pr={prDirectory === settings.directory ? pr : null}
        loading={prLoading}
        directory={settings.directory}
        onRunCommand={(cmd: string) => wrappedSubmit(cmd, setCmd)}
      />
      <PaneOverlay />
      <WorkspaceOverlay
        onSwitch={(path) => void wrappedSubmit(`cd ${path} --absolute`, setCmd)}
        onClose={requestCloseTab}
      />
    </div>
  );
}

export default App;
