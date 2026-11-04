import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Canvas, useFrame } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { PULSE_MS, transcriptAtom, type CardNode, type Transcript } from "../../stores/transcriptStore";
import { openFileAtom } from "../../stores/editorStore";
import { loadRipwireMap, type RipwireMap } from "../../services/ripwireMap";
import { cardIcon } from "./TranscriptPanel";

const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const MAX_TOOLS = 16;
const POOL = 48;
const GLOW_MS = 3000;

type V3 = [number, number, number];

// The 2D panel's plane, M-8,-6 L8,0 L-8,6 L-4,0, nose along +x.
const PLANE = new THREE.ShapeGeometry(
  new THREE.Shape([new THREE.Vector2(-8, -6), new THREE.Vector2(8, 0), new THREE.Vector2(-8, 6), new THREE.Vector2(-4, 0)]),
).scale(0.22, 0.22, 0.22);

// A plane and two fading copies trailing it, as the 2D PulseDot draws them.
const COPIES = [
  { lag: 80, scale: 0.55, alpha: 0.25 },
  { lag: 40, scale: 0.75, alpha: 0.5 },
  { lag: 0, scale: 1, alpha: 1 },
];

const UP = new THREE.Vector3(0, 1, 0);

// flightPath from the 2D panel in 3D: a curve that banks to one side, seeded by the pulse id so it never jumps.
function flight(a: THREE.Vector3, b: THREE.Vector3, id: number) {
  const u = b.clone().sub(a);
  const len = u.length() || 1;
  u.divideScalar(len);
  const side = new THREE.Vector3().crossVectors(u, UP);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize().multiplyScalar(id % 2 ? 1 : -1);
  const bank = Math.max(4, len * 0.35) * (0.5 + ((id * 0.618) % 1));
  const c1 = a.clone().addScaledVector(u, len * 0.25).addScaledVector(side, bank);
  const c2 = b.clone().addScaledVector(u, -len * 0.25).addScaledVector(side, bank * 0.6);
  return new THREE.CubicBezierCurve3(a, c1, c2, b);
}

function themeColor(v: string): THREE.Color {
  const name = v.match(/var\((--[^)]+)\)/)?.[1] ?? v;
  const raw = name.startsWith("--") ? getComputedStyle(document.documentElement).getPropertyValue(name).trim() : name;
  return new THREE.Color(raw || "#888");
}

function agentAt(i: number): V3 {
  const r = 16 + i * 1.5;
  const a = i * 2.4;
  return [Math.cos(a) * r, ((i % 3) - 1) * 3, Math.sin(a) * r];
}

function around(c: V3, k: number, n: number, r: number): V3 {
  const a = (k / n) * Math.PI * 2;
  return [c[0] + Math.cos(a) * r, c[1] + 1.5 + (k % 2) * 2.5, c[2] + Math.sin(a) * r];
}

function Scene({ t, map, cwd }: { t: Transcript; map: RipwireMap | null; cwd: string }) {
  const openFile = useSetAtom(openFileAtom);
  const radius = map?.radius ?? 40;
  const colors = useMemo(
    () => ({
      dim: themeColor("var(--theme-fg-faint)"),
      sun: themeColor("var(--theme-warning)"),
      agent: themeColor("var(--theme-info)"),
      read: themeColor("var(--theme-warning)"),
      write: themeColor("var(--theme-success)"),
    }),
    [],
  );

  const rel = (file: string) => (file.startsWith(`${cwd}/`) ? file.slice(cwd.length + 1) : file);
  const index = useMemo(() => new Map(map?.files.map((f, i) => [f.path, i]) ?? []), [map]);
  const maxK = useMemo(() => Math.max(1e-9, ...(map?.files.map((f) => f.k) ?? [0])), [map]);

  const agents = t.nodes.filter((n) => n.column === "agent");
  const tools = t.nodes
    .filter((n) => n.column === "tool")
    .sort((a, b) => (t.touched[b.id] ?? 0) - (t.touched[a.id] ?? 0))
    .slice(0, MAX_TOOLS);
  const files = t.nodes.filter((n) => n.column === "file" && n.file);
  const offMap = [...new Set(files.map((n) => rel(n.file!)).filter((p) => !index.has(p)))];
  const done = new Set(t.done);

  const lit = new Map<number, { at: number; write: boolean }>();
  for (const n of files) {
    const i = index.get(rel(n.file!));
    if (i === undefined) continue;
    const prev = lit.get(i);
    const at = t.seenAt[n.id] ?? 0;
    lit.set(i, { at: Math.max(prev?.at ?? 0, at), write: !!prev?.write || WRITE_TOOLS.has(n.kind ?? "") });
  }

  const live = useRef({ t, agents, tools, lit, offMap });
  live.current = { t, agents, tools, lit, offMap };

  const where = (id: string): V3 => {
    const { t, agents, tools } = live.current;
    if (id === "main") return [0, 0, 0];
    const ai = agents.findIndex((n) => n.id === id);
    if (ai >= 0) return agentAt(ai);
    if (tools.some((n) => n.id === id)) {
      const ownerOf = (tid: string) => t.edges.find((e) => e.to === tid)?.from ?? "main";
      const owner = ownerOf(id);
      const siblings = tools.filter((n) => ownerOf(n.id) === owner);
      const k = siblings.findIndex((n) => n.id === id);
      // The sun's halo has radius 4.6, so main's cards need a wider ring than an agent's.
      return around(owner === id ? [0, 0, 0] : where(owner), k, siblings.length, owner === "main" ? 6 + siblings.length : 3 + siblings.length);
    }
    const node = t.nodes.find((n) => n.id === id);
    if (node?.file) {
      const p = rel(node.file);
      const i = index.get(p);
      if (i !== undefined) return [map!.files[i].x, map!.files[i].y, map!.files[i].z];
      return ring(live.current.offMap.indexOf(p), live.current.offMap.length);
    }
    return [0, 0, 0];
  };
  const ring = (i: number, n: number): V3 => {
    const a = (i / Math.max(1, n)) * Math.PI * 2;
    return [Math.cos(a) * radius * 1.25, 0, Math.sin(a) * radius * 1.25];
  };

  const instances = useRef<THREE.InstancedMesh>(null);
  const agentRefs = useRef<(THREE.Mesh | null)[]>([]);
  const toolRefs = useRef<(THREE.Group | null)[]>([]);
  const pulseRefs = useRef<(THREE.Mesh | null)[]>([]);
  const sunHalo = useRef<THREE.Mesh>(null);
  const [hover, setHover] = useState<number | null>(null);

  const linkGeometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    if (!map) return g;
    const pts = map.links.flatMap(([a, b]) => [map.files[a].x, map.files[a].y, map.files[a].z, map.files[b].x, map.files[b].y, map.files[b].z]);
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [map]);
  useEffect(() => () => linkGeometry.dispose(), [linkGeometry]);

  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), c: new THREE.Color(), q: new THREE.Quaternion(), s: new THREE.Vector3(), p: new THREE.Vector3() }), []);
  const pulseColors = useMemo(() => new Map<string, THREE.Color>(), []);

  useLayoutEffect(() => {
    const mesh = instances.current;
    if (!mesh || !map) return;
    map.files.forEach((_, i) => mesh.setColorAt(i, colors.dim));
  }, [map, colors]);

  useFrame(({ clock, camera }) => {
    const time = clock.getElapsedTime();
    const now = Date.now();
    const { t, agents, tools, lit } = live.current;

    const mesh = instances.current;
    if (mesh && map) {
      map.files.forEach((f, i) => {
        const l = lit.get(i);
        const glow = l ? 0.45 + 0.55 * Math.exp(-(now - l.at) / GLOW_MS) : 0;
        const size = (0.35 + Math.sqrt(f.k / maxK) * 1.2) * (1 + glow * 0.8) * (hover === i ? 1.6 : 1);
        tmp.m.compose(tmp.p.set(f.x, f.y, f.z), tmp.q, tmp.s.setScalar(size));
        mesh.setMatrixAt(i, tmp.m);
        tmp.c.copy(colors.dim).lerp(l?.write ? colors.write : colors.read, glow);
        mesh.setColorAt(i, tmp.c);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    agents.forEach((_, i) => agentRefs.current[i]?.position.set(...agentAt(i)));
    tools.forEach((n, i) => toolRefs.current[i]?.position.set(...where(n.id)));
    sunHalo.current?.scale.setScalar(1 + Math.sin(time * 1.5) * 0.06);

    const edges = new Map(t.edges.map((e) => [e.id, e]));
    let used = 0;
    for (const p of t.pulses) {
      if (used + COPIES.length > POOL * COPIES.length) break;
      const edge = edges.get(p.edgeId);
      if (!edge || now < p.at + p.delay) continue;
      const [from, to] = p.reverse ? [edge.to, edge.from] : [edge.from, edge.to];
      const curve = flight(new THREE.Vector3(...where(from)), new THREE.Vector3(...where(to)), p.id);
      // Same rule as the 2D panel: crossing the whole map takes PULSE_MS, so no leg outlasts what the store schedules.
      const ms = PULSE_MS * Math.min(1, Math.max(0.25, curve.v0.distanceTo(curve.v3) / (radius * 2)));
      if (now > p.at + p.delay + COPIES[0].lag + ms) continue;
      if (!pulseColors.has(p.color)) pulseColors.set(p.color, themeColor(p.color));
      for (const c of COPIES) {
        const plane = pulseRefs.current[used++];
        if (!plane) continue;
        const k = (now - p.at - p.delay - c.lag) / ms;
        plane.visible = k >= 0 && k <= 1;
        if (!plane.visible) continue;
        const at = curve.getPoint(k);
        const ahead = curve.getTangent(k);
        const facing = camera.position.clone().sub(at);
        facing.sub(ahead.clone().multiplyScalar(facing.dot(ahead))).normalize();
        plane.quaternion.setFromRotationMatrix(tmp.m.makeBasis(ahead, facing.clone().cross(ahead), facing));
        plane.position.copy(at);
        plane.scale.setScalar(c.scale);
        const mat = plane.material as THREE.MeshBasicMaterial;
        mat.color.copy(pulseColors.get(p.color)!);
        mat.opacity = c.alpha * (k < 0.9 ? 1 : (1 - k) / 0.1);
      }
    }
    for (let i = used; i < POOL * COPIES.length; i++) if (pulseRefs.current[i]) pulseRefs.current[i]!.visible = false;
  });

  const hovered = hover !== null && map ? map.files[hover] : null;

  return (
    <>
      <ambientLight intensity={0.4} />
      <pointLight position={[0, 0, 0]} intensity={400} color={colors.sun} />

      {map && (
        <>
          <lineSegments geometry={linkGeometry}>
            <lineBasicMaterial color={colors.dim} transparent opacity={0.18} />
          </lineSegments>
          <instancedMesh
            ref={instances}
            args={[undefined, undefined, map.files.length]}
            onPointerMove={(e) => (e.stopPropagation(), setHover(e.instanceId ?? null))}
            onPointerOut={() => setHover(null)}
            onClick={(e) => e.instanceId !== undefined && openFile(`${cwd}/${map.files[e.instanceId].path}`)}
          >
            <sphereGeometry args={[0.6, 12, 12]} />
            <meshBasicMaterial toneMapped={false} />
          </instancedMesh>
        </>
      )}
      {hovered && (
        <Html position={[hovered.x, hovered.y + 2, hovered.z]} center style={{ pointerEvents: "none" }}>
          <div className="text-[11px] whitespace-nowrap px-1.5 py-0.5 rounded" style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}>
            {hovered.path}
          </div>
        </Html>
      )}

      {offMap.map((p, i) => (
        <mesh key={p} position={ring(i, offMap.length)} onClick={() => openFile(p.startsWith("/") ? p : `${cwd}/${p}`)}>
          <sphereGeometry args={[0.7, 12, 12]} />
          <meshBasicMaterial color={colors.read} toneMapped={false} />
        </mesh>
      ))}

      <mesh>
        <sphereGeometry args={[3, 32, 32]} />
        <meshBasicMaterial color={colors.sun} toneMapped={false} />
      </mesh>
      <mesh ref={sunHalo}>
        <sphereGeometry args={[4.6, 32, 32]} />
        <meshBasicMaterial color={colors.sun} transparent opacity={0.18} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>

      {agents.map((n, i) => (
        <mesh key={n.id} ref={(el) => void (agentRefs.current[i] = el)}>
          <sphereGeometry args={[1.1, 20, 20]} />
          <meshStandardMaterial color={colors.agent} emissive={colors.agent} emissiveIntensity={0.6} transparent opacity={done.has(n.id) ? 0.3 : 1} />
          <Label node={n} faded={done.has(n.id)} />
        </mesh>
      ))}

      {tools.map((n, i) => (
        <group key={n.id} ref={(el) => void (toolRefs.current[i] = el)}>
          <ToolCard node={n} />
        </group>
      ))}

      {Array.from({ length: POOL * COPIES.length }, (_, i) => (
        <mesh key={i} ref={(el) => void (pulseRefs.current[i] = el)} geometry={PLANE} visible={false}>
          <meshBasicMaterial toneMapped={false} transparent depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}

      <OrbitControls makeDefault enableDamping />
    </>
  );
}

function Label({ node, faded }: { node: CardNode; faded: boolean }) {
  return (
    <Html position={[0, 1.8, 0]} center style={{ pointerEvents: "none", opacity: faded ? 0.4 : 1 }}>
      <div className="text-[10px] whitespace-nowrap" style={{ color: "var(--theme-fg-muted)" }}>
        {node.title}
      </div>
    </Html>
  );
}

function ToolCard({ node }: { node: CardNode }) {
  const Icon = cardIcon(node);
  return (
    <Html center distanceFactor={40} style={{ pointerEvents: "none" }}>
      <div
        className="flex items-center gap-1 px-2 py-1 rounded text-[11px] whitespace-nowrap"
        style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
      >
        <Icon size={14} weight="duotone" />
        {node.title}
      </div>
    </Html>
  );
}

export function OrbitPanel({ termId, cwd }: { termId: string; cwd: string }) {
  const t = useAtomValue(transcriptAtom(termId));
  const [map, setMap] = useState<RipwireMap | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setMap(undefined);
    loadRipwireMap(cwd).then((m) => live && setMap(m));
    return () => void (live = false);
  }, [cwd]);
  const radius = map?.radius ?? 40;

  return (
    <div className="relative w-full h-full" style={{ background: "var(--theme-bg)" }}>
      <Canvas camera={{ position: [0, radius * 0.7, radius * 2.2], fov: 50, far: radius * 20 }}>
        <Scene t={t} map={map ?? null} cwd={cwd} />
      </Canvas>
      {map === null && (
        <div className="absolute bottom-2 left-2 text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
          No code map. Install it with <code>brew install casonadams/tap/ripwire-rs</code>.
        </div>
      )}
      {map === undefined && (
        <div className="absolute bottom-2 left-2 text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
          Mapping the code…
        </div>
      )}
    </div>
  );
}
