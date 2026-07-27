# AGENTS.md — src root (process bridge)

## Scope

The main-process ↔ renderer bridge, specifically the **filesystem-metadata surface**: what OS-level info about a file or directory (`isFile`, `size`, `birthtime`, `mtime`) can cross IPC today, how it gets there, and where a **directory creation date** would hook in.

Renderer-side consumers of that data live in `stores/` (`visualizeStore`, `fileTreeStore`) — see `stores/AGENTS.md`.

## Files & roles

- `main.js` — all `ipcMain.handle` registrations. The `// ---- File I/O handlers ----` block starts at `main.js:869`.
  - `main.js:885` `file:stat` — `fs.stat(filePath)` (follows symlinks) → `{ exists, isFile, size, birthtimeMs, mtimeMs }`. **Never throws**: the `catch` returns the same shape zeroed/false. No `isDirectory` — callers infer it as `exists && !isFile`.
  - `main.js:904` `file:readdir` — per-entry `lstat`, resolves symlinks via `fs.stat` to decide `isDirectory` → `{ name, isDirectory, isSymlink }[]`. Per-entry `catch` → all-false shape.
  - `main.js:925` `file:readdir-stats` — same resolution **plus `birthtimeMs` + `mtimeMs`** off the resolved target → `{ name, isDirectory, isSymlink, birthtimeMs, mtimeMs }[]`. Per-entry `catch` → zeros. The header comment (`:923`) states its reason for existing: recency sort for the visualize file picker.
  - Other file handlers: `file:read` (`:871`, throws raw), `file:write` (`:875`), `file:mkdir` (`:880`), `file:rename` (`:894`), `file:delete` (`:899`).
- `preload.js:54-65` — `window.file` bridge. Exactly: `read, write, mkdir, stat, readdir, readdirStats, rename, delete`. Bare `ipcRenderer.invoke`; **not** routed through `invokeCli` (`preload.js:4-11`), so the `{ __cliError: true, message }` convention does **not** apply to `file:*`.
- `vite-env.d.ts:72-81` — the `Window.file` type block. Both `stat` (`:76`) and `readdirStats` (`:78`) carry `birthtimeMs`/`mtimeMs`.

## Flow

```
renderer  window.file.readdirStats(dir)      // preload.js:61
   → ipcRenderer.invoke("file:readdir-stats")
   → main.js:925  fs.readdir + per-entry lstat/stat
   → [{ name, isDirectory, isSymlink, birthtimeMs, mtimeMs }]
   → stores/visualizeStore.ts:121 loadVisualizeDirectoryAtom (the only consumer)
```

`file:stat` is the call every "does this path exist / is it a dir" check uses (`utils/directoryUtils.ts:42`, `terminalCommand.ts`, `editCommand.ts`, `notesCommand.ts`, `snippetsCommand.ts`, `components/Editor/ChangesTab.tsx`). All of them read only `exists` / `isFile`.

## Reuse

- **`birthtimeMs` already crosses IPC** — `file:readdir-stats` is a working, typed, bridged precedent. Copy its shape rather than inventing a new metadata payload.
- **Timestamps are always `number` ms, never `Date`**, everywhere in this codebase (`main.js:938-939`, `visualizeStore.ts:32-33`, the transcript mtime cache at `main.js:551`). Keep it.
- **The fallback idiom is `birthtimeMs || mtimeMs || 0`** — `visualizeStore.ts:41-43` `recencyKey`. Reuse it; birthtime is not populated on every filesystem.
- **The one elapsed-time formatter in the repo** is `formatAge(ms)` in `utils/timeUtils.ts` (exported via the `utils/index.ts` barrel) → `"45s"` / `"12m"` / `"3h 20m"` / `"4d 6h"`. Two consumers: `components/SwitchResults.tsx` (orphan-terminal age, paired with a 1s `setInterval` tick to keep it live) and `components/App/WorkspacesPanel.tsx` (workspace created date). Don't write a second one.
- **Absolute dates**: no date dependency exists (`dayjs`/`date-fns`/`luxon` all absent from `package.json`) and no `Intl.DateTimeFormat` is used directly. The house forms are `new Date(ms).toLocaleString()` for tooltips and `toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })` for the visible date.

## Extension points & constraints

**Single-path metadata → extend `file:stat`. Don't add a channel.** That's how the workspace-tab created date landed: two lines in the handler + the type widened, `preload.js` untouched (which matters — see the restart gotcha). Every pre-existing `file.stat` caller read only `exists`/`isFile`, so it was purely additive. Keep both return sites in sync — the `catch` mirrors the success shape zeroed, so callers never see `undefined` on the error path.

Alternatives, and why not:
- *`readdirStats(dirname(D))` + find `name === basename(D)`* — no main-process change at all, but costs a full listing of the parent. Fine for a one-off; wrong for a parent with thousands of entries.
- *New channel:* only justified for **batched** stats, and `file:readdir-stats` already is that channel. To put timestamps in the file tree, point `fetchChildrenAtom` (`stores/fileTreeStore.ts:75`) at `readdirStats` and widen `TreeChild` (`stores/fileTreeStore.ts:3`) — see `stores/AGENTS.md`.

### Gotchas

- **`fs.Stats` cannot cross IPC.** It's a class instance; structured clone strips `isDirectory()`/`isFile()`. That is exactly why both readdir handlers pre-compute booleans (`main.js:913`, `:936`). Return primitives.
- **birthtime is not universally populated.** macOS APFS/HFS+ is reliable; on Linux ext4 Node often reports ctime or epoch 0. The `|| mtimeMs || 0` chain is load-bearing, not defensive noise.
- **Semantic caveat for "directory creation date" in this app specifically:** for a git worktree or a fresh clone, birthtime is when the checkout landed on disk, not project age. This repo is worktree-heavy (`WorkspacesPanel.tsx` flags worktree tabs), so `~/.worktrees/…` dirs read as minutes old. If project age is what's wanted, that's `git rev-list --max-parents=0 --format=%ct HEAD` via `window.cli.git`, not `fs.stat`.
- **`file:stat` follows symlinks; `file:readdir*` `lstat` first, then resolve** (`main.js:911-913`, `:933`). A symlinked directory reports the **target's** birthtime.
- **Errors:** `{ __cliError: true, message }` is a `cli:*`-only convention (`main.js:199-207` `wrapCliHandler`). A throw from a `file:*` handler surfaces in the renderer as a raw rejected promise with Electron's mangled `"Error invoking remote method 'file:stat'…"` text. Follow `file:stat`'s return-a-shape convention instead of throwing.
- **Preload edits require a full app restart** — vite dev reload does not re-evaluate `preload.js`. The existing precedent is `visualizeStore.ts:127-134`, which feature-detects `typeof window.file.readdirStats !== "function"` and shows *"Restart the app to enable the file picker (the preload bridge was updated)."* Extending `file:stat` sidesteps needing that guard at all.
- **`CLAUDE.md` says ESM-only in `src/`**, but `main.js` and `preload.js` genuinely use `require` — they're bundled by separate vite configs. Match the file you're editing, not the doc.
