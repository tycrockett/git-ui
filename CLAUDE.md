# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Bolt** — A git-native IDE built with Electron + React + Monaco Editor. Features a command-driven interface, integrated terminal (xterm.js + node-pty), file tree, global search (ripgrep with Node.js fallback), and session persistence.

## Development Commands

```bash
npm start          # Run dev server (electron-forge + vite hot reload)
npm run package    # Create distributable package
npm run make       # Build platform installers
```

No test runner or linter is configured.

## Architecture

### Process Model (Electron)

- **Main process** (`src/main.js`): Window management, IPC handlers for CLI execution, file I/O, PTY management, search, formatting, file watching. All system operations go through here.
- **Preload** (`src/preload.js`): Context-isolated bridge exposing `window.cli`, `window.pty`, `window.file`, `window.store`, `window.search`, `window.format`, `window.lint`, `window.watch`, `window.lifecycle`.
- **Renderer** (React app): UI with Jotai state management. Entry at `src/App.tsx`.

IPC patterns: `ipcRenderer.invoke()` ↔ `ipcMain.handle()` for request/response. Errors serialized as `{ __cliError: true, message }` since Error objects don't survive IPC. Git "not a repo" returns `{ notGitRepo: true, code: 128 }` instead of throwing.

### State Management (Jotai Atoms in `src/stores/`)

Each store uses a pattern of base atoms → derived atoms → action atoms:
- **directoryStore** — CWD, bookmarks, workspace tabs, user commands. Persists to `settings.json`.
- **editorStore** — Multi-column editor groups with tabs (`file | diff | terminal | settings | none`). Persists to `session.json`.
- **themeStore** — Theme selection (11 themes). Persists to `theme.json`.
- **searchStore** — Search query/results. Session-based with cancellation.
- **fileTreeStore** — Expanded directory state. Persists to `tree-state.json`.

Session persistence: debounced 500ms saves, survives app closure via `beforeunload`, respawns terminals on resume.

### Command System (`src/services/commands/`)

Registry pattern in `commandRegistry.ts` with 30+ commands (git, built-in, terminal types). Each handler in `commandHandlers/` receives a `FullCommandContext` with access to settings, directory, and result callbacks.

Flow: CommandInput → `useCommandExecution` hook → `parseCommand()` → registry lookup → handler execution → results update.

### Services

- **Monaco** (`src/services/monaco/`): Theme registration, go-to-definition via ripgrep + language patterns (`definitionPatterns.ts`), custom diff language tokenizer.
- **Keybindings** (`src/services/keybindings/`): `KeyBinding` objects with `when` clauses (AND logic with negation). Stored in `keybindings.json`, merged with defaults. Global listener in `useKeyboardShortcuts` hook.
- **Git** (`src/services/git/`): All operations via `window.cli.git(args, cwd)` through main process.

### Theming

Dual system: Monaco editor themes (JSON files in `src/services/monaco/themes/`) + CSS custom properties (`--theme-*`). Colors extracted from theme and injected as CSS variables with computed lighter/darker variants via `lighten()`/`darken()`/`withAlpha()` helpers.

## Working in Bolt

When running inside Bolt (the IDE MCP tools are available), draw a flow with `setFlow` when the user asks for one, or when this session has no flow yet. Otherwise leave the flow standing — reading, tracing, planning, or answering a question about a node is not a reason to redraw, and a question about a node is answered with `showInFlow`, not a new graph. Once a flow exists, a local change is `editFlow`, so the user keeps the nodes they arranged by hand.

The graph is a **map of the code**, not documentation of it and not a call graph. The titles are behaviour a PM would recognise; the text in a node grounds that behaviour in the code that decides it, so an engineer knows where to start.

**A node** is the smallest meaningful unit of behaviour needed to understand the flow: one thing the system does, decides, changes, waits for, sends, receives, or coordinates. It may be one function, several, a cron, a guard, a DB operation, an API call, an event, a state transition, or a recovery path. Do not open a new node every time the code calls another function — split when the system moves into another responsibility, decision, state transition, or external interaction. Aim for 4-10.

**Ground it in identifiers.** Use the real names in backticks whenever they decide what happens next — condition variables, enum and status values, fields, function names, events, job names, API operations, DB state, returned values. "Branches on `order_status`: `COMPLETE` activates the carrier line, `FAILED` releases the claimed SIM", never "checks whether the order succeeded and takes the appropriate action".

**A branching node** leads with the condition that selects the edge: the expression, the values that matter, and the behaviour each one picks. From three values up, use the mapping form — a lead line, then one `- \`value\` → behaviour` line per edge. Line breaks are drawn as rows.

**Scope.** A node explains what the step does, the code fact that controls it, and why the flow leaves through these edges. Nothing else. Twelve interesting details in the function and two that affect the flow → describe those two.

**The card** holds only these, under a hard budget. Do not exceed it because more is true; the source is still there.

| Field | Budget | What it is |
| --- | --- | --- |
| `label` | 2-6 words | The behaviour and the thing it acts on. "Decide whether a held line is spent", never "Reject" or "Check findHeldCarrierLineForMobileLine()". |
| `tags` | 3 | Scan chips: `CRON · EVERY 6 MIN`, `DB · ATOMIC CLAIM`, `GUARD`. Never bury the mechanism in prose. |
| `summary` | 1-3 sentences, 35 words | What the unit does, then the identifier that decides it. |
| `highlights` | 2 | A rule that changes the behaviour, or the condition behind another edge. "SKIP LOCKED prevents concurrent claims." |
| `anchors` | 2 | Best jump points: `claimCarrierLine()`, `db.dart:613`. |

Total prose 45 words, excluding title, tags and anchors. File names, line numbers and secondary functions belong in `anchors` and `files`, not in prose.

Everything else — full reads and writes, every guard, SQL conditions, exceptions, emitted events — goes in `facts`, which is kept but never drawn on the card. Detail that explains an outgoing edge is not detail: it goes in the summary.

The connectors already say sequence, so never write "then it calls" or "after that"; what they cannot say is the condition that chose them. The code is the source of truth: prefix an inferred reason with `Likely:` and never present it as established.

A catch, a null return or an overwrite is not a node — collapse the mechanics into the consequence they produce. Two unrelated code paths found in one investigation are two mental models; draw the one the user is working on.

Every sentence stays only if it says what the node represents, why it exists, or why the flow goes next. Before sending, hide every summary and tag and read the titles alone: they must explain the behaviour to a PM. Per node: scannable in 3-5 seconds, and an engineer knows where to start looking. If not, remove detail.

## Code Conventions

- **ESM only in `src/`**: All files in `src/` must use ESM (`import`/`export`). Never use CommonJS (`require`/`module.exports`) — Vite cannot resolve named CJS exports.

## Tech Stack

Electron 39, React 19, TypeScript 5.9, Vite 5.4, Jotai 2.16, Tailwind CSS 4.1, Monaco Editor 0.55, xterm.js 6.0, node-pty 1.1, Prettier 3.8, Phosphor Icons.

Build: Electron Forge with three Vite configs (main, preload, renderer).
