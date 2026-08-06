# AGENTS.md — src root (process bridge)

## Scope

The main-process ↔ renderer bridge. Two surfaces documented here:
1. **Filesystem metadata** — what OS-level info about a file or directory can cross IPC, and where a directory creation date hooks in.
2. **The terminal label + status producer** — `pty:status`, which is where the `"title · last prompt"` string a terminal chip displays is actually *composed*. The daemon that feeds it is `ptyd/AGENTS.md`; the atoms and chips that consume it are `stores/AGENTS.md` and `components/App/AGENTS.md`.

Renderer-side consumers of the fs data live in `stores/` (`visualizeStore`, `fileTreeStore`).

## Terminal labels & status (`pty:status`)

- `main.js:576` `ipcMain.handle("pty:status")` — the only producer of `TermInfo`. Returns `Record<sessionId, {status, label, needsInput}>`, **`null` on any throw** and `{}` when the daemon has zero live sessions. That distinction is load-bearing: the renderer prunes terminals absent from the map (`stores/AGENTS.md`), so "daemon unreachable" must not read as "every session is gone".
- `main.js:534` `claudeInfo(pid)` — resolves `~/.claude/sessions/<pid>.json` → `{sessionId, cwd, status}`, dashes the cwd into a transcript path under `~/.claude/projects/`, reverse-scans that jsonl for the newest `aiTitle` and newest human prompt, and **joins them at `main.js:571`: `` `${title} · ${prompt}` ``**, falling back to title-only then prompt-only. Returns `{label, needsInput}`; only the label is cached on transcript `mtimeMs` (`:527`) — `needsInput` (`status === "waiting"`, the only one of `busy|shell|idle|waiting` that means claude is blocked on you — `idle` is a finished turn) comes from the registry file, which changes independently, so it is re-read on every poll including cache hits.
- `main.js:502` `promptFromUserRecord` — the prompt filter (skips `isMeta` slash-command expansions, `tool_result` carriers, `<…>` blocks, `Caveat:`).
- `main.js:613` — the label fork: Claude foreground → `claudeInfo`, otherwise the daemon's `s.lastCommand` (and `needsInput: false` — only Claude can ever set it).
- Status (`:601-610`) is **timestamp-based, not content-based**: one `ps -A` per poll for foreground-job detection (`tpgid !== pid`), Claude by `/claude/i` on argv, then `ACTIVITY_WINDOW_MS`/`PULSE_DELAY_MS` streaks (`:60-61`) decide `claude` vs `working` vs `idle`. No output is pattern-matched.
- Only per-session state main keeps: `lastOutputAt` (`:55`), `claudeActiveSince` (`:59`), `claudeLabelCache` (`:527`). Fed by the data forwarder (`:64-73`). **No output buffer** — bytes are stamped and forwarded verbatim.

## Filesystem metadata

- `main.js:885` `file:stat` — the single-path call (`exists, isFile, size, birthtimeMs, mtimeMs`). **Never throws**; the `catch` mirrors the shape zeroed. No `isDirectory` — callers infer `exists && !isFile`.
- `main.js:904` `file:readdir` / `main.js:925` `file:readdir-stats` — the batched pair; the second adds timestamps off the resolved symlink target. `readdir-stats` exists for the visualize picker's recency sort (`:923`).
- `preload.js:54-65` `window.file`, typed at `vite-env.d.ts:72-81`. Bare `ipcRenderer.invoke` — **not** routed through `invokeCli`, so the `{__cliError}` convention does not apply to `file:*`.

## Files & roles

The `// ---- File I/O handlers ----` block starts at `main.js:869`; the rest (`file:read/write/mkdir/rename/delete`) is a 30-second read. `file:stat` is what every "does this path exist / is it a dir" check uses, and all of them read only `exists`/`isFile`.

## Reuse

- **`birthtimeMs` already crosses IPC** — `file:readdir-stats` is a working, typed, bridged precedent. Copy its shape rather than inventing a new metadata payload.
- **Timestamps are always `number` ms, never `Date`**, everywhere in this codebase (`main.js:938-939`, `visualizeStore.ts:32-33`, the transcript mtime cache at `main.js:551`). Keep it.
- **The fallback idiom is `birthtimeMs || mtimeMs || 0`** — `visualizeStore.ts:41-43` `recencyKey`. Reuse it; birthtime is not populated on every filesystem.
- **The one elapsed-time formatter in the repo** is `formatAge(ms)` in `utils/timeUtils.ts` (via the `utils/index.ts` barrel): `s → m → h → d → mo → y`, two segments max. Two consumers — `components/SwitchResults.tsx` (orphan-terminal age, paired with a 1 s tick to keep it live) and `components/App/WorkspacesPanel.tsx` (workspace card). Don't write a second one.
- **Absolute dates**: no date dependency exists (`dayjs`/`date-fns`/`luxon` all absent) and no `Intl.DateTimeFormat` is used directly. House forms are `new Date(ms).toLocaleString()` for tooltips and `toLocaleDateString(undefined, {month:"short", day:"numeric", year:"numeric"})` for visible dates.
- **`pty:status` is the channel for anything per-terminal the UI must show.** It already polls and already forks the label two ways; adding a field there beats inventing a channel. A field that must survive an app restart cannot live here — see `ptyd/AGENTS.md`.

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
- **`pty:status` cost scales with the machine, not the terminal count**: one `ps -A` fork per 1.5 s poll (8 MB maxBuffer) plus, per Claude terminal whose transcript mtime moved, a full `readFile` + reverse scan of the jsonl. The ponytail note at `main.js:500` flags the missing tail cap.
- **`pty:status` returns `null` on any throw**, and the poll then leaves the last status in place rather than degrading every chip to amber `idle`. A real `{}` (daemon up, no sessions) still applies — and now also prunes.
- `claudeLabelCache` is **never evicted**, unlike `lastOutputAt`/`claudeActiveSince` which are cleaned on session exit (`main.js:76-77`).
- `ACTIVITY_WINDOW_MS` (1200) is shorter than the 1.5 s poll, so bursty output can flip `claude`↔`working` between polls. Nothing debounces it.
- **Two Claudes in one cwd** are disambiguated only by `~/.claude/sessions/<pid>.json`; if that file is absent (older claude) `claudeInfo` returns `{label: null, needsInput: false}` — the chip shows `"claude working"` and never outlines, even though the status is right.
- Claude prompts are **not** newline-stripped (zsh commands are, at `ptyd/daemon.js:99`), so a multi-line prompt reaches the DOM with raw `\n` — invisible under `truncate`, but the tooltip goes multi-line.
