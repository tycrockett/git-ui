# AGENTS.md — commands

## Scope

The command execution pipeline behind the palette: parse → registry → handler → result. Covers what a handler can emit, the two output destinations (palette card vs. editor tab), the help/autocomplete catalog, and **the commands that create/remove workspace tabs or change the active CWD**.

Palette *UI* → `../../components/App/AGENTS.md`. Tab state & persistence → `../../stores/AGENTS.md`. Editor tab types → `../../components/Editor/AGENTS.md`.

## Landmarks

- `commandRegistry.ts:29` `createCommandRegistry` — a flat `Record<string, CommandHandler>`, **27 entries**, rebuilt on every call. No aliases, no fuzzy matching, no metadata. `type` (`"git" | "built-in" | "terminal"`) is decorative; nothing branches on it.
- `commandExecutor.ts:6` `executeCommand` — `git` passthrough → `/custom` → registry lookup. **Unknown command = silent no-op** (`:16-21`, no `else`).
- `commandHandlers/*.ts` — **25 files**, three of them dead (`deleteCommand.ts`, `resetCommand.ts`, `worktreesCommand.ts`; the first is a pre-modal copy of `deleteBranch` and the obvious wrong file to edit).
- `commandParser.ts:6`, `commandContext.ts:7`, `helpMetadata.ts:42` `helpGroups` (the palette's catalog — name/description/icon/flags), `../../components/Help.tsx:3`.
- `../../types/commands.ts:32` `FullCommandContext` — carries `directory`, `args`, `settings`, `setDirectory`, `setSettings`, `requestCloseTab`, `add`, `setResults`, `setStatus`, `setCmd`. Base half at `../git/gitUtils.ts:3`.
- `../../hooks/useCommandExecution.ts:50` `submit`; `:18` `directCommand` (the `:foo` PTY escape hatch).
- `../../components/SwitchResults.tsx:796` `Results` — type dispatch plus ~15 private result views in the same file.

## Flow

`submit` → bump `runIdRef` (staleness guard `:75-76`) → `@foo` → `edit foo` → `parseCommand` → `createCommandContext(directory, args, settings, …)` (`:109-124`) → clear input → `:`-prefix goes to `directCommand` and returns → else `createCommandRegistry()` + `executeCommand`. `finally` (`:164-203`): bail if stale, **re-read directory from `settingsAtom`**, refresh branches + gitStatus, clear `cmd`.

Handlers never touch React — `context.add(item)` → `_setResults` (`:92-107`): `metadata` fires `ports.update()`, `status` merges into `gitStatus`, always `results[item.key] = {...item, id: Date.now()}`. **Replace-by-key, not a log**; `App.tsx:393` sorts by `id` desc.

### Workspace-tab / CWD commands

| command | handler | effect |
|---|---|---|
| `tab`, `tab --name x`, `tab rm` | `tabCommand.ts:13` | the only dedicated tab command; adds/removes `context.directory` in `settings.tabs`, dedupes on path. **Never touches `pinned`, never changes `directory`.** No rename path — a re-run on an existing tab early-returns "already in tabs". |
| `cd <path>`, `..` | `directoryCommand.ts:12` → `../../utils/directoryUtils.ts:22` | **the workspace-switch path.** `window.file.stat` then `setDirectory`. Creates no tab. |
| `bm go <name>` | `bookmarkCommand.ts:25` | switches CWD with **zero path validation** (no `stat`, unlike `cd`). |
| `branch -w` | `branchCommand.ts:326-386` | creates the worktree, then adds the tab **and** switches in one `setSettings` (`:378`), inheriting the main repo's color from either list. |
| `branch <name>` | `branchCommand.ts:387` | `checkoutBranch` can return `cd-to-main`/`cd-to-worktree`, so **plain branch selection also switches workspace**. |
| `branch -d` | `branchCommand.ts:35-186` | four separate tab/dir mutations; the worktree path defers to `requestCloseTab`. |
| `branch --rename` | `branchCommand.ts:262-293` | `git worktree move` + rewrites the tab's `path` in place. |
| `terminal` | `terminalCommand.ts:78` | PTY tab inside the *current* workspace's columns. |

Downstream of a CWD change: `switchWorkspaceAtom` (via `App.tsx:524`), `useGitStatus`, `useTabBranchStatuses`, `FileTree` (fetches children, deliberately does **not** reset tree cache), `ChangesTab`, Monaco definitions/gutter/blame, `Breadcrumbs`, file typeahead, `orphanedWorkspacesAtom`, `window.mcp.setWorkspace`. Does **not** react: `usePorts` (dir in a ref on purpose), `searchResultsAtom`, `treeStateAtom`, `mruListAtom`, palette results.

## Reuse

- `getFlag(context, "--long", "-s")` / `getFlags` (`../git/gitUtils.ts:14,34`) — sanctioned arg parsing; handles `--flag=value` and `--flag value`. Never hand-roll `args.includes()` (`tabCommand.ts:4` has its own private copy — don't add a third).
- `context.add({type, key, …})` — the single handler → UI channel. `key` is identity; `type` picks the renderer.
- `data-selectable` on a clickable row buys keyboard list nav (`ResultsDropdown.tsx:77`) **and** hint-mode targeting (`../hintScanner.ts`) free.
- `helpGroups` — a command list / fuzzy picker should read this, not re-enumerate the registry (which has no descriptions or icons).
- Editor-opening atoms `openFileAtom` / `openDiffAtom` / `openTerminalAtom` / `openChangesAtom` / `openSettingsAtom` (`../../stores/editorStore.ts`) — call these from a handler rather than inventing a surface.
- `gitStatusRefreshTriggerAtom`, `groupFileSearchResults`, `highlightMatches`, and the run-id staleness guard are all existing shared pieces.

## Extension points

- **New command**: handler file + entry in `createCommandRegistry` (`commandRegistry.ts:30`, copy the `tab` entry at `:85-90`) + a `helpGroups` entry (workspace commands live in the **"Navigation"** group, `helpMetadata.ts:99-143`) + optional `Help.<name>`. Both catalog edits are required or the command is invisible to autocomplete. If it shouldn't pop the palette, add it to `nonResultCommands` (`../../App.tsx:211`).
- **New `branch` subcommand**: one arm of the first-match-wins `else if` chain (`branchCommand.ts:245-407`) — no registry change. Order matters (`-p` is tested before `-d`, so `branch -dp` prunes).
- **New result kind**: extend `CommandResult["type"]` and add a branch in `Results`.
- A tab-only mutation needs just `context.setSettings`; a *switch* needs `context.setDirectory`; doing **both** must be one combined `setSettings` — see Why.

## Gotchas

- **`context.directory` and `context.settings` never update.** Both are submit-time snapshots (`useCommandExecution.ts:110`). After `setDirectory`, further `exec`/`gitCommand` calls in the same handler still run in the *old* cwd — `branchCommand` builds `{...context, directory: mainDir}` (`:67,126,181`) rather than trusting it. Copy that.
- **`context.setDirectory` is staleness-guarded; `context.setSettings` is not** (`:88` vs `:118`). A slow command's `setSettings` landing after a newer `cd` stomps the newer directory.
- **The post-command `getStatus()` is the pre-switch closure.** `useGitStatus`'s `currentDirRef` guards discard the stale result everywhere **except the `catch`** — so `branch -d` deleting the cwd writes `{inGit:false}` for the *new* valid workspace, blanking the footer until the next refresh.
- `directCommand`'s 300 ms `setTimeout` before writing to the PTY is unguarded by the run id — a `cd` in that window doesn't cancel it, and the line lands in a PTY spawned at the previous directory.
- **`branch -d <name>` ignores `<name>`** and deletes the branch you're standing on; all four delete sites use `git branch -D`, so there is no safe/force distinction to preserve. `getDefaultBranch` is on its critical path unconditionally and **throws** on a fresh/remoteless repo.
- `git`-type commands (`branch`, `commit`, `sync`, `status`, `stash`) are unguarded — non-repo failures surface only as raw git stderr in an `error-<id>` card. `cd`/`bm go` into a non-git dir is fine by design (main-process `runCommand` converts "not a git repository" to `{notGitRepo:true}`).
- `bm go` doesn't `stat`, so a bookmark to a deleted worktree switches the app into a nonexistent cwd and every later `window.cli.run` rejects.
- **A PTY's cwd is fixed at spawn and never re-cwd'd.** `terminalsByWorkspaceAtom` groups terminals by *which workspace's column state holds the tab*, not by the shell's real cwd — a terminal you `cd`'d elsewhere still lists under its original workspace, with a now-wrong cwd used for link resolution and respawn.
- **`submit` is the workspace-switch path** for tab clicks, ⌘1-9 and orphan restore — anything added to `submit` or its `finally` runs on *every* switch (currently 3-6 git spawns, plus the strip's per-tab effect).
- Search results and the palette's `results` survive a switch untouched; clicking a stale row opens a path from the previous workspace. `resetTreeAtom` exists for this class of cleanup and has zero callers.
- Dead: result types `"diff"`/`"interactive"` are declared but never produced; `isCopiable` is rendered but never set; `hide: true` is set three times and read nowhere.

## Why

- **`setDirectory` + `setSettings` clobber each other**, which is the single trap any new "create a tab and switch to it" command falls into. `_setDirectory` spreads `settingsRef.current`, a ref refreshed only in an effect — so `setDirectory(x)` then `setSettings({...context.settings})` reverts the directory, and the reverse order loses the tab write. `branch -w` combines them into one call (comment at `branchCommand.ts:359`); do the same.
- Work deferred behind `CloseTabModal` runs **after** `submit`'s `finally`, so it must bump `gitStatusRefreshTriggerAtom` itself and must never throw (`branchCommand.ts:127-155` is the pattern).
- `requestCloseTab` → `CloseTabModal` is the app's only confirm UI and it is tab-shaped. There is no generic yes/no; one would need a new modal threaded through `commandContext.ts:11-19` and `App.tsx:183-193`. The cheap existing convention is `-v`'s: emit a `type:"error"` card naming the bypass flag, then `return`.
- `deleteBranch` lives in the handler rather than `../git/gitBranchOperations.ts` deliberately — it drives UI (modal, tab drop, cd) and isn't a pure git op.
- Prefer `gitCommand(["branch","-D",name], dir)` (argv, no shell) over interpolating names into `exec` → `spawn(shell:true)`.
