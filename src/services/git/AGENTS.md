# AGENTS.md — git services

## Scope

Orientation for the **branch data layer**: listing branches, reading the current branch, switching/creating/deleting branches, and how all of it reaches the git CLI through preload → main. This is what the sidebar footer's branches dropdown (`../../components/App/SidebarFooter.tsx`, see `../../components/App/AGENTS.md`) and the command palette's branch list consume.

Other concerns in this folder (commits, stashes, remotes, worktrees) are listed only where a branch flow touches them.

## Files & roles

- `gitTypes.ts` — the canonical branch types. `BranchInfo` (`:22`, `{ hasRemote, name, isWorktree, lastCommit }`), `BranchesResult` (`:29`, `{ list: BranchInfo[], current, defaultBranch }`), `GitResult` (`:1`).
- `gitUtils.ts` — the transport primitives and the command-context shape. `CommandContext` (`:3`, `{ directory, args, verbose?, add?, setCmd? }`), `getFlags` (`:14`), `getFlag` (`:34`), `exec(context, command, args)` (`:57`), `git(args, cwd)` (`:77`), `gitCommand(args, directory)` (`:83`).
- `gitOperations.ts` — **the dropdown's read path**. `getCurrentBranch(directory)` (`:10`), `getBranches(directory)` (`:22`), `emptyResult()` (`:82`), `getBranchDiffStats(directory)` (`:95`), `gitStatus(context)` (`:117`).
- `gitBranchOperations.ts` — branch mutations. `CheckoutResult` (`:8`), `checkoutBranch(context, branch)` (`:16`), `newBranch(context)` (`:43`), `renameBranch(context, newName)` (`:54`), `prune(context)` (`:95`), `commitsAheadOfRemote` (`:116`, **module-private**), `update(context)` (`:136`), `traceBranches(directory)` (`:262`), `merge(context, branch)` (`:307`), `stash(context)` (`:360`). **No `deleteBranch` here** — deletion lives in the command handler (`../commands/commandHandlers/branchCommand.ts:35`).
- `gitStatusOperations.ts` — `getBranchStatus(directory)` (`:24`): a **single** `git status --porcelain=v2 --branch` spawn yielding current branch + upstream + ahead/behind. The cheapest branch probe in the codebase. Its `BranchStatus` type lives in `../../types/app.ts:8`, not in `gitTypes.ts`.
- `gitRepositoryOperations.ts` — `isInGit(directory)` (`:7`, two spawns), `getRepoName` (`:26`), `getLogs` (`:45`), `getDefaultBranch(cwd)` (`:82`, five strategies, **throws** if all fail).
- `gitRemoteOperations.ts` — `hasRemoteBranch(currentBranch, directory)` (`:8`), `fetch(context)` (`:27`), `push(context, force)` (`:40`).
- `gitWorktreeOperations.ts` — `getWorktreeList` (`:19`), `getWorktreeContext` (`:58`), `getWorktreeForBranch` (`:95`), `branchHasWorktree` (`:114`), `createWorktree` (`:133`), `createBranchWithWorktree` (`:161`), `findBranchLocation` (`:218`), `removeWorktree` (`:238`). **Not re-exported by `index.ts`** — import by explicit path.
- `gitCommitOperations.ts` — `aiCommitMessage` (`:13`), `commit` (`:137`). Branch-relevant only via `getCurrentBranch` / `hasRemoteBranch` / `push`.
- `index.ts` — barrel over gitTypes, gitUtils, gitOperations, gitStatusOperations, gitRepositoryOperations, gitBranchOperations, gitCommitOperations, gitRemoteOperations (`:1-13`). `gitWorktreeOperations` is **absent**.

## Flow

### Read: populating a branch list

```
useGitStatus.ts:98-102   Promise.all([ git diff --shortstat, git status --porcelain, getBranches(dir).catch(() => undefined) ])
  → gitOperations.ts:22  getBranches
      Promise.all (:29-39):
        window.cli.run("git branch -v --no-abbrev")
        getWorktreeList(dir)                    (gitWorktreeOperations.ts:19)
        getWorktreeContext(dir)                 (2 spawns)
        getCurrentBranch(dir)                   (git branch --show-current)
        getDefaultBranch(dir)                   (up to 5 strategies, 2 with 2s network timeouts)
        window.cli.run("git branch -r --no-abbrev").catch(() => ({stdout: ""}))
      parse :60-70 → sort default-branch-first :71-75
  → preload.js:14/16     window.cli.git / window.cli.run
  → main.js:233 / :209   ipcMain.handle("cli:git") / ("cli:run")
  → main.js:135          spawn(cmd, args, { shell: true, cwd })
  → useGitStatus.ts:127  setStatus({ ...prev, branches })
  → App.tsx:571-572      gitStatus.branches?.current / .list
  → SidebarFooter.tsx:108-111
```

Parsing detail (`gitOperations.ts:60-70`): strip the `*` (current) / `+` (checked out in a worktree) prefix, then `/^(\S+)\s+([a-f0-9]+)\s+(.*)/` → `name`, `lastCommit = "<7-char sha> <subject>"`. `isWorktree` = the branch appears in `getWorktreeList` at a path other than `mainRepoPath`. `hasRemote` = `origin/<name>` appears in `git branch -r` (the `origin/HEAD -> …` line is skipped, `:57`).

The batched `git branch -r` replaced a per-branch `git show-branch` fan-out — rationale comment at `:25-28`.

### Write: switching branches from the UI

```
SidebarFooter.tsx:293    onBranchSelect(name)
  → App.tsx:576          wrappedSubmit(`branch ${name}`, setCmd)
  → App.tsx:197          useCommandExecution.submit (useCommandExecution.ts:69)
  → commandParser.ts:6 parseCommand → commandContext.ts:7 createCommandContext
  → commandExecutor.ts:6 → commandRegistry.ts:55  "branch"
  → branchCommand.ts:245 → :393 checkoutBranch
  → gitBranchOperations.ts:16  → gitUtils.ts:57 exec → window.cli.run → spawn(shell: true)
```

`checkoutBranch` is **worktree-aware** and may not run `git checkout` at all — `CheckoutResult.action` is `"checkout" | "cd-to-worktree" | "cd-to-main"`, and `branchCommand.ts:392-401` calls `context.setDirectory(result.path)` for the `cd-*` cases.

### Refresh cadence

There is **no branch atom and no cache**. Branch state is `useState` inside `useGitStatus`; only the *refresh signal* is shared: `gitStatusRefreshTriggerAtom` (`../../stores/gitStatusTriggerStore.ts:3`, a bare `atom(0)` counter).

`useGitStatus.ts:165-167` refetches on `[directory, refreshTrigger]`. Bumpers: file save (`../../stores/editorStore.ts:855,888`), any command execution (`../../hooks/useCommandExecution.ts:36`), terminal command finishing (`../commands/commandHandlers/terminalCommand.ts:102`), deferred worktree+branch delete (`../commands/commandHandlers/branchCommand.ts:155`), and the 500ms-debounced fs watcher (`useGitStatus.ts:169-174` via `../../common/useDirectoryWatch.ts:3`, `fireOnMount = false`). No polling anywhere in the branch path.

A **second, independent** post-command refresh path exists at `../../hooks/useCommandExecution.ts:167-187`: after every command it runs `isInGit` → `getBranches` → `gitStatus` → then `await getStatus()`, which calls `getBranches` **again**.

### Error shapes across the IPC boundary

| shape | when | what the renderer sees |
|---|---|---|
| `{ __cliError: true, message }` | any thrown error — cwd missing (`main.js:143-149`), ENOENT, non-zero exit that isn't not-a-repo. Wrapped by `wrapCliHandler` (`main.js:199`) so it survives IPC as data. | `preload.js:6-8` **rehydrates and throws** an `Error` |
| `{ notGitRepo: true, code: 128, stdout: "", stderr }` | git exits non-zero with `not a git repository` (`main.js:169-192`, second net at `:242-248`) | **resolves** — must be checked explicitly |
| `{ stdout, stderr, code: 0 }` | success | resolves |

## Reuse

- **`getBranches(directory)`** is the one branch-list source. Three consumers already exist — `useGitStatus.ts:101`, `useCommandExecution.ts:173`, `branchCommand.ts:403` — plus tab-completion reading `statusRef.current?.branches?.list` (`../../hooks/useKeyboardShortcuts.ts:105-113`). Add a fourth consumer to that data, don't add a fifth spawn path.
- **`getBranchStatus(directory)`** (`gitStatusOperations.ts:24`) for "is this dir dirty / ahead / behind" — one spawn, handles all three failure shapes explicitly (`:33-39`).
- **`checkoutBranch(context, branch)`** for switching: it already handles the worktree/main-repo redirects. Never hand-roll `git checkout`.
- **`gitCommand(args, directory)`** (`gitUtils.ts:83`) for a new read-only query — argv array, no shell, auto-trimmed stdout. Prefer it over `exec` for anything new.
- **`getFlag(context, ...names)` / `getFlags(context, filter?)`** (`gitUtils.ts:14,34`) for parsing flags out of a `CommandContext`.
- **`gitStatusRefreshTriggerAtom`** — the shared "git state may have changed, refetch" signal. Bump it after any working-tree mutation instead of adding a refresh mechanism.
- **`wrappedSubmit("branch <name>")`** is the sanctioned way for UI to trigger a branch op — both existing dropdowns do it (`App.tsx:576-579`, `../../components/SwitchResults.tsx:268`). Calling handlers directly means constructing a `FullCommandContext` (`../../types/commands.ts:32-45`) with `setDirectory`/`setResults`/`setStatus`/`setSettings`/`requestCloseTab`.

## Extension points & constraints

### Where new code hooks in

- **New branch data on each row** → extend `BranchInfo` (`gitTypes.ts:22`) + the parse at `gitOperations.ts:60-70`, then consume it. Beware the three duplicate declarations below.
- **New `branch` subcommand** → `../commands/commandHandlers/branchCommand.ts:245`; dispatch is first-match-wins, so order in that switch matters. Registered at `../commands/commandRegistry.ts:55`.
- **Remote-only branch support** → `gitOperations.ts:36-38` already fetches `git branch -r`; it is currently used *only* to set the `hasRemote` boolean.

### Constraints & gotchas

1. **`getBranches` rejects wholesale when `getDefaultBranch` throws.** `getDefaultBranch` sits inside the `Promise.all` (`gitOperations.ts:35`) and throws when all five strategies fail (`gitRepositoryOperations.ts:149`) — e.g. a repo with no `origin` whose main branch is named `trunk`, or a fresh `git init`. Result: **no branch list at all** in an otherwise-valid repo. `useGitStatus.ts:101` swallows it silently; `branchCommand.ts:403` does not, so bare `branch` surfaces the raw error.
2. **`getDefaultBranch` can block ~4s** on an unreachable remote (two sequential 2s `withTimeout` network fallbacks, `gitRepositoryOperations.ts:132,141`) — and the branch list waits on it.
3. **~10–16 git spawns per `getBranches`, no cache, fired 2–3× per command.** With `useCommandExecution.ts:170-187` adding `isInGit` + `getBranches` + `getStatus()` (which re-runs `getBranches`), one branch-switch click costs roughly 30 git processes.
4. **Remote-only branches never appear.** The list comes from `git branch -v` (locals only), so a branch that exists only on `origin` cannot be checked out from any UI.
5. **Detached HEAD injects a bogus entry.** `git branch -v` emits `* (HEAD detached at abc1234) …`; the regex at `gitOperations.ts:64` captures `"(HEAD"` as a branch name, while `getCurrentBranch` returns `""`.
6. **`BranchInfo` is declared four times**: canonical at `gitTypes.ts:22`; narrower duplicate inside `AppStatus.branches` at `../../types/app.ts:40-44` (drops `isWorktree`, `lastCommit`); local re-declaration at `../../components/App/SidebarFooter.tsx:15-19` (drops `lastCommit`); inline again at `../../components/SwitchResults.tsx:252`. `useGitStatus.ts:16` types `branches?: any`, so **nothing type-checks the boundary**.
7. **Two transports, and mutations go through a shell.** `git`/`gitCommand` (`gitUtils.ts:77,83`) use `cli:git` with an argv array. `exec` (`:57`) uses `cli:run`, passing the whole command as one string into `spawn(..., { shell: true })` (`main.js:135`). Every mutation (`checkoutBranch`, `newBranch`, `git branch -D`) takes the `exec` path with the branch name interpolated **unquoted** (`gitBranchOperations.ts:36,47,62,73,81,109`) — git permits `;`, `$`, `` ` ``, and `&` in ref names. Note `getBranches` itself also uses `window.cli.run`, not `cli:git`.
8. **`branch -n <name>` is broken; only `branch <name> -n` works.** `newBranch` reads `context.args[0]` (`gitBranchOperations.ts:47`) and `parseCommand` preserves order, so `branch -n foo` runs `git branch -n main`. Name-first is the documented form (`../../components/Help.tsx:47`). Any "create branch" UI must emit `branch <name> -n`.
9. **`hasRemoteBranch` returns `true` in a non-repo.** `gitRemoteOperations.ts:13-18` treats "didn't throw" as success, but not-a-git-repo *resolves* (`main.js:242-248`). So `push`, `renameBranch`, `commit`, and `fetchRemoteStatus` all take the "has upstream" path against a non-repo cwd.
10. **`checkoutBranch` never checks for a dirty tree** (`gitBranchOperations.ts:36`). Git's own refusal surfaces as an opaque `Error` carrying raw stderr (`main.js:132`).
11. **`branches.current` and `BranchStatus.branch` can disagree** — different spawns (`git branch --show-current` vs `porcelain=v2 --branch`) on different refresh paths (`useGitStatus` watches files; `useTabBranchStatuses` deliberately does not).
12. **Best-effort cancellation only, via two unrelated schemes**: a `currentDirRef` guard (`useGitStatus.ts:61-62,109,126,147`) and a `runIdRef` counter (`useCommandExecution.ts:75-76`). In-flight git spawns are never killed, only their results discarded.
13. **`src/vite-env.d.ts:9-13` under-declares `cli.git`** — no `notGitRepo` field, which is why `gitStatusOperations.ts:19` casts through `let res: any`.
14. **`gitWorktreeOperations.ts` is not in `index.ts`** — import by explicit path (as `branchCommand.ts:16-24` does).

## Notes / rationale

- The single batched `git branch -r` in `getBranches` is a deliberate perf fix replacing a per-branch `git show-branch` fan-out that cost O(branches) processes on every directory change (comment at `gitOperations.ts:25-28`).
- `getStatus` skips a separate `isInGit` probe (two spawns) because `git status --porcelain` already reports not-a-repo via `.notGitRepo` (comment at `../../hooks/useGitStatus.ts:93-95`) — note `useCommandExecution.ts:170` still calls `isInGit` on its own path.
- `useGitStatus` keeps **stale branch data visible** while `branchesLoading` is true, to avoid a flash of empty content on directory change (comment at `:64-65`); the `status.inGit === false` half of the clear condition exists so non-git dirs don't hang the spinner (`:74-75`).
- `useDirectoryWatch(..., fireOnMount = false)` avoids a double-fetch on mount, since the `[directory]` effect already runs `getStatus` (comment at `:172-173`).
