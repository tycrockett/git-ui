# AGENTS.md — pty daemon

## Scope

The standalone PTY daemon: it owns every `node-pty` process, their scrollback rings, and the **`lastCommand` shell-integration capture** that gives plain shells their terminal label. It deliberately knows nothing about React, workspaces, or tabs — the renderer reaches it only through `main.js`'s `pty:*` handlers (`../AGENTS.md`), and the label is *assembled* in `main.js`, not here.

## Landmarks

- `daemon.js:43` `sessions` — the authoritative session Map; shape documented in the trailing comment. Built at `:284-292` (spawn) and **again separately** at `:362` (respawn).
- `daemon.js:57` `livePtys` — secondary pid → proc registry, for the orphan sweep.
- `daemon.js:93` `ZSHENV` / `:99` `_bolt_report_cmd` — the injected zsh `preexec` hook that printf's the label out as an OSC sequence.
- `daemon.js:123` `OSC_CMD_RE` / `:125` `captureCommand` — parses it back off the output stream into `session.lastCommand` (`:136`). **This is the label source for non-Claude terminals.**
- `daemon.js:377` `handleList` — the wire shape the renderer sees (`sessionId, pid, cwd, cols, rows, lastCommand, alive`). Mirrored in `../vite-env.d.ts:93-103`.
- `daemon.js:397` `handleAttach` — returns the whole ring as one `replay` string. `:411` `handleReconcile` kills detached sessions absent from `keep`.
- `ringBuffer.js:6` — 5 MB per session, evicts whole chunks. `protocol.js:10` — length-prefixed JSON, 4-byte BE header, **no size cap**.

## Flow — how a shell command becomes a label

`ZDOTDIR` → injected `.zshenv` → zsh `preexec` fires `printf '\e]6973;<cmd>\a'` → bytes ride the normal output stream → `wireSession`'s `onData` (`:219-225`) calls `captureCommand` → `session.lastCommand` → `handleList` → `main.js` `pty:status` picks it (`main.js:613`) for non-Claude terminals → `TermInfo.label`. xterm ignores the unknown OSC, so nothing is drawn.

## Reuse

- **`lastCommand` is the template for any new per-session field.** Five edits: both session literals (`:284-292` *and* `:362`), populate beside `captureCommand` in `onData` (`:223`), push in `handleList` (`:377`), declare in `../vite-env.d.ts`. It then flows free through `../ptyDaemonClient.js` → `main.js` `pty:list` (pass-through).
- `captureCommand` + `OSC_CMD_RE` is also the template for a **real** OSC 0/2 terminal title — the daemon forwards raw bytes, so nothing needs stripping first. No title is captured today (verified: no `onTitleChange` / `]0;` / `]2;` anywhere in the repo).
- `resolveSpawnCwd` (`:145`) already handles a missing/deleted cwd; don't re-check before spawning.

## Gotchas

- **Spawn and respawn build the session literal twice.** A field added to only one silently vanishes on sleep/wake respawn. `handleRespawn` also does **not** carry `shell` over (`:349` recomputes it) — copy any new field explicitly.
- **zsh only** (`:92` ponytail note, gated by the regex at `:113`). bash/fish never set `lastCommand`, so those terminals permanently show the status-word fallback. That reads like a bug and isn't.
- **Daemon lifetime ≠ window lifetime.** It's `detached` + `unref`'d and survives renderer reload and sleep/wake — but `_freshStart` SIGTERMs the pidfile daemon on the first connect of **every app launch** (`../ptyDaemonClient.js:30,52-55`), and `shutdown()` SIGKILLs every pty (`:521`). So nothing here survives an app restart; cross-restart state must go in `session.json` (`../stores/AGENTS.md`).
- Idle shutdown after **5 min** with zero sessions *and* zero clients (`:45-46,199-208`). `MAX_SESSIONS = 64` with **silent** eviction of the oldest *detached* session (`:50,239-248`).
- A respawn installs a fresh `RingBuffer` (`:358`), so reattaching after respawn replays nothing.
- OSC reassembly caps at 4 KB and a marker split at an exact chunk boundary can be lost (`:137-140`).
- `write`/`resize`/`detach` are fire-and-forget with no id and are **silently dropped when disconnected** (`../ptyDaemonClient.js:77,83,118`).
- Declared-vs-actual mismatch: `spawn`/`respawn` return `{sessionId, pid}` but `../vite-env.d.ts:88,111-116` declares only `{sessionId}`.

## Why

- The daemon exists so PTYs outlive the renderer — a reload or a window close must not kill your shells, which is why it's detached. GC happens at restore: `loadSession` (`../stores/editorStore.ts`) kills every session from its startup `list` snapshot that no saved tab attached to. `reconcile` alone can't do it — `main.js` is one client attached to everything it spawned, so its detached-only rule never fires for this app's own sessions.
- The label is captured via a **custom private OSC (6973)** rather than parsing the prompt or scraping output: shell integration is the only way to know what command actually ran, and a private OSC is invisible to xterm so it costs nothing visually. Status detection deliberately went the other way — timestamp-based, not content-based (see `../AGENTS.md`), because output-scanning for "busy" is fragile across tools.
- `lastCommand` lives on the session rather than in `main.js` so it survives renderer reload; the Claude half of the label is *not* stored at all, because it's recoverable from Claude's own transcript on disk.
