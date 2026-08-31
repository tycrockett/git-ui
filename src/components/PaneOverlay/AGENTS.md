# AGENTS.md — PaneOverlay (the ⌘' pane chord panel)

# Purpose

The keycap panel that appears on ⌘' (⌃' off-mac) and turns a single letter into a pane operation —
split, move a tab between columns, focus a column, reorder, rotate, equalize, maximize.

# Responsibilities

Owns: the letter→action table, the panel's rendering and press/exit animation, and the capture-phase
`keydown` handler that is the only key listener alive while the panel is up.

Does not own: what an action actually does to the editor columns (`stores/editorStore.ts:1175`
`paneActionAtom`), whether an action is legal in the current layout
(`services/panes/paneActions.ts:44` `isAvailable`), or which actions leave the panel open
(`paneActions.ts:68` `keepsOverlayOpen`). The overlay only asks and dispatches.

# Architecture

`cmd+'` (`services/keybindings/keybindings.ts:126`) → `panes.activate` handler (`:227`) →
`activatePaneOverlayAtom` → `paneOverlayActiveAtom` flips true → `PaneOverlay`'s effect installs a
document-level capture keydown → letter resolves through `ROWS`/`BY_KEY` → `paneActionAtom` mutates
the columns → the overlay closes, unless `keepsOverlayOpen(action)`.

Mounted once, unconditionally, at `App.tsx:658`; it renders `null` when inactive. Availability is
read live from `columnsStateAtom` both for dimming and for the guard before dispatch.

# Important Files

- `PaneOverlay.tsx` — the whole component: `ROWS`, `resolve`, the key handler, the panel markup.
- `../../stores/paneOverlayStore.ts` — `paneOverlayActiveAtom` plus activate/deactivate write atoms.
- `../../services/panes/paneActions.ts` — `PaneAction` union, `isAvailable`, `keepsOverlayOpen`,
  `equalWidths`/`maximizedWidths`. Deliberately node-importable (structural `PaneState`).
- `../../stores/editorStore.ts:1175` — `paneActionAtom`, the one place actions are applied.

# Key Concepts

- **"tab pane" / "tab-pane" means this overlay** — the ⌘' panel (the user's own name for it, e.g.
  commit `update tab-pane`). It is *not* an `EditorGroup` tab strip and *not* the workspace tab strip
  in the header.
- `ROWS` is the single source of truth for letter→action; `BY_KEY` is derived from it, so a new
  binding is one entry. Current letters: D/F split, E/R move tab, C/V focus column, Q/W reorder tab,
  A rotate columns, S equalize widths, Z maximize/restore.
- **Sticky actions** — `keepsOverlayOpen` is true for `move-*` and `reorder-*`, so those repeat and
  the keycap springs back on a timer instead of the panel closing.
- Unavailable actions are dimmed to 0.25 opacity and swallowed, not passed through — the panel stays
  open so the layout doesn't silently disagree with what you pressed.

# How to Extend

Adding an action: extend the `PaneAction` union, add its `isAvailable` case, add its `paneActionAtom`
case, then one `ROWS` entry with a free letter. Rebinding is just the `keys` field.

# Coding Conventions

Inline `style` objects, no CSS module; theme values come from `--theme-*` CSS custom properties and
motion from `--ease-snap` / `--juice-stagger`. The store is grabbed once via
`useRef(getDefaultStore()).current` so the effect doesn't re-run.

# Common Pitfalls

- `hooks/useKeyboardShortcuts.ts:71` returns early while `paneOverlayActiveAtom` is true, so the
  global keybinding layer never sees a second ⌘'. Both closing (`Escape`) and the cycle (`'` with
  meta/ctrl, which hands off to `WorkspaceOverlay` via `activateWorkspaceOverlayAtom`) live only in
  the overlay's own handler. `WorkspaceOverlay` mirrors it and hands back. There is no ⌘/ binding.
- That handler `preventDefault()`s and `stopPropagation()`s **every** key, so while the panel is up
  only Esc, ⌘', and `ROWS` letters do anything at all.
- `resolve` rejects any modifier, so a `ROWS` letter with shift/alt held is a no-op.
- `pressed` intentionally outlives `active` by one animation (the exit depress). The
  `onAnimationEnd` guard checks `e.target === e.currentTarget` because the rows' own rise-in
  animation bubbles and would tear the panel down early.

# Testing

None known. No test runner is configured in this repo.

# Performance Notes

None known.

# Security Notes

None known.

# Known Issues

`paneActions.ts:77` carries a `ponytail:` note — `MAXIMIZED_FRACTION` is a fixed 60/40 split rather
than a setting; upgrade path is making it configurable if anyone asks.

# Examples

```ts
const ROWS: Row[][] = [
  [
    { keys: "D", label: "Split left", action: "split-left" },
    { keys: "F", label: "Split right", action: "split-right" },
  ],
  ...
];
```
