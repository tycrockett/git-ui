# AGENTS.md — stores

## Scope

State & persistence for **workspace directory tabs** (each tab = a working directory / CWD). Covers where the tab list lives and persists (`directoryStore.ts`), and the per-workspace editor/terminal state that switching a tab swaps in/out (`editorStore.ts`). The tab *UI* and its mutation handlers live in `../components/App/` and `../App.tsx` — see `../components/App/AGENTS.md`.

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
- `../types/app.ts:1` `Tab` = `{ name: string; path: string; color?: string; hidden?: boolean }`. `path` is identity (dedup, active-check, close all compare on it). `hidden:true` = soft-close. `../types/app.ts:23` `Settings` carries `tabs?`, `pinned?`, `bookmarks?`, `directory`, etc.

## Flow

- **Active tab is derived, not stored.** No `activeTab` field — active = `settings.directory === tab.path`. `settings.directory` is the single source of truth for the active workspace; tabs are shortcuts that drive it via `cd`.
- **Tab click → CWD → workspace swap**: `cd` command → `setDirectory` → `setSettings({...settings, directory})` → `settingsAtom` write (persists) → `useLayoutEffect` in `App.tsx` fires `switchWorkspaceAtom({from,to})` → editor/terminal state swaps. The tab *list* is untouched by switching.
- **A path lives in exactly one of `tabs` / `pinned`** — pinning moves it between the two lists.
- **Startup restore** (`loadSettingsAtom`): reads `settings.json`, resolves `directory` (stored or `window.env.homeDir()`), and **heals overlap** — builds a `pinnedPaths` set and filters those out of `tabs` (`directoryStore.ts:19-25`) so a path can't render in both strips. Legacy string tabs are normalized at read points (`normalizeTab`/`normalize`).

## Persistence

- Storage: `settings.json` via `window.store.write` → IPC `write-json` → `main.js` (atomic: write `.tmp` then `rename`, `JSON.stringify(…, null, 2)`).
- **Eager, no debounce**: every `setSettings` writes immediately. (Debounce exists only for sibling stores — `editorStore` session, `fileTreeStore`, `mruStore` — not for settings/tabs.)

## Reuse

- Mutate tabs by writing `settingsAtom` (via `setSettings`) — never invent a separate tab atom; persistence is free through the funnel.
- Directory-scoped editor/terminal state → drive `switchWorkspaceAtom` / `closeWorkspaceAtom`, keyed by path; read `orphanedWorkspacesAtom` for "has editor state but no tab".
- `bookmarks` (`Record<name,path>`) is a sibling `Settings` field with the same persistence path — independent of tabs.

## Extension points & constraints

- **New per-tab field** → add to `Tab` in `../types/app.ts`, set it in the `App.tsx` mutation handler, read it in `WorkspacesPanel`. It persists automatically (it's just settings).
- **Gotcha**: `settingsAtom` writes are async (`await window.store.write`) but the in-memory update is sync — reads immediately after a write see the new value. Handlers that run after a `cd`/confirm step must re-read `getDefaultStore().get(settingsAtom)` (not the captured closure) to avoid clobbering a concurrent `directory` change.
- **Gotcha**: `pinned` and `tabs` overlap is only healed on load; mutation handlers must keep the mutual-exclusion invariant (`togglePin` moves between them).
