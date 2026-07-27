# AGENTS.md — commands

## Scope

The command execution pipeline behind the command palette: parse → registry → handler → result. Covers what a handler can emit, the two output destinations (palette result cards vs. editor tabs), and the command catalog used for help/autocomplete.

The palette *UI* lives in `../../components/App/` (`ResultsDropdown`, `CommandInput`) — see `../../components/App/AGENTS.md`. Editor tab types are in `../../components/Editor/AGENTS.md`.

## Files & roles

- `index.ts` — barrel re-exporting the four files below.
- `commandParser.ts` — `parseCommand` (`:6`): quote-aware split + combined-short-flag expansion (`-dr` → `-d -r`).
- `commandContext.ts` — `createCommandContext` (`:7`): builds the `FullCommandContext` handed to every handler.
- `commandRegistry.ts` — `createCommandRegistry` (`:29`): a **flat `Record<string, CommandHandler>`**, 26 commands, rebuilt on every call. No aliases table, no fuzzy matching, no metadata — metadata lives in `helpMetadata.ts`.
- `commandExecutor.ts` — `executeCommand` (`:6`): `git` passthrough → `/custom` → registry lookup. **Unknown command = silent no-op** (`:16-21`, no `else` branch).
- `commandHandlers/*.ts` — 22 handlers, each `(context: FullCommandContext) => Promise<void>`.
- `helpMetadata.ts` — `helpGroups` (`:42`), `HelpEntry` / `HelpGroup` / `HelpFlag` (`:26-42`). **The palette's command catalog** (name / description / icon / flags).
- `../../types/commands.ts` — `CommandResult` (`:4-24`), `CommandHandler` (`:26`), `FullCommandContext` (`:32-45`), `ParsedCommand` (`:47`).
- `../../hooks/useCommandExecution.ts` — `useCommandExecution` (`:50`) → `{ loading, results, setResults, submit }`; `directCommand` (`:18`, the `:foo` PTY escape hatch).
- `../../components/SwitchResults.tsx` — `Results` (`:809`) plus ~15 private result views (`GitStatus:125`, `Branches:233`, `OutputCommands:315`, `FileSearchResults:740`, `OrphanTerminals:610`, `Metadata:517`, `CommitLogs:482`, …).
- `../../components/Help.tsx` — `Help` (`:3`), a `Record<commandName, () => JSX.Element>` for `help <cmd>`.

## Flow

`submit` (`useCommandExecution.ts:69`): bump `runIdRef` for the staleness guard (`:75-76`) → `setLoading(true)` → rewrite `@foo` to `edit foo` (`:80-82`) → `parseCommand` → `createCommandContext(directory, args, settings, callbacks, command, cmd)` (`:109-124`) → clear the input immediately (`:126`) → if the command starts with `:` run `directCommand` (spawn PTY, write the line, refresh git on exit) and return (`:144-157`) → else `createCommandRegistry()` + `executeCommand` (`:159-161`).

`finally` (`:164-203`): bail if superseded (`isStale()`), else re-read directory from `settingsAtom`, refresh branches + `gitStatus` (skipped when `command === "status"`), `getStatus()`, clear `cmd`, `setLoading(false)`.

**Handlers never touch React.** They call `context.add(item)` → `_setResults` (`:92-107`), which:
- fires `ports.update()` for `type: "metadata"` (`:94-96`),
- merges `item.result` into `gitStatus` for `type: "status"` (`:97-99`),
- always writes `results[item.key] = { ...item, id: Date.now() }`.

**Results are replace-by-key, not a log** — same `key` in a re-run overwrites. `id` only drives ordering; `App.tsx:393-395` sorts by `id` descending so the newest card is on top.

### The two output destinations

This split is the seam that matters for any "make the palette a tab" work:

- **Renders as a card inside the palette**: `help`, `status`, `branch`, `commit`, `stash`, `sync`, `ls`, `cd`, `..`, `pwd`, `ports`, `bm`, `todo`, `settings`, `notes`, `snippets`, `tab`, `terminal --orphan`.
- **Opens an editor tab instead** (and the palette stays shut, via `nonResultCommands` at `App.tsx:211`): `edit` → `openFileAtom` (`commandHandlers/editCommand.ts:30,87`), `terminal` → `openTerminalAtom`, `changes` → `openChangesAtom`, `visualize` → `openVisualizeAtom`, `callgraph`, `forge` → `openBuildSdkAtom`, `debug`, and `notes`/`snippets` (which open files). `edit` with multiple matches falls back to a `fileSearch` card whose rows call `openFileAtom` (`SwitchResults.tsx:745`).
- **Side-effect only**: `exit` (`window.lifecycle.quit()`), `clear` (`context.setResults({})`), `mkdir`, `/custom` (`customCommand.ts` — runs a shell command and surfaces **no output at all**).

### Live typeahead

`App.tsx:443-516` — `^(?:edit\s+|@)(.+)` triggers a 150 ms-debounced `git ls-files` (5 s cache, `find` fallback) → `groupFileSearchResults` (`../fileSearch.ts`, MRU-weighted) → injects a synthetic `results.fileSearch` entry and force-opens the palette (`:509`). **This is the only live/incremental result path**; every other command is submit-then-render. `wrappedSubmit` drops the stale `fileSearch` entry on the next submit (`App.tsx:201-206`).

Separately, `useKeyboardShortcuts.ts:69-125` does Space/Tab/Enter autocomplete: command names from the registry + custom commands at 0 spaces, branch names / `cd` dir names at 1 space.

## Reuse

- `getFlag(context, "--long", "-s")` / `getFlags` (`../git/gitUtils.ts:14,34`) — the sanctioned arg parsing; handles `--flag=value` and `--flag value`. Never hand-roll `args.includes()`.
- `context.add({ type, key, ... })` — the single handler → UI channel. `key` is identity (dedupe/replace); `type` picks the renderer.
- `data-selectable` on any clickable row buys keyboard list navigation (`ResultsDropdown.tsx:77`) **and** hint-mode targeting (`../hintScanner.ts`) for free.
- `helpGroups` (`helpMetadata.ts:42`) + `Help.<command>` (`../../components/Help.tsx:3`) — the existing command catalog. **A command list / fuzzy picker should read `helpGroups`, not re-enumerate the registry** (the registry has no descriptions or icons).
- `groupFileSearchResults(query, files, mruList, dir)` (`../fileSearch.ts`) — MRU-weighted, label-grouped file matching.
- `highlightMatches(text, query)` (`../../components/utils.tsx`) — query highlighting, already used by `Branches` and `DirectoryList`.
- `gitStatusRefreshTriggerAtom` (`../../stores/gitStatusTriggerStore.ts`) — bump after anything mutating the working tree.
- The run-id staleness guard (`useCommandExecution.ts:75-76`) — reuse for any new async path writing back into `settings`/`loading`.
- Editor-opening atoms: `openFileAtom`, `openDiffAtom`, `openTerminalAtom`, `openChangesAtom`, `openSettingsAtom` (`../../stores/editorStore.ts:222,333,379,456,530`). Call these from a handler rather than inventing a new surface.

## Extension points & constraints

- **New command**: handler file in `commandHandlers/` + entry in `createCommandRegistry` (`commandRegistry.ts:30`) + `helpGroups` entry + optional `Help.<name>`. If it should *not* pop the palette, add it to `nonResultCommands` (`../../App.tsx:211`).
- **New result kind**: extend `CommandResult["type"]` (`../../types/commands.ts:5-16`) and add a branch in `Results` (`SwitchResults.tsx:865-974`); for a new `output` view, add a `case` to `renderOutput` (`:832-851`) keyed on `result.key`.
- **`submit` is also the directory-switch path** — `cd <path> --absolute` from tab clicks, ⌘1-9, and orphan restore all route through it. Anything added to `submit` runs on every workspace switch.
- **Unknown commands fail silently** (`commandExecutor.ts:16-21`) — a typo does nothing, though the palette still opens. There is no error card.
- **`type: "status"` and `type: "metadata"` cards are markers only** — they read live state (`SwitchResults.tsx:817-830`), not their own `result.result` payload, so a stale card re-renders whatever `gitStatus`/`metadata.ports` currently holds.
- **`id: Date.now()`** (`useCommandExecution.ts:103`) can collide within a millisecond; the React key is `result.id + "-" + result.key` (`SwitchResults.tsx:867`).
- **`createCommandRegistry()` is called fresh on every `App` render** (`App.tsx:195`) and again per submit (`useCommandExecution.ts:159`) — cheap today, but it's a new object each time, so never rely on identity.
- **`FullCommandContext` requires `setDirectory` / `setResults` / `setStatus` / `setSettings` / `requestCloseTab`** (`../../types/commands.ts:32-45`), all of which live in `App.tsx`. That is why callers go through `wrappedSubmit` rather than invoking handlers directly — and it is the main coupling a palette-as-tab refactor would have to unwind.
- **Dead code in this system**: result types `"diff"` and `"interactive"` are declared but never produced, so `DiffView`, `DiffOpenButton`, and `InteractiveTerminal` are unreachable. `isCopiable` is rendered (`SwitchResults.tsx:888,951`) but never set. `hide: true` is set three times in `../git/gitCommitOperations.ts:333,385,451` and **read nowhere** — those cards render regardless.
