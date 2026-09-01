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

When running inside Bolt (the IDE MCP tools are available), Bolt draws an **AI-maintained semantic model of this repo**: Containers, Components, Ports and typed Relationships, each carrying a lifecycle state. It is not a file tree and not a call graph. Build the model when the user asks, or when this repo has none for the area you are working in. Otherwise leave it standing — reading more code, tracing something or answering a question is not a reason to redraw, and a question about a node is answered with `showInBolt`, not a new graph. Everything is an upsert, so a local change is `upsertContainers` or `upsertComponents` for the parts that changed; the user keeps the boxes they arranged by hand.

**A Container** is a unit of responsibility: the components an engineer would want to understand, discuss, plan against or change together. Not a directory, not a package, not a service — and never the repository's folder structure retyped. Cluster on shared responsibility first, then shared change surface, then shared business concept, then execution relationship, then shared state. Structural proximity is supporting evidence only. Give every container `purpose` (the one thing it owns) and `reasoning` (why these pieces belong together).

**Ports** are the container's boundary: what meaningfully enters and leaves — `Quote Request` in, `Quote Received` and `Submission Failed` out. Name each port's `componentIds`, and a collapsed container still reads from the outside because every crossing relationship routes through the port that names the internal it touches.

**A Component** is a typed ontology object — `workflow`, `worker`, `db_table`, `external_vendor`, `scheduled_job`, `business_rule`, and so on. The type drives the icon, so a wrong type is a wrong picture; the name carries the project meaning. Do not create a component because a symbol exists. Low-level detail earns a place only when it changes understanding, and then as a child of a larger component via `parentId` — a `db_column` under its `db_table`.

**Hierarchy is shallow**: Domain → Container → optional sub-container → Components. Send it as `parentId` and `componentIds`, or as a `contains` relationship, which Bolt translates into the same thing. It is stored once and drawn as nesting.

**Relationships** say how responsibilities interact, not which function calls which. Draw the ones that explain the behaviour; do not try to record every possible edge.

**Planning happens in this same model.** A plan creates `proposed` Containers, Components, Ports and Relationships beside the discovered ones — never a separate set of plan nodes. They then move `proposed` → `hardened` → `implementing` → `implemented` with an upsert carrying only `{id, state}`, and the same nodes restyle rather than being replaced.

**Re-cluster when your understanding changes**, never because the folders did. `Carrier Integration` becoming `Standard Carrier Integration` and `Progressive Integration` is right when Progressive genuinely behaves differently. Components and their code references survive it: name a component in the new container's `componentIds` and Bolt moves it and says so.

**Code is evidence, not structure.** `codeReferences` are how an engineer gets from the model to the source. A container with 40 components is a container you have not thought about; aim for 3-8 components each, and 4-8 containers per domain.

**Budgets.** Container `name` 2-5 words naming the responsibility. `purpose` one sentence. `description` 1-3 sentences. `reasoning` one sentence. Component `description` 1-2 sentences: what it does and the identifier that decides what happens next. Nothing reproduces the source. Read the container names alone: they must explain the system to a PM.

## Code Conventions

- **ESM only in `src/`**: All files in `src/` must use ESM (`import`/`export`). Never use CommonJS (`require`/`module.exports`) — Vite cannot resolve named CJS exports.

## Tech Stack

Electron 39, React 19, TypeScript 5.9, Vite 5.4, Jotai 2.16, Tailwind CSS 4.1, Monaco Editor 0.55, xterm.js 6.0, node-pty 1.1, Prettier 3.8, Phosphor Icons.

Build: Electron Forge with three Vite configs (main, preload, renderer).
