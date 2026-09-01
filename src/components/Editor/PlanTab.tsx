import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls, RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { themeAtom } from "../../stores/themeStore";
import {
  planPiecesAtom,
  selectedPieceIdsAtom,
  selectedPiecesAtom,
  planCameraAtom,
  planErrorAtom,
  planDirectoryAtom,
  selectPieceAtom,
  clearPlanSelectionAtom,
  cubeHeight,
  hardnessOf,
  decisionCount,
  type PlanPiece,
  type PlanCamera,
} from "../../stores/planStore";
import { Prose } from "./FlowProse";

const CUBE = 1;
// One cube width of clearance on every side -- the lanes a character walks later.
const GAP = 1;
const STEP = CUBE + GAP;

const PANEL_MIN = 240;
const PANEL_MAX = 600;

const CARET = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

type Palette = {
  soft: THREE.Color;
  hard: THREE.Color;
  ground: string;
  lane: string;
  accent: string;
};

function usePalette(): Palette {
  const theme = useAtomValue(themeAtom);
  return useMemo(() => {
    const cs = getComputedStyle(document.documentElement);
    const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
    return {
      soft: new THREE.Color(v("--theme-error", "#ef4444")),
      hard: new THREE.Color(v("--theme-success", "#16a34a")),
      ground: v("--theme-bg-surface", "#16161a"),
      lane: v("--theme-border-subtle", "#2a2a30"),
      accent: v("--theme-accent", "#22d3ee"),
    };
  }, [theme]);
}

const gridShape = (n: number) => {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  return { cols, rows: Math.max(1, Math.ceil(n / cols)) };
};

const cellAt = (i: number, cols: number, rows: number): [number, number] => [
  ((i % cols) - (cols - 1) / 2) * STEP,
  (Math.floor(i / cols) - (rows - 1) / 2) * STEP,
];

function Cube({
  piece,
  at,
  selected,
  palette,
  onPick,
}: {
  piece: PlanPiece;
  at: [number, number];
  selected: boolean;
  palette: Palette;
  onPick: (id: string, additive: boolean) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const invalidate = useThree((s) => s.invalidate);
  const height = cubeHeight(piece);
  const color = useMemo(
    () => new THREE.Color().lerpColors(palette.soft, palette.hard, hardnessOf(piece)),
    [palette, piece],
  );

  useEffect(() => invalidate(), [hovered, selected, color, height, invalidate]);
  useEffect(() => {
    document.body.style.cursor = hovered ? "pointer" : "";
    return () => {
      document.body.style.cursor = "";
    };
  }, [hovered]);

  const lift = selected ? 0.5 : hovered ? 0.16 : 0;
  const glow = selected ? 0.6 : hovered ? 0.22 : 0;

  return (
    <RoundedBox
      args={[CUBE, height, CUBE]}
      radius={0.14}
      smoothness={4}
      position={[at[0], height / 2 + lift, at[1]]}
      // `delta` is how far the pointer travelled since it went down, so orbiting
      // across a cube and letting go does not read as a click on it.
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (e.delta > 4) return;
        onPick(piece.id, e.nativeEvent.metaKey || e.nativeEvent.ctrlKey);
      }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={glow}
        roughness={0.45}
        metalness={0.05}
      />
    </RoundedBox>
  );
}

function Lanes({ cols, rows, color }: { cols: number; rows: number; color: string }) {
  const geometry = useMemo(() => {
    // Boundaries sit half a step outside each cell centre, so the lines land in
    // the gaps rather than under the cubes for any grid shape.
    const bound = (i: number, count: number) => (i - count / 2) * STEP;
    const xs = Array.from({ length: cols + 3 }, (_, i) => bound(i - 1, cols));
    const zs = Array.from({ length: rows + 3 }, (_, i) => bound(i - 1, rows));
    const x0 = xs[0];
    const x1 = xs[xs.length - 1];
    const z0 = zs[0];
    const z1 = zs[zs.length - 1];
    const pts: number[] = [];
    for (const x of xs) pts.push(x, 0, z0, x, 0, z1);
    for (const z of zs) pts.push(x0, 0, z, x1, 0, z);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [cols, rows]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <lineSegments geometry={geometry} position-y={0.012}>
      <lineBasicMaterial color={color} transparent opacity={0.55} />
    </lineSegments>
  );
}

function Scene({
  pieces,
  selected,
  palette,
  saved,
  onPick,
  onCamera,
}: {
  pieces: PlanPiece[];
  selected: Set<string>;
  palette: Palette;
  saved: PlanCamera | null;
  onPick: (id: string, additive: boolean) => void;
  onCamera: (c: PlanCamera) => void;
}) {
  const { cols, rows } = gridShape(pieces.length);
  const span = Math.max(cols, rows) * STEP;
  const controls = useRef<any>(null);
  const restored = useRef(false);

  // Restored imperatively, not by subscription -- reading the saved camera as a
  // prop would re-render the whole scene on every frame of an orbit.
  useEffect(() => {
    if (restored.current || !saved || !controls.current) return;
    restored.current = true;
    const c = controls.current;
    c.object.position.set(...saved.position);
    c.target.set(...saved.target);
    c.update();
  }, [saved]);

  const report = useCallback(() => {
    const c = controls.current;
    if (!c) return;
    onCamera({
      position: c.object.position.toArray() as [number, number, number],
      target: c.target.toArray() as [number, number, number],
    });
  }, [onCamera]);

  return (
    <>
      <ambientLight intensity={0.85} />
      <directionalLight position={[span, span * 1.6, span * 0.6]} intensity={1.5} />
      <directionalLight position={[-span, span, -span]} intensity={0.4} />

      <mesh rotation-x={-Math.PI / 2} position-y={-0.001}>
        <planeGeometry args={[span * 6, span * 6]} />
        <meshStandardMaterial color={palette.ground} roughness={0.95} />
      </mesh>
      <Lanes cols={cols} rows={rows} color={palette.lane} />

      {pieces.map((piece, i) => (
        <Cube
          key={piece.id}
          piece={piece}
          at={cellAt(i, cols, rows)}
          selected={selected.has(piece.id)}
          palette={palette}
          onPick={onPick}
        />
      ))}

      <OrbitControls
        ref={controls}
        onEnd={report}
        enablePan
        maxPolarAngle={Math.PI / 2.15}
        minDistance={STEP}
        maxDistance={span * 8}
      />
    </>
  );
}

function Meter({ settled, total, color }: { settled: number; total: number; color: string }) {
  const pct = total ? Math.round((settled / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div
        className="h-2 flex-1 rounded-full overflow-hidden"
        style={{ background: "var(--theme-bg-input)" }}
      >
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="text-xs tabular-nums" style={{ color: "var(--theme-fg-muted)" }}>
        {pct}%
      </span>
    </div>
  );
}

function Panel({ palette }: { palette: Palette }) {
  const chosen = useAtomValue(selectedPiecesAtom);
  const [width, setWidth] = useState(340);
  const clear = useSetAtom(clearPlanSelectionAtom);

  const drag = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const move = (ev: MouseEvent) =>
      setWidth(Math.min(PANEL_MAX, Math.max(PANEL_MIN, startW + (startX - ev.clientX))));
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  if (!chosen.length) return null;

  const settled = chosen.reduce((n, p) => n + p.settled.length, 0);
  const total = chosen.reduce((n, p) => n + decisionCount(p), 0);
  const fill = new THREE.Color()
    .lerpColors(palette.soft, palette.hard, total ? settled / total : 0)
    .getStyle();
  const single = chosen.length === 1 ? chosen[0] : null;

  return (
    <div
      className="absolute right-0 top-0 bottom-0 flex"
      style={{ width, background: "var(--theme-bg-widget)", borderLeft: "1px solid var(--theme-border)" }}
    >
      <div className="w-1 cursor-col-resize flex-shrink-0" onMouseDown={drag} />
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <div
            className="text-sm font-medium uppercase tracking-wide"
            style={{ color: "var(--theme-fg)" }}
          >
            {single ? single.label : `${chosen.length} pieces`}
          </div>
          <button
            className="text-xs cursor-pointer"
            style={{ color: "var(--theme-fg-faint)" }}
            onClick={() => clear()}
            title="Clear selection"
          >
            clear
          </button>
        </div>

        {single?.summary && (
          <div className="text-xs leading-relaxed" style={{ color: "var(--theme-fg-muted)" }}>
            <Prose text={single.summary} />
          </div>
        )}

        <Meter settled={settled} total={total} color={fill} />

        <div className="flex gap-4 text-xs" style={{ color: "var(--theme-fg-faint)" }}>
          <span>SETTLED {settled}</span>
          <span>OPEN {total - settled}</span>
        </div>

        {total - settled > 0 && (
          <div className="flex flex-col gap-1.5">
            {chosen.flatMap((p) =>
              p.open.map((q) => (
                <div key={`${p.id}:${q}`} className="text-xs flex gap-1.5">
                  <span style={{ color: "var(--theme-fg-faint)" }}>▸</span>
                  <span className="min-w-0" style={{ color: "var(--theme-fg)" }}>
                    {q}
                    {!single && (
                      <span style={{ color: "var(--theme-fg-faint)" }}> ({p.label})</span>
                    )}
                  </span>
                </div>
              )),
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function PlanTab({ visible }: { visible: boolean; groupActive: boolean }) {
  const pieces = useAtomValue(planPiecesAtom);
  const selected = useAtomValue(selectedPieceIdsAtom);
  const directory = useAtomValue(planDirectoryAtom);
  const error = useAtomValue(planErrorAtom);
  const saved = useAtomValue(planCameraAtom);
  const setCamera = useSetAtom(planCameraAtom);
  const pick = useSetAtom(selectPieceAtom);
  const clear = useSetAtom(clearPlanSelectionAtom);
  const palette = usePalette();

  const onPick = useCallback(
    (id: string, additive: boolean) => pick({ id, additive }),
    [pick],
  );
  const onCamera = useCallback((c: PlanCamera) => setCamera(c), [setCamera]);

  // The footer reports what the user is pointing at, the way the flow canvas does.
  useEffect(() => {
    if (!visible) return;
    const names = pieces.filter((p) => selected.has(p.id)).map((p) => p.label);
    void window.mcp.selection({
      filePath: names.length ? `plan: ${names.join(", ")}` : "plan",
      selection: CARET,
    });
  }, [pieces, selected, visible]);

  useEffect(() => () => void window.mcp.selection({ selection: CARET }), []);

  const pressed = useRef<{ x: number; y: number } | null>(null);
  const { cols, rows } = gridShape(pieces.length);
  const span = Math.max(cols, rows) * STEP;

  return (
    <div
      className="absolute inset-0"
      style={{ visibility: visible ? "visible" : "hidden", background: "var(--theme-bg)" }}
    >
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        camera={{ position: [span * 0.9, span * 1.1, span * 1.4], fov: 45 }}
        onPointerDown={(e) => (pressed.current = { x: e.clientX, y: e.clientY })}
        onPointerMissed={(e) => {
          const down = pressed.current;
          if (!down) return;
          if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
          clear();
        }}
      >
        <Scene
          pieces={pieces}
          selected={selected}
          palette={palette}
          saved={saved}
          onPick={onPick}
          onCamera={onCamera}
        />
      </Canvas>

      {!pieces.length && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="text-center text-xs" style={{ color: "var(--theme-fg-faint)" }}>
            <div>No plan drawn for {directory || "this workspace"}.</div>
            <div className="mt-1">Ask claude for one with /bolt plan</div>
          </div>
        </div>
      )}

      {error && (
        <div
          className="absolute left-3 top-3 px-2 py-1 rounded text-xs"
          style={{ background: "var(--theme-bg-widget)", color: "var(--theme-error)" }}
        >
          {error}
        </div>
      )}

      <Panel palette={palette} />
    </div>
  );
}
