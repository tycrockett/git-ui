# AGENTS.md — commands

## Scope

The command pipeline behind the palette: parse → registry → handler → result. Covers what a handler emits, the two output destinations (palette card vs. editor tab), the help catalog, autocomplete, and the commands that create/remove workspace tabs or change the CWD.

Palette *UI* → `../../components/App/AGENTS.md`. Git ops themselves → `../git/AGENTS.md`. Tab state → `../../stores/AGENTS.md`.

## Landmarks

- `commandRegistry.ts:29` `createCommandRegistry` — flat `Record<string, CommandHandler>`, **27 entries**, rebuilt on every submit *and* every `App` render. No aliases (an alias is a second key on the same handler), no fuzzy match, no metadata. `CommandHandler.type` and `.description` (`../../types/commands.ts:26`) are **decorative** — grep-verified, nothing reads them.
- `commandExecutor.ts:6` — `git` passthrough → `/custom` → registry lookup. **Unknown command = silent no-op** (`:16-21`, no `else`).
- `commandHandlers/*.ts` — 25 files, three dead (`deleteCommand.ts`, `resetCommand.ts`, `worktreesCommand.ts`; the first is a pre-modal copy of `deleteBranch` and the obvious wrong file to edit).
- **Git handler exemplars, in order of preference to copy**: `updateCommand.ts` (34 lines — the canonical thin one: `getFlag` guard chain → delegate to `../git/*Operations`, emits nothing itself); `stashCommand.ts:12` (positional subcommand `else if` chain + result cards); `statusCommand.ts:11` (flag-with-value + a `type:"status"` result). `branchCommand.ts` only for hard cases (modal, rebuilt contexts).
- `commandParser.ts:6`, `commandContext.ts:7`, `helpMetadata.ts:42` `helpGroups`, `../../components/Help.tsx:3`, `../../hooks/useCommandExecution.ts:69` `submit` / `:18` `directCommand` (the `:foo` PTY escape hatch), `../../components/SwitchResults.tsx:796` `Results` (type dispatch + ~15 private views), `../../hooks/useKeyboardShortcuts.ts:80-122` (all autocomplete), `../../types/commands.ts:4,32` `CommandResult` / `FullCommandContext`.

## Flow

`submit` → bump `runIdRef` (staleness guard) → `@foo` → `edit foo` → `parseCommand` → `createCommandContext(directory, args, settings, …)` (`:109-124`) → clear input → `:`-prefix goes to `directCommand` and returns → else `createCommandRegistry()` + `executeCommand`. `finally` (`:164-203`): bail if stale, re-read directory from `settingsAtom`, refresh branches + gitStatus.

Handlers never touch React — `context.add(item)` → `_setResults` (`:92-107`): `metadata` fires `ports.update()`, `status` merges into `gitStatus`, always `results[item.key] = {...item, id: Date.now()}`. **Replace-by-key, not a log**; `App.tsx:393` sorts by `id` desc. Throwing is a first-class error path — caught at `:162`, becomes a unique `error-<ts>` card and force-opens the palette.

**Workspace-tab / CWD commands**: `tab`/`tab rm`/`tab group <name>`/`tab add <group-name>`/`tab ungroup` (`tabCommand.ts:14`, mutates `settings.tabs` only, never `pinned`, never `directory` — except `tab group`, the one and only writer of `settings.groups`, which creates a group and moves nothing); `cd`/`..` (`directoryCommand.ts:12`, the switch path, `stat`s first, creates no tab); `bm go` (`bookmarkCommand.ts:25`, switches with **zero** path validation); `branch -w`/`branch <name>`/`branch -d`/`branch --rename` (`branchCommand.ts:262-401` — plain branch selection can switch workspace via `checkoutBranch`'s `cd-to-*`); `terminal` (`terminalCommand.ts:78`). A CWD change fans out to `switchWorkspaceAtom`, `useGitStatus`, `useTabBranchStatuses`, `FileTree`, `ChangesTab`, Monaco, `window.mcp.setWorkspace`; it does **not** reach `usePorts`, `searchResultsAtom`, `treeStateAtom`, `mruListAtom`, or palette results.

## Reuse

- `getFlag(context, "--long", "-s")` → `{present, value}` / `getFlags` (`../git/gitUtils.ts:14,34`) — sanctioned arg parsing; handles both `--flag=value` and `--flag value`. `tabCommand.ts:4` has a private copy; don't add a third.
- `gitCommand(args, dir)` (`../git/gitUtils.ts:83`) — argv, no shell. Prefer over `exec` for anything new. Delegate real git work to `../git/*Operations` and let *those* emit the cards (`gitRemoteOperations.ts:27-35`); the handler stays a flag-dispatch shell.
- `context.add({type, key, …})` — the one handler→UI channel; `key` is identity, `type` picks the renderer. Progress needs **two distinct keys** around the await (`gitFetching`/`gitFetch`) or the second card replaces the first.
- Editor-opening atoms `openFileAtom` / `openDiffAtom` / `openContentTabAtom` / `openChangesAtom` / `openTerminalAtom` (`../../stores/editorStore.ts`) via `getDefaultStore().set(...)` — see `statusCommand.ts:93`, `stashCommand.ts:65`. Preferred over inventing a result view.
- `data-selectable` on a clickable row buys keyboard list nav (`ResultsDropdown.tsx:77`) **and** hint-mode targeting free.
- `gitStatusRefreshTriggerAtom`, `helpGroups`, `groupFileSearchResults`, `highlightMatches`, the run-id staleness guard.

## Extension points

- **New command** = 2 required edits: a `<name>Command.ts` with `export const <name>Command = async (context: FullCommandContext): Promise<void>` (no barrel — `commandHandlers/` is imported by explicit path), plus an import + object entry in `createCommandRegistry` (`commandRegistry.ts:30`; copy `stash` at `:73-78`). Then optionally: a `helpGroups` entry (`helpMetadata.ts` — git commands in the `"Git"` group; affects **only** `help` output), `Help.<name>` in `Help.tsx` (else a graceful "No help available"), and `nonResultCommands` (`../../App.tsx:211`) if it shouldn't pop the palette.
- **New `branch`/`stash` subcommand**: one arm of the first-match-wins `else if` chain (`branchCommand.ts:245-407`) — zero registry work. Order matters (`-p` before `-d`, so `branch -dp` prunes).
- **Argument suggestions**: no per-command hook. Add an arm to the `spaceCount === 1` block (`useKeyboardShortcuts.ts:101-122`) — only `branch` (branch list, substring) and `cd` (`ls`, prefix) exist. `highlightMatches` (`../../components/utils.tsx:10`) also hardcodes those two names.
- **Own keybinding**: a separate namespace — add a `DEFAULT_KEYBINDINGS` entry *and* a handler in `createCommandHandlers` that calls `submit("<cmd>")`. Precedent: `"branch.openRemote"` (`../keybindings/keybindings.ts:245`).

## Gotchas

- **`context.directory` and `context.settings` never update.** Submit-time snapshots (`useCommandExecution.ts:110`). After `setDirectory`, later `exec`/`gitCommand` in the same handler still run in the *old* cwd — `branchCommand` rebuilds `{...context, directory: mainDir}` (`:67,126,181`). Copy that.
- **`setDirectory` is staleness-guarded; `setSettings` is not** (`:88` vs `:118`). A slow command's `setSettings` stomps a newer `cd`.
- **Registry declaration order is the tab-completion tiebreak** — `Object.keys(...).filter(startsWith)[0]` wins (`useKeyboardShortcuts.ts:84-91`, merged with `settings.commands`). Inserting a new `s…` command above `status:67` steals `st`+Tab. No duplicate-name check anywhere; a dup key silently overwrites.
- **Enter can complete instead of submit** (`useKeyboardShortcuts.ts:93-99`) — a partially typed new command needs two Enters. Reads as a broken command.
- **`type:"status"` and `type:"output"` are key-gated**: an unrecognized `key` renders *nothing*, no warning (`SwitchResults.tsx:804-838`). A new structured result needs a `case`. `status` keys are `branches`/`directoryList`/`gitStatus`/`commitLogs`; a command that emits `gitStatus` itself is overwritten by submit's own refresh unless added to the `command !== "status"` case at `:175`. Valid `git-message` icons are the keys of `gitMessageIconMap:33-50`.
- **Every command triggers a heavy refresh you don't control** — `useCommandExecution.ts:167-187` runs `isInGit` → `getBranches` → `gitStatus` → `getStatus()` (which re-runs `getBranches`), ~30 spawns. Don't add your own. `submit` is also the workspace-switch path (tab clicks, ⌘1-9), so it runs on every switch.
- **`parseCommand` quirks** (`commandParser.ts:11-45`): quotes are consumed not preserved, no escapes, unbalanced `"` swallows the line; `command` is **case-sensitive** (`Branch` no-ops); combined short flags are exploded per char, so `-p3000` → `-p -3 -0 -0` — a short flag's value needs `=` or a separate token. No arity check, no defaults, no binding: handlers read `context.args` themselves.
- **No non-repo guard, anywhere.** `notGitRepo` *resolves* (`main.js:242`), so a `git`-type command in a non-repo gets `stdout: ""` and proceeds silently; `hasRemoteBranch` even returns `true`. `getDefaultBranch` **throws** on a fresh/remoteless repo and can block ~4s — and it's on `getBranches`' critical path.
- **No streaming.** `main.js:156` buffers stdout to completion; the only progress signal is the global `loading` boolean.
- Known-broken precedents not to copy: `branch -n <name>` (only `branch <name> -n` works), `branch -d <name>` ignores `<name>` and deletes the current branch, all delete sites use `-D`.
- The post-command `getStatus()` is the pre-switch closure; `useGitStatus`'s dir guards discard it everywhere **except the `catch`**, so a command deleting its own cwd blanks the footer.
- `directCommand`'s 300 ms `setTimeout` before writing to the PTY is unguarded by the run id.
- **No tests, no lint** (`scripts.lint` is an echo). Nothing catches a bad registry entry but running the app.
- Dead: result types `"diff"`/`"interactive"` are declared and rendered but never produced; `isCopiable` is rendered, `hide` is typed — **both set nowhere** (grep-verified).

## Why

- **`setDirectory` + `setSettings` clobber each other**, the single trap any new "create a tab and switch to it" command falls into. `_setDirectory` spreads `settingsRef.current`, a ref refreshed only in an effect — so `setDirectory(x)` then `setSettings({...context.settings})` reverts the directory, and the reverse order loses the tab write. `branch -w` combines them into one call (comment at `branchCommand.ts:359`); do the same.
- Work deferred behind `CloseTabModal` runs **after** `submit`'s `finally`, so it must bump `gitStatusRefreshTriggerAtom` itself and must never throw (`branchCommand.ts:127-155` is the pattern).
- `requestCloseTab` → `CloseTabModal` is the app's only confirm UI and it is tab-shaped (needs `{name, path}`). There is no generic yes/no; one would need a new modal threaded through `commandContext.ts:11-19` and `App.tsx:183-193`. The cheap existing convention for a destructive command is `-v`'s: emit a `type:"error"` card naming the bypass flag, then `return`.
- The palette renders **no command list** — commands surface only via prefix autocomplete (registry) and the `help` command (`helpGroups`, its sole consumer). A fuzzy picker should read `helpGroups`, which has the descriptions and icons the registry lacks.
- `deleteBranch` lives in the handler rather than `../git/gitBranchOperations.ts` deliberately — it drives UI (modal, tab drop, cd) and isn't a pure git op.
