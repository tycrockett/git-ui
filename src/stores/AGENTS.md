# AGENTS.md — stores

## Scope

State & persistence for **workspace directory tabs** (each tab = a working directory / CWD). Covers where the tab list lives and persists (`directoryStore.ts`), and the per-workspace editor/terminal state that switching a tab swaps in/out (`editorStore.ts`). The tab *UI* and its mutation handlers live in `../components/App/` and `../App.tsx` — see `../components/App/AGENTS.md`.

Also covers **editor tab session persistence** (which tab types survive a restart) — see "Editor tab persistence" below. The editor tab *model* and per-type rendering are documented in `../components/Editor/AGENTS.md`.

Also covers the **renderer-side consumers of OS filesystem metadata** (`birthtimeMs` / `mtimeMs` for a file or directory) — see "Filesystem metadata" below. The IPC surface that produces it is documented in `../AGENTS.md`.

## Files & roles

- `directoryStore.ts` (46 lines) — generic persisted-settings store. **There is no dedicated workspace-tab atom.** The tab list is just `tabs` / `pinned` fields on one `Settings` object.
  - `directoryStore.ts:6` `settingsBaseAtom` — private `atom<Settings>(DEFAULT_SETTINGS)`, module-scoped, not exported.
  - `directoryStore.ts:40` `settingsAtom` — the single read/write funnel. Read = `settingsBaseAtom`; **write** sets the base atom immediately (sync UI update) then `await window.store.write("settings.json", next)`. Every tab mutation goes through this (`setSettings`).
  - `directoryStore.ts:9` `loadSettingsAtom` — write-only async startup loader (see Flow).
- `editorStore.ts` — per-directory editor/terminal state, **keyed by path** (not by tab object):
  - `editorStore.ts:1174` `switchWorkspaceAtom` — `(get,set,{from,to})`; saves outgoing dir's columns/widths into `workspacesAtom`, restores incoming dir's saved state (or empty), sets `liveColumnsDirAtom = to`.
  - `editorStore.ts:1618` `closeWorkspaceAtom` — `(get,set,{path,activeDirectory})`; tears down a directory's editor/terminal state.
  - `editorStore.ts:1089` `workspacesAtom` — `Record<path, EditorColumns>` snapshot of each directory's editor layout.
  - `editorStore.ts:1095` `orphanedWorkspacesAtom` — derived; directories with open editor state but no tab (feeds "Open Directories").
  - `editorStore.ts:183` `liveColumnsDirAtom` — the directory whose columns are currently live.
  - `editorStore.ts:1648` `renameTabPathAtom` — rewrites open **editor file-tab** ids on path rename. NOT directory tabs.
- `../types/app.ts:1` `Tab` = `{ name: string; path: string; color?: string; hidden?: boolean }`. `path` is identity (dedup, active-check, close all compare on it). `hidden:true` = soft-close. **No `id`, no `createdAt`, no `order` field, and no filesystem metadata** — array position *is* the order. `../types/app.ts:23` `Settings` carries `tabs?`, `pinned?`, `bookmarks?`, `directory`, etc., plus an `[key: string]: any` index signature, so new `Settings` fields cost nothing type-wise.
- `visualizeStore.ts` — the **only** consumer of fs timestamps in the app. `VisualizeFileEntry` (`:29-34`), `recencyKey` (`:41-43`), `loadVisualizeDirectoryAtom` (`:121`). See "Filesystem metadata".
- `fileTreeStore.ts` — `type TreeChild` (`:3`) `{ name, isDirectory, isIgnored, isSymlink }`; `fetchChildrenAtom` (`:64-144`) calls `window.file.readdir` at `:75`. **No timestamps reach the tree.**

## Flow

- **Active tab is derived, not stored.** No `activeTab` field — active = `settings.directory === tab.path`. `settings.directory` is the single source of truth for the active workspace; tabs are shortcuts that drive it via `cd`.
- **Tab click → CWD → workspace swap**: `cd` command → `setDirectory` → `setSettings({...settings, directory})` → `settingsAtom` write (persists) → `useLayoutEffect` in `App.tsx` fires `switchWorkspaceAtom({from,to})` → editor/terminal state swaps. The tab *list* is untouched by switching.
- **A path lives in exactly one of `tabs` / `pinned`** — pinning moves it between the two lists.
- **Startup restore** (`loadSettingsAtom`): reads `settings.json`, resolves `directory` (stored or `window.env.homeDir()`), and **heals overlap** — builds a `pinnedPaths` set and filters those out of `tabs` (`directoryStore.ts:19-25`) so a path can't render in both strips. Legacy string tabs are normalized at read points (`normalizeTab`/`normalize`).

### Tab mutations from the command layer

`../App.tsx` is not the only writer. Four command handlers write `settings.tabs` directly — all of them go through the same `setSettings` funnel, and **all four touch only `tabs`, never `pinned`**:

| where | what |
|---|---|
| `../services/commands/commandHandlers/tabCommand.ts:49` | `tab` — pushes `{ name, path: context.directory }`. Name = `--name <x>` flag (`:34`) or `path.split("/").pop()`. Dedupes on path (`:36-38`). |
| `tabCommand.ts:19-24` | `tab rm` — filters the current directory out of `tabs`. |
| `branchCommand.ts:359-378` | `branch -w` / `-n -w` — auto-adds the new worktree, **inheriting `mainRepoPath`'s color** from either list (`:367-372`), and sets `directory` + `tabs` in **one** `setSettings` (`:378`). The comment at `:359` says a separate `setDirectory` + `setSettings` would race. |
| `branchCommand.ts:71-74` / `:169-172`, `deleteCommand.ts:62-65` / `:94-99` | branch/worktree deletion — filters the path out of `tabs`. `branchCommand`'s modal path (`:162-166`) instead defers to `requestCloseTab` → `dropTabFromSettings` in `App.tsx`. |
| `branchCommand.ts:272-279` | `git worktree move` — rewrites the matching tab's **`path`** in place. |

Every one of them re-implements the same legacy-string `normalize` helper inline.

## Filesystem metadata (`birthtimeMs` / `mtimeMs`)

Two surfaces read OS timestamps: `visualizeStore` (sorts, renders nothing) and the workspace tab strip's created-date line, which fetches per-path in the component rather than through a store — see `../components/App/AGENTS.md`.

- `visualizeStore.ts:121` `loadVisualizeDirectoryAtom` → `window.file.readdirStats(dir)` → maps to `VisualizeFileEntry { name, path, birthtimeMs, mtimeMs }` (`:29-34`, `:145-152`) → sorts by `recencyKey(e) = e.birthtimeMs || e.mtimeMs || 0` (`:41-43`). The UI (`../components/Editor/VisualizeSidebar.tsx:255-285`) only badges index 0 as "recent".
- `visualizeStore.ts:127-134` feature-detects `typeof window.file.readdirStats !== "function"` and surfaces *"Restart the app to enable the file picker (the preload bridge was updated)"* — the house pattern for a preload bridge that predates the running app instance.
- `fileTreeStore.ts:75` uses plain `window.file.readdir`, so `TreeChild` (`:3`) carries **no** timestamps. Widening the tree means swapping that call for `readdirStats` and adding the fields to `TreeChild`.
- `window.file.stat` returns `{ exists, isFile, size, birthtimeMs, mtimeMs }` — no `isDirectory`; callers infer it as `exists && !isFile` (`../utils/directoryUtils.ts:42-43`). It is the single-path metadata call; `readdirStats` is the batched one. See `../AGENTS.md`.
- `../utils/timeUtils.ts` — `formatAge(ms)`, the repo's only elapsed-time formatter, exported through the `../utils/index.ts` barrel.

## Persistence

- Storage: `settings.json` in `app.getPath("userData")` (overridable via `GROVE_USER_DATA_DIR`, `../main.js:22`), via `window.store.write` → IPC `write-json` → `../main.js:287` (atomic: write `.tmp` then `rename`, `JSON.stringify(…, null, 2)`).
- **Eager, no debounce**: every `setSettings` writes the **entire** `Settings` object immediately. (Debounce exists only for sibling stores — `editorStore` session at 500 ms, `fileTreeStore`, `mruStore` — not for settings/tabs.)
- On-disk tab shape:
  ```json
  { "directory": "/abs/active/path", "home": "/Users/you",
    "tabs":   [{ "name": "builder", "path": "/abs/path", "color": "#60a5fa", "hidden": true }],
    "pinned": [{ "name": "grove",   "path": "/abs/path2" }] }
  ```
- Defaults are `{ directory: "", home: "" }` (`directoryStore.ts:4`) — **no default tabs**; first boot shows "No workspaces".
- `home` is persisted but always recomputed from `window.env.homeDir()` on boot (`directoryStore.ts:12,33`), so the on-disk value is dead weight.
- **A corrupt `settings.json` silently resets you.** `../main.js:269-285` returns `null` on `SyntaxError` as well as ENOENT, so a malformed file drops every tab with no error surfaced.
- Legacy string tabs are **never migrated on disk** — only normalized at each read point. Any new read path that forgets `normalize` crashes on `t.path`.

## Editor tab persistence (`editorStore.ts`)

**Only `file` and `terminal` tabs survive a restart. Every other tab type is silently dropped.**

`SerializedTab` (`editorStore.ts:1305-1307`) is exactly:

```ts
| { mode: "file"; filePath: string }
| { mode: "terminal"; cwd: string; scrollback?: string; daemonSessionId?: string }
```

`serializeSession` (`:1325`) keeps only those two (`:1332-1343`); anything else falls into the `else if (i < group.activeIndex) activeOffset++` branch (`:1344`), which merely shifts `activeIndex` down. A group left with **zero** serializable tabs is dropped entirely (`:1348`) — including its persisted column width. So a `settings` / `visualize` / `changes` / `debug` / `image` / `diff` tab vanishes on relaunch, and always has.

- Save path: `store.sub(columnsStateAtom, debouncedSaveSession)` (`../App.tsx:129`) → **500 ms debounce** (`:1413`) → `window.store.write("session.json", …)`. Flushed on `beforeunload`, `visibilitychange→hidden` (`:1417-1420`), and `lifecycle.onSuspend` (`../App.tsx:133`).
- Gated on `sessionReady`, set only at the very end of `loadSessionAtom` (`:1575`), so a restore can't be clobbered by its own writes.
- On-disk shape: `{ activeDirectory, active, workspaces: Record<dir, SerializedSession> }` (`:1319`), with a legacy fallback at `:1535`.
- Terminal respawn: `loadSessionAtom` calls `window.pty.list()` (`:1527`), prefers `pty.attach(daemonSessionId)` (replay → `pendingScrollback`, `:1436-1441`), falls back to `pty.spawn(cwd)` + the 100-line saved scrollback (`:1443-1447`), then `pty.reconcile(keepIds)` (`:1574`) to GC orphans. Wake-from-sleep goes through `respawnAllTerminals` (`../components/Editor/TerminalTab.tsx:37`), which pings first and only respawns if the daemon died.
- **To persist a new tab type** you must extend all three: `SerializedTab`, `serializeSession`, and `restoreSession` (`:1423` — its `else` branch assumes a file path and calls `window.file.read`).
- `columnsStateAtom` is swapped per workspace directory by `switchWorkspaceAtom` (`:1174`), so directory A and directory B can each hold their own panel tab of the same type — while their bodies read the *same* global atoms, since non-file tab components are props-less.

## Reuse

- Mutate tabs by writing `settingsAtom` (via `setSettings`) — never invent a separate tab atom; persistence is free through the funnel.
- Directory-scoped editor/terminal state → drive `switchWorkspaceAtom` / `closeWorkspaceAtom`, keyed by path; read `orphanedWorkspacesAtom` for "has editor state but no tab".
- `bookmarks` (`Record<name,path>`) is a sibling `Settings` field with the same persistence path — independent of tabs.

## Extension points & constraints

- **New per-tab field** → add to `Tab` in `../types/app.ts`, set it at every birth site (`tabCommand.ts:49`, `branchCommand.ts:373`, `App.tsx:268` `openOrphanAsTab`), mutate it in an `App.tsx` handler **applied to both `tabs` and `pinned`**, read it in `WorkspacesPanel`. It persists automatically (it's just settings). Migration of old shapes, if any is needed, belongs in `loadSettingsAtom` — the only read-time normalizer.
- **New non-per-tab metadata** (e.g. a tab-group registry) → a new optional key on `Settings` (`../types/app.ts:23`) beside `bookmarks`; same free persistence via the index signature.
- **Derived-from-the-filesystem per-tab data** (creation date, size, …) does **not** belong on `Tab`. `Tab` is persisted user intent; fs facts go stale on disk. Fetch them per-path in a hook keyed on the path list — `../hooks/useTabBranchStatuses.ts:46` is the sanctioned shape (fetch-once-per-path + `cancelled` flag, keyed by `paths.join("|")`), and `../components/App/WorkspacesPanel.tsx:211-237` is the in-panel variant.
- **Gotcha**: `settingsAtom` writes are async (`await window.store.write`) but the in-memory update is sync — reads immediately after a write see the new value. Handlers that run after a `cd`/confirm step must re-read `getDefaultStore().get(settingsAtom)` (not the captured closure) to avoid clobbering a concurrent `directory` change. Two overlapping `await`ed writes are unordered on disk (last `rename` wins).
- **Gotcha**: `pinned` and `tabs` overlap is only healed on load; mutation handlers must keep the mutual-exclusion invariant (`togglePin` moves between them). `App.tsx:402` and `keybindings.ts:266` both defensively re-filter, i.e. the invariant is not actually trusted anywhere.
- **Gotcha**: four separate places independently re-implement "which tabs count" — `normalizedTabs` (`../App.tsx:401`), `pinnedDirs` (`:358`), the ⌘1–9 visible list (`../services/keybindings/keybindings.ts:263-271`), and `orphanedWorkspacesAtom` (`editorStore.ts:1095-1123`). Anything affecting visibility or order has to land in all four.
- **Gotcha**: `session.json` and `settings.json` can disagree about the active directory. `session.json.activeDirectory` (`editorStore.ts:1400`) is written from `settings.directory`, but on boot `loadSessionAtom` feeds it only into `liveColumnsDirAtom` (`:1556`) while `settings.directory` comes from `settings.json`. Two files, two independent loads, no ordering guarantee between them at `../App.tsx:101-104`.
- **Gotcha**: `branchCommand.ts:272-279` (worktree move) rewrites the tab's `path` but leaves `name` stale, and searches only `tabs` — a **pinned** worktree keeps a dead path after a rename.
