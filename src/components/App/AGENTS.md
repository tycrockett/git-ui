# AGENTS.md — App components

## Scope

The left sidebar plus the command-palette overlay: the **workspace tab strip** (`WorkspacesPanel` — a *vertical card list*, not a horizontal tab bar), its right-click menu and per-tab git dot; the sidebar **header** (`SidebarTabs`) and **footer** (`SidebarFooter`); the **palette** (`ResultsDropdown` + `CommandInput`).
State & persistence for tabs → `../../stores/AGENTS.md`. Command pipeline → `../../services/commands/AGENTS.md`. Branch data layer → `../../services/git/AGENTS.md`. Editor tab types → `../Editor/AGENTS.md`.

## Landmarks

- `WorkspacesPanel.tsx:134` — the live strip. `renderWorkspace:388` (card) opens with the faint **`repo · age` metadata line** (`:431-439`, top-left, above the row) then `renderRow:293` (one row) → `BranchStatusIndicator:319`, name `:320`, `flex-1` spacer `:322`, port dot `:323-337`, worktree icon `:338`, ⌘N/close slot `:341-357`.
- `WorkspacesPanel.tsx:362` `renderTerminal` — the terminal chip. Its label is `info?.label?.trim() || fallback` (`:368`), where `info` is `terminalStatusAtom[sessionId]` and the fallback is the bare status word (`"claude working"`/`"working"`/`"idle"`, `:367`). **The `"title · last prompt"` string is composed in `../../main.js:571`, not here** — see `../../AGENTS.md` for the producer and `../../ptyd/AGENTS.md` for the shell half. Badge colour is `termBg(status)` (`:377`), `terminal-pulse` only when `status === "claude"` (`:376`), label span at `:381`, tooltip carries cwd + full label at `:372`.
- `WorkspacesPanel.tsx:35` `AnimatedTerminalList` — private; enter/exit height animation for nested terminal rows. `:186-193`/`:464` is the pinned-collapsed aggregate chip (priority claude > working > idle).
- `WorkspacesPanel.tsx:217-245` — the **one** per-tab async effect (worktree context + `getRepoName` + `window.file.stat`), keyed on `[tabs, pinned]` array identity.
- `WorkspacesPanel.tsx:510-591` `colorMenu` — right-click menu (Pin/Unpin, Hide, colors). `:494-509` `portTip` tooltip.
- `BranchStatusIndicator.tsx` — the dot **left** of the name. `null` when not in git (`:37`); color = remote tracking (conflict red → has-remote green → local amber, hardcoded hex, not theme vars); filled = clean, hollow = dirty; dashed border pre-first-commit; `buildTitle:8` tooltip.
- `CloseTabModal.tsx:19` — the app's **only** confirmation UI, and it is tab-shaped (`a` close all / `s` close tab / `d`+Esc cancel). Wired `App.tsx:637-638`.
- `ResultsDropdown.tsx:153` + `CommandInput.tsx` — the palette. **It renders no command list**: a bare `<form>`+`<input>` (59 lines, no suggestion UI), and the dropdown body is empty until `results.length > 0` (`:186`). Arrow-key nav DOM-scrapes `[data-selectable]` (`:77`) and `.click()`s (`:128`). Autocomplete lives in `../../hooks/useKeyboardShortcuts.ts:80-122`, not here.
- `OrphanedWorkspaces.tsx:16` — "Open Directories" dropdown; the cleanest popover template in the repo.
- `SidebarTabs.tsx:26` — sidebar **mode** switcher + the right-aligned `branch · repo` label (`:71-97`).
- `SidebarFooter.tsx` — bottom strip; branch button + branches dropdown behind `SHOW_BRANCH_PICKER = false` (`:42`), gating `:122`. `posAbove:49` is the repo's only viewport-clamped positioner.
- **Dead — do not edit expecting UI change**: `TabBar.tsx` (zero importers; has its own *different* green port dot), `StatusBar.tsx`, `ThemeSelector.tsx`.

## Flow

- **Tab list** ← `settings.tabs`/`settings.pinned`; `App.tsx` derives `normalizedTabs:401` and `pinnedDirs:358` and passes them as props. `WorkspacesPanel` calls **no store actions** — every mutation is a prop callback into `App.tsx` (`togglePin:369`, `hideTab:309`, `setTabColor:344`, `reorderTabs:339`, `reorderPinned:388`, `dropTabFromSettings:300`).
- **Switch**: card `onClick` (`:417`) → `handleTabClick` (`App.tsx:251`) → `wrappedSubmit("cd <path> --absolute")`. Active = `currentDirectory === tab.path` (`:294`, `:390`).
- **Close**: X (`:351`) or ⌘⇧X → `requestCloseTab` (`App.tsx:76`) → `CloseTabModal` → `handleCloseAll:325` (kills PTYs via `closeWorkspaceAtom`, then drops) or `handleCloseTabOnly:317` (drops tab, leaves an orphan).
- **Status dot**: `getBranchStatus` → `useTabBranchStatuses(allTabPaths, settings.directory)` (`App.tsx:410`, local `useState`, **no polling**) → `statuses` prop → `renderRow`. Refetch on: new path, active-path change, `gitStatusRefreshTriggerAtom` bump, window focus/visibility.
- **Reorder**: HTML5 drag, `handleDragStart:247` / `handleDragOver:252` / `handleDrop:260-286` / `handleDragEnd:288`. Cross-group drags rejected (`:274`).
- **Keys** (`../../services/keybindings/keybindings.ts`): ⌘1–9 `workspace.switchTab` (`:258`, pinned-then-regular, hidden filtered, runs the same `cd`), ⌘⇧X `workspace.closeTab` (`:248`), ⌘0 `pinned.toggle` (`:242`), ⌘B sidebar, ⌘T palette.

## Reuse

- `BranchStatusIndicator` handles the whole status→dot mapping; `useTabBranchStatuses(paths, activePath)` gets per-path git status without polling; bump `gitStatusRefreshTriggerAtom` instead of adding a poll.
- Tab card styling: `withAlpha` (`WorkspacesPanel.tsx:21`), `TAB_COLORS` (`:13`), `termBg` (`editorStore.ts:1141`).
- **No shared dropdown/menu component exists** — every menu is hand-rolled `fixed` + `z-50` + `--theme-bg-widget` + `document mousedown` dismissal. Best templates: `OrphanedWorkspaces.tsx` (adds global Escape), `../FileTree/ContextMenu.tsx:20` (clean `{label,action}[]` shape), `ResultsDropdown.tsx:75-138` (the only real arrow-key list nav), `SidebarFooter.tsx:49` (only clamped positioner).
- `../SwitchResults.tsx:233` `Branches` — the richer branch list, already does optimistic switching.
- New per-tab display field → join the existing `[tabs, pinned]` effect's `Promise.all` + a `Record<path,T>` state beside `createdAt` (`:156`). **Do not add a second pass.** New menu item → a `<button>` in `colorMenu` + a prop on `WorkspacesPanelProps` (`:115-132`) + an `App.tsx` handler wired at `:552-569`.
- **No "+" / add-tab affordance exists.** Tabs are born only from `tab`, `branch -w`, and `openOrphanAsTab` (`App.tsx:268`); plain `cd` creates nothing. `window.dialog.openDirectory` is the existing picker (bridged at `../../preload.js:50`, handler `../../main.js:1109`; no renderer caller left); note `tab` only ever adds the *current* dir, so an arbitrary path needs `setSettings`.
- **Dead-but-complete wiring you can revive instead of building**: `onTerminalClick` is declared (`:127`), destructured (`:146`) and never used; `App.tsx:257` `handleTerminalClick` + `attachExistingTerminalAtom` are fully implemented and unreachable. One `onClick` (with `stopPropagation`) at `:370` finishes it.

## Gotchas

- **Cost per tab**: the metadata effect spawns **three** async ops per tab (2 git child processes + 1 stat IPC) with no concurrency cap, on any `[tabs, pinned]` identity change — a color change or a drag re-runs it for every tab. This is why `App.tsx:401`/`:358` memoize (the comment there still credits the dead `TabBar`).
- **⌘N numbering caps at 9** — badge gated `index < 9` (`:352`), binding array `length: 9`. Tab 10+ is mouse-only, silently.
- **Drag indices collide when pinned is collapsed**: regular tabs are numbered `(pinnedCollapsed ? 0 : pinnedCount) + j` (`:487`) while collapsed pinned rows still render at `0..pinnedCount-1` (`:478`). `handleDrop` survives only by short-circuiting to a regular reorder when collapsed — correct today solely because collapsed rows are `0fr`-height and ungrabbable.
- **Reorder rebuilds from the visible subset** — `reorderTabs`/`reorderPinned` re-append hidden tabs afterwards. Any new field must survive that reconstruction.
- **Stale-closure clobber**: `reorderTabs`, `reorderPinned`, `setTabColor`, `togglePin` spread the *captured* `settings` and can revert a concurrent `cd`. The correct pattern is the `getDefaultStore().get(settingsAtom)` re-read used by `openOrphanAsTab:270`, `dropTabFromSettings:301`, `hideTab:310`, `handleCloseAll:331`.
- **Closing the active tab does not move the cwd** — `settings.directory` still points at the closed path, so nothing is highlighted while the tree/git keep targeting it. **Hiding the active tab makes it unreachable**: filtered out of the strip *and* skipped by `orphanedWorkspacesAtom`; it reappears only after you `cd` elsewhere.
- The created-date age string is computed at render with **no timer**, so it goes stale until something else re-renders the panel (usually `App.tsx:159-174`'s 1.5 s terminal poll — which stops entirely when no terminals exist). That poll is also why the whole strip re-renders on a cadence: `WorkspacesPanel` subscribes to `terminalStatusAtom` at **component** level (`:176`), so every card, metadata line and chip repaints every 1.5 s. `EditorGroup` deliberately avoids this by isolating the subscription in `TerminalTabInfo` — copy *that* if you add another status consumer.
- **The terminal chip label truncates early and silently.** Budget is roughly `paneWidth − 58px` (~242 px at the 300 px default, ~40 chars at `text-xs`) for a string that is `aiTitle · full user prompt`, untruncated upstream. The full text survives only in the `title` attribute (`:372`); the row has no spacer, so a second segment steals directly from the first.
- Non-zsh shells and pre-`~/.claude/sessions` Claude builds produce an **empty** label, so those chips permanently show the status word. That is the design, not a bug — see `../../ptyd/AGENTS.md`.
- A chip unmounts on `onTransitionEnd` for `grid-template-rows` (`:100-104`), backed by a 300 ms sweep of leftover `"exit"` rows (`:83-90`) — the event genuinely never fires for a row that exits before it ever opened (0fr→0fr), and such a row is *visible*, not hidden, because `overflow-hidden` is armed only while `animating` (`:106`). Don't drop the sweep; don't make the wrapper permanently `overflow-hidden` either (it would crop the Claude pulse's box-shadow).
- **A chip's existence now tracks PTY liveness.** `terminalsByWorkspaceAtom` is still tab-derived, but the 1.5 s poll prunes terminal tabs the daemon has lost (`../../stores/AGENTS.md` → `pruneDeadTerminalsAtom`), so a shell that dies in a background workspace disappears within ~3 s instead of lingering as an amber `idle` chip forever. `renderTerminal`'s `status ?? "idle"` fallback (`:391`) now only covers the window before the first poll lands.
- **Context menu has no viewport clamping** (`left:x / top:y` verbatim, `:514`) — a tab near the bottom opens it off-screen, and each added item worsens it. Same bug in `../FileTree/ContextMenu.tsx`. It's `z-50` and earlier in the DOM than `ResultsDropdown`, so an open palette paints over it.
- Re-right-clicking a *second* tab works only because bubble-phase `mousedown` (`:205`) fires before `contextmenu`; moving it to capture or to `click` would close the new menu instead of the old.
- `isGone` (`:297`, `status.exists === false`) pins the X visible, so a deleted-worktree tab looks permanently hover-active.
- The name is `truncate min-w-0` in a resizable pane; anything added to that row ellipsizes it sooner. The `flex-1` spacer at `:322` is load-bearing — it, not the name, holds the trailing icons right.
- **Tab/Space/Enter are swallowed globally** (`useKeyboardShortcuts.ts:69`) for anything outside Monaco/xterm and never reach the keybinding loop; input blur clears `cmd` after 150 ms (`App.tsx:420`) and an effect auto-closes the palette when `results` empties (`:436`).
- Dead CSS: `pinnedTabIn`/`pinnedTabOut` keyframes (`../../index.css:60-80`) have zero consumers.

## Why

- The strip's popovers are `fixed` rather than `absolute` because the strip is `flex-1 overflow-y-auto` (`:448`) and would clip them. Neither is portaled.
- Height transitions (pinned collapse, terminal rows) arm the `0fr↔1fr` transition only briefly around a real change, and toggle `overflow-hidden` only while animating, so incidental height changes don't animate and the Claude-active pulse's box-shadow can spill at rest.
- Per-tab repo names use `getRepoName` (walks up from `--git-common-dir`), **not** `getWorktreeContext`'s own field, so a tab pointing at a *subdirectory* reports the repo rather than the subdirectory — and so tab and header always agree.
- `Tab` carries no fs metadata on purpose; the created-date line fetches per-path in the component. Caveat: it's the **directory's** birthtime, so a worktree card reads "hours old" regardless of project age (`git rev-list --max-parents=0` is the answer if project age is ever wanted).
- The palette is mounted app-level (a plain sibling in `App`'s root, no portal/backdrop/focus-trap) so ⌘T works with the sidebar hidden; all its state is `useState` in `App.tsx`, so a palette-as-tab refactor must first lift it into a store (every non-file tab body is props-less and reads global atoms).
- `nonResultCommands` (`App.tsx:211`) is the seam between "palette output" and "editor tab output" — a new command that shouldn't pop the palette goes there.
- > Superseded (verified reverted, keep it that way): an earlier revision showed the **directory** basename in the header and animated it converging with the branch name via a starburst. Repo names essentially never equal branch names, so the collapse had no trigger; the state, the measurement effect, and all four keyframes are gone from `index.css`. Don't reintroduce them.
- `SHOW_BRANCH_PICKER = false` keeps the footer dropdown revivable rather than deleted; the duplicated `currentBranchInfo` derivation in `App.tsx:533-535` is the accepted cost. De-dupe only if the picker is deleted for good.
