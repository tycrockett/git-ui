# AGENTS.md — Editor components

## Scope

The editor group/tab system, with emphasis on **non-file tab types** (`settings`, `terminal`, `changes`, `flow`, `image`) — the per-type dispatch, what each type stores, how one gets opened, and what does and does not survive a tab switch or a restart. Written while evaluating whether the command palette should become a tab type; the palette side lives in `../App/AGENTS.md`.

The tab *model and persistence* live in `../../stores/editorStore.ts` — see `../../stores/AGENTS.md`.

## Files & roles

- `EditorGroup.tsx` (447 lines) — **the per-type dispatch.** Tab bar (labels, icons, dirty dot, close button, drag/drop) + the body switch. Export `EditorGroup`; local `TerminalTabInfo` (`:33`).
  - `TerminalTabInfo` is **the only thing that renders a terminal tab's label**: `info?.label?.trim() || \`Terminal: <cwd basename>\`` (`:36`), where `info` is `terminalStatusAtom[sessionId]`. The label itself (`"title · last prompt"`) is produced in `../../main.js:571` — see `../../AGENTS.md`. It subscribes to the atom **itself** (`:34`, rationale in the comment at `:30-32`) so the 1.5 s status poll doesn't re-render Monaco. Label is capped `max-w-[160px]` (`:45`) and its `title` shows **cwd, not the label**, so a truncated terminal label is unrecoverable by hover.
- `EditorPanel.tsx` — renders the column list, resize dividers, split-drop zone, file watching. Export `EditorPanel`. Mounted at `../../App.tsx:608`, gated on `editorVisibleAtom`.
- `SettingsTab.tsx` (218 lines) — **the closest analog to any new panel-style tab.** Props-less, reads global atoms. Export `SettingsTab`; local `SETTINGS_SCHEMA` (`:21`).
- `TerminalTab.tsx` (295 lines) — xterm pane. Exports `TerminalTab`, `respawnAllTerminals` (`:37`), `disposeTerminalInstance` (`:72`). Keeps a **module-level** instance cache (`:22`) so buffers outlive React.
- `NotesStrip.tsx` — the bolt-notes strip under a terminal. `EditorGroup` passes it as `TermGraphSplit`'s `below` prop, so it sits on the canvas under the rounded terminal frame, not inside it. Renders only while `termInfoAtom(termId).agent === "omp"` and `notesAtom` is non-empty (no empty-state row). A tile click opens a bubble above it, portaled to `document.body` because the strip clips overflow: Inject and remove, Inject, Inject into new omp, Open (`openFileAtom`), Remove (`deleteNoteAtom`, no undo). Outside mousedown, Escape, resize, or window blur close it. Group memories are one brain tile with a count badge; its bubble lists them and a row opens the file. Tiles that don't fit the row sit behind a ⋯ tile: a layout effect + `ResizeObserver` sums `[data-strip-tile]` widths against the strip width with the ⋯'s 24px reserved (`TILE_GAP`/`MORE_WIDTH` must track `gap-x-1.5`/`w-6`), the ⋯ renders after the last fitting tile, and the rest still render (clipped, so they stay measurable). Its bubble lists the hidden notes (a pick reopens the bubble as that note's actions, anchored on the ⋯) and, if the memory tile is hidden, each memory. Inject goes through xterm's `term.paste` (from `../../services/terminalBuffer`'s `getTerminal`), not `pty.write`, so omp's bracketed-paste mode decides the framing and nothing is submitted; Inject and remove deletes only if the paste happened. Inject into new omp opens a terminal (`openTerminalAtom`) in this tab's directory, types `omp`, and pastes once the status poll reports `agent === "omp"` and xterm's `modes.bracketedPasteMode` is on (the shell clears it to run a command, so on again = omp's editor); checked every 250 ms, abandoned after 30 s.
- `JobCards.tsx` — a column of 300×180 cards right of the terminal frame (`TermGraphSplit`'s `beside` slot: frame and column share a row, `NotesStrip` stays under both), scrolling vertically when they overflow the frame's height. One card per subagent or async bash/eval job of the omp session in that terminal (`termInfoAtom(termId).agentResume`). Polls `window.agents.ompJobs` every 1.5 s only while the tab is visible; `../../agents/omp.js:jobs` reads only what the session files grew by. Subagents come from `<session>/<AgentId>.jsonl` (done at its `session_exit` record); bash/eval jobs come from the session jsonl's backgrounded tool results and `async-result` deliveries. A running bash job's output isn't written to disk, so until omp delivers the result its card shows the call's plain-text intent (the tool's `i` argument, or an eval `title`), what the agent said just before launching it (when it said anything), and the command. Settled cards stay for 2 min (`LINGER_MS`). A job still running when the session's own `session_exit` lands shows as `lost`. The × on a card hides it until the terminal's session changes; the job keeps running.
- `TerminalMenu.tsx` — the floating ⋯ in a terminal frame's top-right, a child of `TermGraphSplit` beside `TerminalTab`. Renders only while `termInfoAtom(termId).agent === "omp"`. Duplicate opens a terminal via `openTerminalAtom(cwd)` and types `omp --fork <agentResume>` (the session jsonl path; `--fork` is a hidden omp flag that copies the transcript into a new session). Disabled until the poll has named the session. omp persists the fork lazily: no jsonl appears until its first message.
- `FlowTab.tsx`, `ChangesTab.tsx` — the other non-file bodies. All props-less; state in sibling stores.
- `ImageTab.tsx` — export `ImageTab({ tab })`. The **only** non-file body that receives the Tab.
- `MonacoEditor` — receives `{ tab, visible }`; self-focuses on `visible` (`:95-101`).

## The tab type union

`../../stores/editorStore.ts:8` — note the root `CLAUDE.md` is **stale** here (it lists only `file | diff | terminal | settings | none`):

```ts
type EditorMode = "file" | "diff" | "terminal" | "settings" | "image"
                | "changes" | "flow" | "none";
```

`Tab` (`editorStore.ts:25-37`) is **one flat shape for every mode — there is no discriminated union / per-type payload**: `{ id, mode, filePath, content, language, isDirty, diff, terminalSessionId?, isVirtual?, externallyChanged?, externalContent? }`.

| mode | `id` | fields used | body state lives in |
|---|---|---|---|
| `file` | absolute path | `filePath`, `content`, `language`, `isDirty`, `externallyChanged/externalContent`; `isVirtual:true` for `openContentTabAtom` output (never saved) | the Tab |
| `diff` | `diff:<path>` | `diff{original,modified,filePath,language}` | the Tab |
| `terminal` | `terminal:<sessionId>` | `filePath` = cwd, `terminalSessionId` | module-level cache in `TerminalTab.tsx:22` + daemon PTY |
| `image` | path | `content` = path | none |
| `settings` | `"settings:code"` | **none** — all seven fields empty (`editorStore.ts:472-480`) | `settingsAtom`, `themeAtom` + local `useState` |
| `changes` | `"changes:panel"` | none | `changesStore` |
| `flow` | `"flow:panel"` | none | `flowStore` |
| `none` | — | only in `DEFAULT_STATE:50` for the derived `editorStateAtom`; never a real Tab |

`EditorGroup = { id, tabs, activeIndex }` (`:39`); `EditorColumns = { groups, activeGroupId }` (`:45`). **Columns are horizontal only — no rows.**

## Flow — opening a non-file tab

Three entry points, all landing on the same write-only atom:

- **Keybinding** → `../../hooks/useKeyboardShortcuts.ts` capture-phase listener → `matchesEvent` + `evaluateWhen` → `createCommandHandlers` (`../../services/keybindings/keybindings.ts:201`), e.g. `"editor.openTerminal": () => store.set(openTerminalAtom, dir)` (`:230`). **Only `editor.openTerminal` (⌘`) opens a tab type this way** — nothing else has a default binding.
- **Command** → `wrappedSubmit` (`../../App.tsx:197`) → `useCommandExecution.submit` → registry → handler → `getDefaultStore().set(openFlowAtom)` then a data-load atom (`../../services/commands/commandHandlers/flowCommand.ts:13-16`).
- **Button** → `../App/SidebarFooter.tsx:78-79` holds `useSetAtom(openSettingsAtom)` / `openChangesAtom` and calls them directly.

**The atom body is copy-pasted 3× verbatim** — `openSettingsAtom`, `openChangesAtom:625`, `openFlowAtom:662`. All are `atom(null, (get, set) => …)` with **zero payload**.

Dedupe (`editorStore.ts:459-470`): scans **every group** for `t.id === "<sentinel>"`; on a hit it sets that group's `activeIndex` **and** `activeGroupId` and returns — so re-running the command focuses the existing tab and may jump the active group to another column. At most one per workspace. Otherwise `ensureGroup(state)` (`:145`, creates `group-N` if none) → append → `activeIndex: g.tabs.length`.

## Reuse — the settings-tab pattern

Adding a new panel tab type is a ~50-line, 4-file change. Copy `settings` exactly:

1. `editorStore.ts:8` — add the string to `EditorMode`.
2. `editorStore.ts:456-491` — clone `openSettingsAtom`: fixed sentinel id following the `<kind>:<slug>` convention, all-empty Tab fields, all-groups id scan, `ensureGroup` + append + `activeIndex`.
3. `EditorGroup.tsx:189-209` — extend the nested-ternary `label` chain (labels are **hardcoded per mode**, not derived from `filePath`, which is `""` for panel tabs). ⚠️ That chain's own `terminal` branch (`:194`) is **dead** — `mode === "terminal"` bypasses `label` entirely at `:241` and `TerminalTabInfo` computes its own. Don't hunt for the terminal label there.
4. `EditorGroup.tsx:245-265` — add the icon inside the non-terminal branch (settings uses `GearSix`; all icons from `@phosphor-icons/react`, imported at `:28`).
5. `EditorGroup.tsx:391-397` — add `{activeTab?.mode === "x" && <XTab />}` to the body dispatch.
6. A command handler + `../../services/commands/commandRegistry.ts` entry, and/or a `SidebarFooter` button, and/or a `createCommandHandlers` entry.

Other reusable pieces:
- **Lazy data load belongs in the command handler, not the atom** — `flowCommand.ts:13-16` "opens the tab, then loads only if the store is still empty," so re-running the command doesn't wipe results. The open atoms stay pure and synchronous.
- Split/move/reorder are **type-agnostic** (`splitWithTabAtom`, `moveTabToGroupAtom`, `reorderTabAtom` never inspect `mode`, except a terminal `defaultWidth` heuristic at `editorStore.ts:930-942,1069-1081`) — a new tab type is draggable and splittable for free. It also can't be duplicated: split/move relocate, never copy, and dedupe blocks a second open.
- `../../services/hintScanner.ts:1-10` already targets `button`, `input`, `[data-selectable]`, `[data-tab-hint]`, `.cursor-pointer` (excluding Monaco/xterm) — rows using those get ⌘Enter hint-mode targeting for free.
- Setting `isDirty` on any tab gets the dirty dot for free (`EditorGroup.tsx:266`), though the rest of the save UI is `mode === "file"`-gated.

## Extension points & constraints

**The conditional-mount split is the big one.** `settings` / `changes` / `flow` / `image` render **only when active** (`EditorGroup.tsx:391-397`), so they **unmount on every tab switch and lose all local React state** — e.g. `SettingsTab`'s `searchQuery` (`:113`) resets. `file`/`diff` (`:398-406`) and `terminal` (`:407-423`) instead render *every* tab in the group and toggle `visibility`/`display`, which is what keeps Monaco models and xterm buffers alive. A new type that must remember anything either holds it in an atom or moves into the always-mounted list.

- **Props-less by convention.** Only `ImageTab({tab})`, `MonacoEditor({tab, visible})` and `TerminalTab({sessionId, visible, cwd, onExit})` receive props. Per-instance state for a new type means either taking `tab` as a prop (breaking convention) or a new store file (the flow precedent).
- **Nothing focuses a non-file body on activation.** Only `MonacoEditor` (`:95-101`) and `TerminalTab` (`:264-282`, fit + focus with a 50 ms delay) self-focus. A new type must focus itself in a mount/`visible` effect — and since it remounts on each switch-back, that effect refires every time.
- **Click-to-focus fallback** (`EditorGroup.tsx:346-367`): the content div queries `.monaco-editor .native-edit-context, .monaco-editor textarea, .xterm textarea, textarea, input` and focuses the first hit. It deliberately bails when the click landed on Monaco/xterm (`:352`) or on a real control (`input, select, textarea, button, a, label, [contenteditable], [role=…]`, `:356-361`) — added because yanking focus was closing `<select>`s in Settings/Changes. Don't "simplify" that guard list.
- **Teardown is hardcoded for terminals in three places** — `closeTabAtom:733`, `toggleEditorAtom:898`, `closeTabsByPathPrefixAtom:1590` all call `window.pty.kill`. A new type needing cleanup must be added to all three, or (better) clean up in its own unmount effect.
- **⌘E (`editor.toggle` → `toggleEditorAtom:893`) destroys every tab in every group** and kills all PTYs. ⌘W (`closeEditorAtom:772`) closes the active tab.
- **`editorVisibleAtom` (`editorStore.ts:192`) gates the whole panel** (`../../App.tsx:598`) — opening the first tab of any type makes the editor pane appear.
- **`closeTabAtom` / `switchTabAtom` take a group-local index and act on the active group only.** `EditorGroup` always calls `setActiveGroup(group.id)` first (`:80,86,91`); Jotai `set` is synchronous so the sequencing is safe, but every new caller must repeat it.
- **`when` clauses know only `terminalFocus` and `editorFocus`** (`../../hooks/useKeyboardShortcuts.ts:130-133`), and `evaluateWhen` (`../../services/keybindings/keybindings.ts:91`) supports `&&` and `!` only — no `||`, no parens. **There is no tab-type flag.** Scoping a shortcut to a tab type means adding one to that context object (reading `activeGroupAtom` from `getDefaultStore()`), or doing what Flow does: a `window` `keydown` listener inside the body (`FlowTab.tsx:460`), which is only safe *because* that body unmounts when inactive.
- **The global keydown handler eats Tab/Space/Enter app-wide** (`../../hooks/useKeyboardShortcuts.ts:69-124`): it runs before keybinding matching, bails only for Monaco/xterm focus, `preventDefault()`s `Tab` unconditionally (`:78`), and hijacks Space/Enter when the command input's `cmd` prefix-matches a command. Focus in a Settings text field does **not** exempt you, and `Tab` never moves focus anywhere in this app.
- **Persistence: non-file tabs do not survive restart, at all.** See `../../stores/AGENTS.md` — `SerializedTab` covers only `file` and `terminal`; everything else is silently dropped, and a group holding *only* such tabs is dropped entirely along with its column width.
