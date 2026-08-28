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

When running inside Bolt (the IDE MCP tools are available), call `setFlow` once you understand how something works or what a change involves — after orienting, planning, tracing a bug, or reading into an unfamiliar area. Use `editFlow` for a local change so the user keeps the nodes they arranged by hand.

A step is one meaningful unit of system behaviour — something a PM would recognise as "one thing the system does". Several functions can share a step; do not split just because control passes into another function. Split when the system moves into another behaviour, rule, responsibility, state transition, or external interaction. Aim for 4-10 steps.

A PM should recognise the step without reading the source, but write it for an engineer: how it is triggered, what it does, what rules it applies, what state it reads or writes, what systems it touches, and where the code is. Structured facts, not paragraphs:

- `label` — the behaviour, named. "Submit pending ports", not "port_submitter.dart".
- `tag` — the execution fact as a scan anchor: `CRON · every 6 min`, `API · T-Mobile`, `DB · atomic claim`, `EVENT · port.completed`, `GUARD`. Drawn as a chip, so never bury it in prose.
- `facts` — 2-5 lines leading with the kind of fact: `Loads:`, `Writes:`, `Calls:`, `Guards:`, `Emits:`.
- `anchors` — the best jump points, not every function touched: `submitTMobilePorts()`, `port_submitter.dart:182`.
- `description` — one line, or nothing. A paragraph restating the facts is the thing to avoid.

## Code Conventions

- **ESM only in `src/`**: All files in `src/` must use ESM (`import`/`export`). Never use CommonJS (`require`/`module.exports`) — Vite cannot resolve named CJS exports.

## Tech Stack

Electron 39, React 19, TypeScript 5.9, Vite 5.4, Jotai 2.16, Tailwind CSS 4.1, Monaco Editor 0.55, xterm.js 6.0, node-pty 1.1, Prettier 3.8, Phosphor Icons.

Build: Electron Forge with three Vite configs (main, preload, renderer).
