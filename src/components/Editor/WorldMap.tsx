import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { TYPE_ICONS } from "./boltIcons";
import { TYPE_FAMILY, TYPE_SHAPE } from "../../services/ontology/visuals";
import { HEX_SLOTS, LAND_TYPES, cost, footprint } from "../../services/world/capacity";
import { corners, key, parseKey, toPixel, type Hex, type Point } from "../../services/world/hex";
import { borderEdges, routePoints, routeShape, structurePoint, type Route } from "../../services/world/route";
import { structureShape } from "../../services/world/structure";
import { EXTERNAL_TERRITORY } from "../../services/world/types";
import {
  cameraTargetAtom,
  clearSelectionAtom,
  hiddenIdsAtom,
  ontologyAtom,
  routesAtom,
  selectNodeAtom,
  selectedIdsAtom,
  territoriesAtom,
  territoryHexesAtom,
  traceAtom,
  traceStepsAtom,
  viewportAtom,
  worldAtom,
} from "../../stores/ontologyStore";
import type { Component } from "../../services/ontology/types";

// The world. Land is hexes, territory is the hexes a responsibility owns, structures
// stand in fixed slots on them and relationships are roads laid over the tiles. Nothing
// here decides where anything goes -- placement is upstream and permanent. This draws
// what is already true and lets the camera move over it.

const HEX = 46;
const LABEL_ZOOM = 1.05;
const ICON_ZOOM = 0.4;
const TERRITORY_LABEL_ZOOM = 0.16;
const MIN_ZOOM = 0.08;
const MAX_ZOOM = 3.5;

// Ownership colour is a property of the territory, never of what stands on it: the
// ground says whose land this is, the structure says what kind of thing it is.
function territoryHue(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 360;
}

const polygonPoints = (hex: Hex, size: number) =>
  corners(hex, size)
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

type Camera = { x: number; y: number; zoom: number };

export function WorldMap() {
  const record = useAtomValue(ontologyAtom);
  const world = useAtomValue(worldAtom);
  const terr = useAtomValue(territoriesAtom);
  const territoryHexes = useAtomValue(territoryHexesAtom);
  const routes = useAtomValue(routesAtom);
  const selected = useAtomValue(selectedIdsAtom);
  const hidden = useAtomValue(hiddenIdsAtom);
  const traceSteps = useAtomValue(traceStepsAtom);
  const [savedCamera, saveCamera] = useAtom(viewportAtom);
  const [target, setTarget] = useAtom(cameraTargetAtom);
  const selectNode = useSetAtom(selectNodeAtom);
  const clearSelection = useSetAtom(clearSelectionAtom);
  const setTrace = useSetAtom(traceAtom);

  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 1200, height: 800 });
  const [camera, setCamera] = useState<Camera>(() => savedCamera ?? { x: 0, y: 0, zoom: 0.7 });
  const dragRef = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const framedRef = useRef(false);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Every parcel, with how full it is: a dense tile reads more solid, so a busy corner
  // of the world looks busy before anything is read.
  const tiles = useMemo(() => {
    const fullness = new Map<string, number>();
    for (const [id, at] of Object.entries(world.placements)) {
      const component = record?.components[id];
      if (!component) continue;
      const k = key(at);
      fullness.set(k, (fullness.get(k) ?? 0) + cost(component.type));
    }
    return Object.entries(world.owners).map(([hexKey, territory]) => ({
      hexKey,
      hex: parseKey(hexKey),
      territory,
      full: Math.min(1, (fullness.get(hexKey) ?? 0) / HEX_SLOTS),
    }));
  }, [world, record]);

  const borders = useMemo(() => borderEdges(world), [world]);

  const structures = useMemo(() => {
    if (!record) return [];
    return Object.entries(world.placements)
      .map(([id, at]) => {
        const component = record.components[id];
        if (!component || LAND_TYPES.has(component.type)) return null;
        const centre = toPixel({ q: at.q, r: at.r }, HEX);
        const weight = cost(component.type);
        const { at: offset, radius } = footprint(at.slot, weight, HEX);
        return {
          id,
          component,
          x: centre.x + offset.x,
          y: centre.y + offset.y,
          radius,
          weight,
        };
      })
      .filter((s): s is NonNullable<typeof s> => !!s);
  }, [record, world]);

  const labels = useMemo(() => {
    const out: Array<{ id: string; name: string; x: number; y: number; kind: string }> = [];
    for (const [id, hexes] of territoryHexes) {
      const place = terr.get(id);
      if (!place || !hexes.length) return out.length ? out : out;
      let x = 0;
      let y = 0;
      let top = Infinity;
      for (const hex of hexes) {
        const p = toPixel(hex, HEX);
        x += p.x;
        y += p.y;
        top = Math.min(top, p.y);
      }
      out.push({
        id,
        name: place.name,
        x: x / hexes.length,
        y: top - HEX * 0.82,
        kind: place.kind,
      });
    }
    return out;
  }, [territoryHexes, terr]);

  // Frame the world the first time it is seen, and never again: the camera is the only
  // thing allowed to move.
  useEffect(() => {
    if (framedRef.current || !tiles.length || !size.width) return;
    if (savedCamera) {
      const onView = tiles.some((tile) => {
        const p = toPixel(tile.hex, HEX);
        const x = p.x * savedCamera.zoom + savedCamera.x;
        const y = p.y * savedCamera.zoom + savedCamera.y;
        return x > -HEX && x < size.width + HEX && y > -HEX && y < size.height + HEX;
      });
      if (onView) {
        framedRef.current = true;
        return;
      }
    }
    framedRef.current = true;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const tile of tiles) {
      const p = toPixel(tile.hex, HEX);
      minX = Math.min(minX, p.x - HEX);
      maxX = Math.max(maxX, p.x + HEX);
      minY = Math.min(minY, p.y - HEX);
      maxY = Math.max(maxY, p.y + HEX);
    }
    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, Math.min(size.width / (maxX - minX + 160), size.height / (maxY - minY + 160))),
    );
    setCamera({
      x: size.width / 2 - ((minX + maxX) / 2) * zoom,
      y: size.height / 2 - ((minY + maxY) / 2) * zoom,
      zoom,
    });
  }, [tiles, savedCamera, size]);

  // Search and reveal both ask the camera to travel. The object does not move.
  useEffect(() => {
    if (!target || !record) return;
    const at = structurePoint(world, record, target.id, HEX) ?? centreOfTerritory(target.id);
    if (!at) return;
    setCamera((prev) => {
      const zoom = Math.max(prev.zoom, 0.85);
      return { x: size.width / 2 - at.x * zoom, y: size.height / 2 - at.y * zoom, zoom };
    });
    setTarget(null);

    function centreOfTerritory(id: string): Point | null {
      const hexes = territoryHexes.get(id);
      if (!hexes?.length) return null;
      let x = 0;
      let y = 0;
      for (const hex of hexes) {
        const p = toPixel(hex, HEX);
        x += p.x;
        y += p.y;
      }
      return { x: x / hexes.length, y: y / hexes.length };
    }
  }, [target, record, world, territoryHexes, size, setTarget]);

  useEffect(() => {
    const timer = setTimeout(() => saveCamera(camera), 400);
    return () => clearTimeout(timer);
  }, [camera, saveCamera]);

  const onWheel = useCallback((event: React.WheelEvent<SVGSVGElement>) => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    setCamera((prev) => {
      const factor = Math.exp(-event.deltaY * 0.0015);
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.zoom * factor));
      const k = zoom / prev.zoom;
      return { x: px - (px - prev.x) * k, y: py - (py - prev.y) * k, zoom };
    });
  }, []);

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { x: event.clientX, y: event.clientY, cx: camera.x, cy: camera.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setCamera((prev) => ({
      ...prev,
      x: drag.cx + (event.clientX - drag.x),
      y: drag.cy + (event.clientY - drag.y),
    }));
  };

  const endDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    const moved = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    if (moved < 4 && event.target === event.currentTarget) clearSelection();
  };

  // What is lit. Trace wins over selection, and neither hides anything: the world is
  // the same world, read at a different contrast.
  const lit = useMemo(() => {
    if (traceSteps) return new Set(traceSteps.keys());
    if (!selected.size || !record) return null;
    const out = new Set(selected);
    for (const rel of Object.values(record.relationships)) {
      if (selected.has(rel.source)) out.add(rel.target);
      if (selected.has(rel.target)) out.add(rel.source);
    }
    return out;
  }, [traceSteps, selected, record]);

  const view = useMemo(
    () => ({
      minX: -camera.x / camera.zoom - HEX * 2,
      minY: -camera.y / camera.zoom - HEX * 2,
      maxX: (size.width - camera.x) / camera.zoom + HEX * 2,
      maxY: (size.height - camera.y) / camera.zoom + HEX * 2,
    }),
    [camera, size],
  );

  const onScreen = (x: number, y: number) => x >= view.minX && x <= view.maxX && y >= view.minY && y <= view.maxY;

  if (!record) return null;

  return (
    <svg
      ref={svgRef}
      className="world-map"
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={() => (dragRef.current = null)}
    >
      <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.zoom})`}>
        <g className="world-land">
          {tiles.map((tile) => {
            const p = toPixel(tile.hex, HEX);
            if (!onScreen(p.x, p.y)) return null;
            const external = tile.territory === EXTERNAL_TERRITORY;
            return (
              <polygon
                key={tile.hexKey}
                points={polygonPoints(tile.hex, HEX)}
                className="world-tile"
                data-external={external ? "" : undefined}
                style={{
                  fill: external
                    ? `hsl(0 0% 55% / ${0.05 + tile.full * 0.06})`
                    : `hsl(${territoryHue(tile.territory)} 48% 52% / ${0.07 + tile.full * 0.1})`,
                }}
              />
            );
          })}
        </g>

        <g className="world-borders">
          {borders.map(({ hex, side, territory }) => {
            const pts = corners(hex, HEX);
            const a = pts[side];
            const b = pts[(side + 1) % 6];
            if (!onScreen(a.x, a.y)) return null;
            return (
              <line
                key={`${key(hex)}:${side}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                className="world-border"
                data-external={territory === EXTERNAL_TERRITORY ? "" : undefined}
                style={{ stroke: `hsl(${territoryHue(territory)} 55% 62% / 0.55)` }}
              />
            );
          })}
        </g>

        <g className="world-routes">
          {routes.map((route) => (
            <RouteLine
              key={route.id}
              route={route}
              world={world}
              record={record}
              lit={!lit ? null : lit.has(route.source) && lit.has(route.target)}
              labelled={camera.zoom >= LABEL_ZOOM}
              zoom={camera.zoom}
              hidden={hidden.has(route.source) || hidden.has(route.target)}
            />
          ))}
        </g>

        <g className="world-structures">
          {structures.map((s) => {
            if (!onScreen(s.x, s.y) || hidden.has(s.id)) return null;
            return (
              <Structure
                key={s.id}
                component={s.component}
                x={s.x}
                y={s.y}
                radius={s.radius}
                zoom={camera.zoom}
                selected={selected.has(s.id)}
                dim={!!lit && !lit.has(s.id)}
                step={traceSteps?.get(s.id)}
                onPick={(additive) => selectNode({ id: s.id, additive })}
                onTrace={() => setTrace({ rootId: s.id, depth: 1 })}
              />
            );
          })}
        </g>

        <g className="world-labels">
          {camera.zoom >= TERRITORY_LABEL_ZOOM &&
            labels.map((label) => (
              <text
                key={label.id}
                x={label.x}
                y={label.y}
                className="world-territory-label"
                data-kind={label.kind}
                style={{ fontSize: Math.min(26, 12 / camera.zoom) }}
              >
                {label.name}
              </text>
            ))}
          {camera.zoom >= LABEL_ZOOM &&
            structures.map((s) =>
              !onScreen(s.x, s.y) || hidden.has(s.id) ? null : (
                <text
                  key={s.id}
                  x={s.x}
                  y={s.y + s.radius + 11 / camera.zoom}
                  className="world-structure-label"
                  data-dim={lit && !lit.has(s.id) ? "" : undefined}
                  style={{ fontSize: 11 / camera.zoom }}
                >
                  {s.component.name.length > 22 ? `${s.component.name.slice(0, 21)}…` : s.component.name}
                </text>
              ),
            )}
        </g>
      </g>

    </svg>
  );
}

const RouteLine = memo(function RouteLine({
  route,
  world,
  record,
  lit,
  labelled,
  zoom,
  hidden,
}: {
  route: Route;
  world: ReturnType<typeof useAtomValue<typeof worldAtom>>;
  record: NonNullable<ReturnType<typeof useAtomValue<typeof ontologyAtom>>>;
  lit: boolean | null;
  labelled: boolean;
  zoom: number;
  hidden: boolean;
}) {
  const points = useMemo(() => routePoints(route, world, record, HEX), [route, world, record]);
  if (hidden || points.length < 2) return null;
  const d = routeShape(points, HEX * 0.42);
  const mid = points[Math.floor(points.length / 2)];
  return (
    <g
      className="world-route"
      data-kind={route.kind}
      data-state={route.state}
      data-lit={lit === true ? "" : undefined}
      data-dim={lit === false ? "" : undefined}
      data-crossing={route.crossesBorder ? "" : undefined}
    >
      <path d={d} />
      {(lit === true || (labelled && lit === null)) && (
        <text
          x={mid.x}
          y={mid.y - 5 / zoom}
          className="world-route-label"
          style={{ fontSize: 10 / zoom }}
        >
          {route.type}
        </text>
      )}
    </g>
  );
});

const Structure = memo(function Structure({
  component,
  x,
  y,
  radius,
  zoom,
  selected,
  dim,
  step,
  onPick,
  onTrace,
}: {
  component: Component;
  x: number;
  y: number;
  radius: number;
  zoom: number;
  selected: boolean;
  dim: boolean;
  step?: number;
  onPick: (additive: boolean) => void;
  onTrace: () => void;
}) {
  const shape = TYPE_SHAPE[component.type];
  const outline = structureShape(shape, radius);
  const Icon = TYPE_ICONS[component.type];
  const glyph = radius * 1.05;
  const showIcon = zoom >= ICON_ZOOM && radius >= 9;

  return (
    <g
      transform={`translate(${x} ${y})`}
      className="world-structure"
      data-family={TYPE_FAMILY[component.type]}
      data-state={component.state}
      data-selected={selected ? "" : undefined}
      data-dim={dim ? "" : undefined}
      data-step={step}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onPick(e.metaKey || e.ctrlKey);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onTrace();
      }}
    >
      <path d={outline.body} className="world-structure-body" />
      {outline.detail && <path d={outline.detail} className="world-structure-detail" />}
      {showIcon && (
        <Icon
          size={glyph}
          x={-glyph / 2}
          y={-glyph / 2}
          weight="duotone"
          className="world-structure-icon"
        />
      )}
      <title>{`${component.name} · ${component.type}`}</title>
    </g>
  );
});
