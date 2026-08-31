# Migration Notes

## App rename: Grove → Bolt (userData directory move)

The app's `productName` was changed from **Grove** to **Bolt** (commit `0fc625f`).
Electron derives the userData directory from the app name via
`app.getPath("userData")` (`src/main.js:23`), so the rename points the app at a
**new, empty data directory**. Persisted state (`settings.json`, `session.json`,
`theme.json`, `tree-state.json`, `mru.json`, keybindings, etc.) does **not** move
automatically — each machine keeps its old files under the previous name.

### Where the data lives

| Platform | Old (Grove) | New (Bolt) |
|----------|-------------|------------|
| Linux    | `~/.config/Grove` | `~/.config/Bolt` |
| macOS    | `~/Library/Application Support/Grove` | `~/Library/Application Support/Bolt` |
| Windows  | `%APPDATA%\Grove` | `%APPDATA%\Bolt` |

### Manual migration (Linux example)

Do this **while the app is closed** — the running app rewrites these files from
in-memory state on exit and will clobber a live copy.

```bash
cp -p ~/.config/Grove/settings.json \
      ~/.config/Grove/session.json \
      ~/.config/Grove/theme.json \
      ~/.config/Grove/tree-state.json \
      ~/.config/Grove/mru.json \
      ~/.config/Bolt/
```

The original Grove files are left untouched, so this is safe to redo.
