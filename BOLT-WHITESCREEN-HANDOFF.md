# Handoff — Bolt tab white-screens the whole app

## Symptom
`npm start` opens a blank white window. Every launch. No vite error overlay, no
main-process error.

## What it actually is (verified)
The renderer throws `Maximum update depth exceeded` inside `@xyflow/react`'s
`<StoreUpdater>` about 5s after load. There is **no error boundary anywhere** in
the app (`grep -rn "ErrorBoundary\|componentDidCatch" src/` → zero hits), so React
unmounts the entire tree and leaves an empty `#root`. That is the white screen.

The throwing component is the Bolt canvas. `session.json` restores a
`mode: "bolt"` tab at startup, so the crash happens before anything paints.

Proven by isolation: launching a copy of the real app state with the `bolt` tab
stripped out of `session.json` → no error, app renders normally. Putting it back →
122 `BoltTabInner` renders in a burst, then the throw.

## Mechanism (inferred, grounded in the stack)
Throw stack (dev build, React 19):

```
forceStoreRerender  <- zustand setState  <- setNodes (@xyflow_react.js:8663)
  <- StoreUpdater effect (@xyflow_react.js:6400)  <- commitHookEffectListMount
```

`StoreUpdater` (see `node_modules/@xyflow/react/dist/esm/index.js`, the
`fieldsToTrack` effect) writes `props.nodes` into xyflow's store whenever the prop
**identity** changes.

`src/components/Editor/BoltTab.tsx:212-235` — the "same shape, keep positions"
branch — rebuilds every node object on each run:

```ts
return built.map((node) => {
  const was = previous.get(node.id);
  return was ? { ...node, position: was.position, width: was.width, height: was.height, style: was.style } : node;
});
```

That spread produces fresh node objects without xyflow's internal `measured`
field, so xyflow re-measures → emits `dimensions` changes → `handleNodesChange`
(line ~284) → local `setNodes` → new `nodes` prop identity → `StoreUpdater` writes
the store → re-render → round again. React trips its 50-nested-update limit and
throws.

Corroborating measurement: the second layout pass at `BoltTab.tsx:241` ran 59
times and **always bailed** — `measuredRef.current === shapeKey` was still `false`
and `useNodesInitialized()` never settled true, which is what a permanent
re-measure loop looks like.

## Where to fix
- `src/components/Editor/BoltTab.tsx:208-258` — the two layout effects
  (`setEdges`, the shape/position effect, the measured second pass).
- Direction worth trying first: stop replacing node objects. Mutate/patch only the
  fields that changed, or keep xyflow's node objects (`getNodes()`) as the base
  instead of `built`, so `measured` survives. Also consider not calling `setNodes`
  at all in the same-shape branch when nothing moved.
- Independently worth doing: one error boundary around the tab bodies in
  `src/components/Editor/EditorGroup.tsx` (~line 462-486), so a broken panel can
  never blank the whole IDE again.

## Unblock without fixing
Close the Bolt tab, or with the app shut:

```bash
python3 - <<'PY'
import json, pathlib
p = pathlib.Path.home() / "Library/Application Support/Bolt/session.json"
d = json.load(p.open())
for g in d["active"]["groups"]:
    g["tabs"] = [t for t in g["tabs"] if t.get("mode") != "bolt"]
json.dump(d, p.open("w"))
PY
```

## How to see renderer errors at all (this was the hard part)
The app's devtools call is commented out (`src/main.js:1775`) and renderer console
output never reaches the forge terminal. Run a **second** instance against its own
state — `src/main.js:34` already supports it — with logging on:

```bash
S=/tmp/bolt-diag && mkdir -p $S/ud
cp ~/Library/Application\ Support/Bolt/*.json $S/ud/
(tail -f /dev/null | ELECTRON_ENABLE_LOGGING=1 BOLT_USER_DATA_DIR=$S/ud \
  BOLT_PTYD_SOCKET=/tmp/bolt-diag.sock npx electron-forge start \
  -- --remote-debugging-port=9333 > $S/forge.log 2>&1) &
grep -i "maximum update\|uncaught" $S/forge.log
```

Two gotchas: `electron-forge start` quits the app the moment stdin hits EOF, hence
the `tail -f /dev/null` pipe; and the ptyd socket path must stay short (a
long scratch path gives `listen EINVAL`, harmless but noisy).

With `--remote-debugging-port=9333` up, CDP over
`http://localhost:9333/json/list` works — `Debugger.setBreakpointByUrl` with
`urlRegex: 'BoltTab\\.tsx'` plus `Debugger.evaluateOnCallFrame` is how the render
counts and dep identities above were measured. Note CDP snaps breakpoints to the
nearest statement, and a breakpoint on a `useEffect(...)` call can pause in the
render phase rather than the effect body — check the frame's caller
(`renderWithHooks` vs `commitHookEffectListMount`) before drawing conclusions.

## Not related
`BoltTab.tsx` and the whole `src/services/ontology/*` tree came in from the
`builder` branch. The merge conflict resolutions in this working tree
(`EditorGroup.tsx` `PANEL_ICONS`, `editorStore.ts` `PANEL_MODES`/`PANEL_LABELS`
gaining `bolt`, the regenerated `package-lock.json`) are unrelated to the loop and
typecheck clean.
