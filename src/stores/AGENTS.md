# AGENTS.md — stores

## Scope

State & persistence for **workspace directory tabs** (a tab = a CWD): where the list lives (`directoryStore.ts`) and the per-directory editor/terminal state a tab switch swaps (`editorStore.ts`). The tab *UI* and its mutation handlers live in `../components/App/` and `../App.tsx` — see `../components/App/AGENTS.md`. Editor tab *types* are in `../components/Editor/AGENTS.md`.

## Landmarks

- `directoryStore.ts:40` `settingsAtom` — the single read/write funnel for tabs. Write sets the base atom sync, then `await window.store.write("settings.json")`. **There is no dedicated workspace-tab atom**; tabs are `tabs` / `pinned` fields on one `Settings` object (`../types/app.ts:23`, which has an `[key:string]: any` index signature — new keys cost nothing).
- `directoryStore.ts:9` `loadSettingsAtom` — startup loader, and the only read-time normalizer/migration point.
- `../types/app.ts:1` `Tab` — `path` is identity (dedupe, active-check, close). No `id`, no `order`, no timestamps; **array position is the order**. `hidden: true` = soft close.
- `editorStore.ts` — `:1174` `switchWorkspaceAtom`, `:1618` `closeWorkspaceAtom`, `:1089` `workspacesAtom`, `:1095` `orphanedWorkspacesAtom`, `:183` `liveColumnsDirAtom`.
- **Terminal chip/label surface** — `editorStore.ts:1126` `WorkspaceTerminal` (exactly `sessionId`, `cwd`, `id` — the sidebar's *entire* per-terminal input), `:1132` `TermStatus`, `:1135` `TermInfo` (`{status, label}`; the label contract is in the comment above it), `:1139` `terminalStatusAtom`, `:1141` `termBg`, `:1152` `terminalsByWorkspaceAtom` (`collect` at `:1157`). A terminal tab's only human-readable field is `filePath` (reused as the **cwd**) — there is no `name`/`title` on `Tab`.
- `editorStore.ts:1237` `pruneDeadTerminalsAtom` (+ `pruneColumns` helper) — drops terminal tabs whose PTY the daemon no longer has, from `columnsStateAtom` **and** every `workspacesAtom` snapshot, and returns the dropped ids. Only a mounted `TerminalTab` hears `pty:exit`, so this is the *sole* thing that reaps a terminal that died in a background workspace. Driven by the status poll (`../App.tsx:155`), which decides deadness on **two consecutive** absences and never on a `null` (unreachable daemon) response.
- `editorStore.ts:1305` `SerializedTab` / `:1325` `serializeSession` / `:1423` `restoreSession` — the `session.json` contract.
- `editorStore.ts:1648` `renameTabPathAtom` — editor **file** tabs, not workspace tabs.
- `notesStore.ts` — bolt notes: global `.md` files in `<userData>/bolt-notes` (`window.store.path("bolt-notes")`). Not `notes/`, which holds the per-project notes from `notesCommand.ts` and `ChangesTab.tsx`. Newest `mtimeMs` first in `notesAtom`. Written by the `saveNote` MCP tool (`../hooks/useMcpBridge.ts:handleSaveNote`), same name = edit. Re-read by `../hooks/useNotesPoll.ts` every 3 s while any omp terminal exists. It polls instead of using `watch:start`, because that watcher is per directory with no refcount, so `EditorPanel` closing a note would stop it.
- `notesStore.ts` `Note.mentions` — `@handle`s parsed from the note text (`noteMentions`), re-read only when a file's mtime changes. They are `fleetStore.ts:hubTargetsAtom` handles: `@ws/<name>` for a named terminal, else `@ws/<sessionTag>` (4-char hash of the pty session id). Stable while the session lives; a fresh spawn after the daemon died gets a new id, so a new tag. `NotesStrip` highlights on the terminal handle or its workspace prefix.
- `notesStore.ts` `Note.from` — the signature `saveNote` appends as the file's last line, `— from @handle · repo (branch)` (`signNote` / `splitSignature`; built by `../hooks/useMcpBridge.ts:noteSignature` from `callerTerminal`). It lives in the text so it is pasted along with the note, and it is stripped before mentions are parsed so the sender is never a mention. Re-saving replaces it. Hand-written notes have none.

## Flow

Active tab is **derived**, never stored: `settings.directory === tab.path`.
`cd` → `setDirectory` → `setSettings({...,directory})` → `settingsAtom` write (persists) → `useLayoutEffect` (`../App.tsx:524-531`) → `switchWorkspaceAtom({from,to})` swaps `columnsStateAtom`/widths. **Switching never touches the tab list.**
Writers besides `../App.tsx`: `tabCommand.ts` (add/`rm`), `branchCommand.ts` (`-w` add, `-d` remove, `--rename` path rewrite), dead `deleteCommand.ts` — all touch `tabs` only, never `pinned`, each re-implementing the same legacy-string `normalize` inline.

## Persistence

`settings.json` in `app.getPath("userData")` (`GROVE_USER_DATA_DIR` overrides, `../main.js:22`) via atomic `write-json` (`../main.js:287`, `.tmp` + `rename`). **Eager, no debounce** — every `setSettings` rewrites the entire `Settings`. The 500 ms debounce + `beforeunload`/`visibilitychange`/`onSuspend` flush pattern exists only for the siblings: `session.json` (`editorStore`), `tree-state.json`, `mru.json`. Defaults are `{directory:"", home:""}` — no default tabs, first boot shows "No workspaces".
Only `file` and `terminal` editor tabs survive a restart; every other type is silently dropped, and a group left with zero survivors is dropped with its column width. Persisting a new type means extending all three of `SerializedTab` / `serializeSession` / `restoreSession`.

## Reuse

- Mutate tabs by writing `settingsAtom` — never invent a tab atom; persistence is free through the funnel. `bookmarks` is a sibling field on the same path.
- Directory-scoped editor state → `switchWorkspaceAtom` / `closeWorkspaceAtom`, keyed by path. `orphanedWorkspacesAtom` = has editor state, no tab.
- Per-path derived data → `../hooks/useTabBranchStatuses.ts:46` is the sanctioned shape (fetch-once-per-path + `cancelled` flag).
- Per-**terminal** derived data → key it by `sessionId` in a `terminalStatusAtom`-style record, or add it to `WorkspaceTerminal` + `collect` if it lives on `Tab`. Those are the only two channels into the sidebar chip. The richest existing per-terminal display is the `terminal -o` orphan list (`../services/commands/commandHandlers/terminalCommand.ts:32` + `../components/SwitchResults.tsx:597`) — copy that row shape instead of inventing one.
- `formatAge` (`../utils/timeUtils.ts`) is the repo's only elapsed-time formatter.

## Gotchas

- Anything mutating tabs **after** an await/`cd`/confirm must re-read `getDefaultStore().get(settingsAtom)`, not the captured closure. Two overlapping awaited writes are unordered on disk — last `rename` wins.
- `pinned`/`tabs` mutual exclusion is healed **only** at load (`directoryStore.ts:19-26`); `../App.tsx:402` and `keybindings.ts:266` both defensively re-filter, i.e. the invariant is trusted nowhere.
- Four independent re-implementations of "which tabs count and in what order": `normalizedTabs` (`../App.tsx:401`), `pinnedDirs` (`:358`), the ⌘1–9 list (`../services/keybindings/keybindings.ts:263-271`), `orphanedWorkspacesAtom`. Visibility/order work lands in all four.
- `session.json.activeDirectory` and `settings.directory` can disagree — two files, two unawaited loaders (`../App.tsx:99-108`), no ordering. `prevDirectoryRef` inits from settings, so **no `switchWorkspace` ever fires to reconcile them**: one workspace's tabs under another's directory.
- A corrupt `settings.json` silently resets every tab — `../main.js:269-285` returns `null` on `SyntaxError` as well as ENOENT.
- Legacy string tabs are never migrated on disk. A new read path that forgets `normalize` crashes on `t.path`.
- `branchCommand.ts:272-279` (worktree move) rewrites the tab's `path` but leaves `name` stale, and searches only `tabs` — a **pinned** worktree keeps a dead path.
- `home` is persisted but always recomputed from `window.env.homeDir()` on boot — dead weight on disk.
- **`terminalStatusAtom` is wholesale-replaced every 1.5 s** by the one poll in `../App.tsx:159-174`, and emptied when the last terminal closes. Any per-terminal string parked there from another source is clobbered within 1.5 s — renderer-originated values need their own atom.
- **That same poll now deletes tabs**, so anything that makes a session invisible to `pty:status` (`alive && pid` filter in `../main.js:589`) closes the terminal after ~3 s. A future daemon state where a session is legitimately alive but omitted from `status` must be added to the map, not left out.
- **Never gate the poll on the status map** (`hasTerminals` comes from `terminalsByWorkspaceAtom`, i.e. tabs): gating on statuses would let one empty response stop the poll that fills it.
- **`sessionId` is not a durable key.** Stable across `pty.respawn` and across a restart that *reattaches*, but a fresh spawn takes a new id — so a `Map<sessionId, …>` side table silently empties whenever the daemon was down.
- `filePath` doubles as cwd for terminal tabs, and `renameTabPathAtom` rewrites `filePath` by prefix for **all** modes — a worktree move mutates a terminal's cwd string while the live PTY keeps the old one.
- The terminal label needs **no** persistence: the next poll recomputes it, and `../App.tsx:171` fires one immediately when the first terminal appears. A genuinely persisted per-terminal string would need `SerializedTab` + `serializeSession` + `restoreSession` **and** `Tab` + its three construction sites.

## Why

- Tabs live in `Settings` rather than their own atom so persistence is one funnel and a tab is nothing but *persisted user intent*. That's also why fs-derived facts (created date, size) must **not** go on `Tab` — they'd go stale on disk. Fetch per-path in the component/hook instead.
- `liveColumnsDirAtom` exists because `settings.directory` and the live columns drift by one render (the swap is a `useLayoutEffect`, one paint behind). `terminalsByWorkspaceAtom:1153` is its only *reader*; `switchWorkspaceAtom:1195` and `loadSessionAtom:1556` write it.
- The terminal label is a **pre-joined string** from main (`../main.js:571`), not two fields — so a visual split (title bold, prompt muted) means splitting on `" · "` in the component, or widening `TermInfo`. See `../AGENTS.md`.
- `switchWorkspaceAtom` deletes `to` from the snapshots so one workspace's terminals can't render under two directories.
- `sessionReady` is set at the very end of `loadSessionAtom` so a restore can't be clobbered by its own debounced writes.
- `branch -w` writes `directory` + `tabs` in **one** `setSettings` (comment at `branchCommand.ts:359`) because split calls race — `_setDirectory` spreads a ref refreshed only in an effect.
