import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { TYPE_ICONS } from "./boltIcons";
import { TYPE_FAMILY, TYPE_SHAPE } from "../../services/ontology/visuals";
import { TYPE_LABELS } from "../../services/ontology/types";
import { LAND_TYPES, cost, footprint, isDominant } from "../../services/world/capacity";
import { corners, key, parseKey, toPixel, type Hex } from "../../services/world/hex";
import { clip, naming, type Naming } from "../../services/world/naming";
import {
  borderEdges,
  occupiedHexes,
  routePoints,
  routeShape,
  structurePoint,
  type Route,
} from "../../services/world/route";
import { structureShape } from "../../services/world/structure";
import { EXTERNAL_TERRITORY, type World } from "../../services/world/types";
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
  territoryOfAtom,
  traceAtom,
  traceStepsAtom,
  viewportAtom,
  worldAtom,
} from "../../stores/ontologyStore";
import type { Component, OntologyRecord } from "../../services/ontology/types";

// The world. Land is hexes, territory is the hexes a responsibility owns, structures
// stand in fixed slots on them and relationships are roads laid over the tiles. Nothing
// here decides where anything goes -- placement is upstream and permanent. This draws
// what is already true, and it draws names a person can read rather than identifiers.

const HEX = 46;
// A hex is this wide on screen at zoom 1; label budgets are derived from it so text can
// never run into the tile next door.
const HEX_WIDTH = HEX * Math.sqrt(3);
const NAME_ZOOM = 0.9;
const TECHNICAL_ZOOM = 1.5;
const ICON_ZOOM = 0.4;
const TERRITORY_LABEL_ZOOM = 0.14;
const MIN_ZOOM = 0.08;
const MAX_ZOOM = 3.5;
const CHAR_PX = 7;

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
type Standing = {
  id: string;
  component: Component;
  names: Naming;
  hexKey: string;
  x: number;
  y: number;
  radius: number;
  weight: number;
  slot: number;
  dominant: boolean;
};

export function WorldMap() {
  const record = useAtomValue(ontologyAtom);
  const world = useAtomValue(worldAtom);
  const terr = useAtomValue(territoriesAtom);
  const territoryHexes = useAtomValue(territoryHexesAtom);
  const territoryOf = useAtomValue(territoryOfAtom);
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
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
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

  const structures = useMemo<Standing[]>(() => {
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
          names: naming(component),
          hexKey: key(at),
          x: centre.x + offset.x,
          y: centre.y + offset.y,
          radius,
          weight,
          slot: at.slot,
          dominant: isDominant(component.type),
        };
      })
      .filter((s): s is Standing => !!s);
  }, [record, world]);

  // Every parcel, with how full it is: a dense tile reads more solid, so a busy corner
  // of the world looks busy before anything is read.
  const tiles = useMemo(() => {
    const fullness = new Map<string, number>();
    for (const s of structures) fullness.set(s.hexKey, (fullness.get(s.hexKey) ?? 0) + s.weight);
    return Object.entries(world.owners).map(([hexKey, territory]) => ({
      hexKey,
      hex: parseKey(hexKey),
      territory,
      full: Math.min(1, (fullness.get(hexKey) ?? 0) / 7),
    }));
  }, [world, structures]);

  const borders = useMemo(() => borderEdges(world), [world]);
  // A place name is set smaller the longer it is, so it stays within its own ground
  // instead of spanning the territory next door.
  const placeSize = (name: string) =>
    Math.min(24, 12 / camera.zoom) * Math.max(0.6, Math.min(1, 15 / Math.max(name.length, 1)));
  const built = useMemo(() => occupiedHexes(world), [world]);

  // A place name belongs over open ground, not on top of the structures. Score every
  // parcel the territory owns by how built up it and its neighbours are, then take the
  // first one whose label actually clears every footprint near it.
  const labels = useMemo(() => {
    const busy = new Map<string, number>();
    for (const s of structures) busy.set(s.hexKey, (busy.get(s.hexKey) ?? 0) + 1);
    const out: Array<{ id: string; name: string; x: number; y: number; kind: string }> = [];

    for (const [id, hexes] of territoryHexes) {
      const place = terr.get(id);
      if (!place || !hexes.length) continue;
      const size = placeSize(place.name);
      const halfW = (place.name.length * size * 0.95) / 2;
      const halfH = size * 0.8;

      const ranked = hexes
        .map((hex) => {
          const own = busy.get(key(hex)) ?? 0;
          const around = [
            { q: hex.q + 1, r: hex.r },
            { q: hex.q + 1, r: hex.r - 1 },
            { q: hex.q, r: hex.r - 1 },
            { q: hex.q - 1, r: hex.r },
            { q: hex.q - 1, r: hex.r + 1 },
            { q: hex.q, r: hex.r + 1 },
          ].reduce((n, side) => n + (busy.get(key(side)) ?? 0), 0);
          return { hex, score: own * 10 + around, k: key(hex) };
        })
        .sort((a, b) => a.score - b.score || (a.k < b.k ? -1 : 1));

      const clearOf = (at: { x: number; y: number }) =>
        !structures.some(
          (s) =>
            Math.abs(s.x - at.x) < halfW + s.radius && Math.abs(s.y - at.y) < halfH + s.radius,
        );

      const at = ranked.map((r) => toPixel(r.hex, HEX)).find(clearOf) ?? toPixel(ranked[0].hex, HEX);
      out.push({ id, name: place.name, x: at.x, y: at.y, kind: place.kind });
    }
    return out;
  }, [territoryHexes, terr, structures, camera.zoom]);

  // Frame the world the first time it is seen, and never again: the camera is the only
  // thing allowed to move. A camera saved by an older renderer frames nothing, so it is
  // only honoured when it actually points at land.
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
    const at =
      structurePoint(world, record, target.id, HEX) ??
      (() => {
        const hexes = territoryHexes.get(target.id);
        if (!hexes?.length) return null;
        let x = 0;
        let y = 0;
        for (const hex of hexes) {
          const p = toPixel(hex, HEX);
          x += p.x;
          y += p.y;
        }
        return { x: x / hexes.length, y: y / hexes.length };
      })();
    if (!at) return;
    setCamera((prev) => {
      const zoom = Math.max(prev.zoom, 1.1);
      return { x: size.width / 2 - at.x * zoom, y: size.height / 2 - at.y * zoom, zoom };
    });
    setTarget(null);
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
    setHover(null);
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

  // The land under whatever is picked is lit with it, so a selection reads as a place.
  const homeTerritories = useMemo(() => {
    const out = new Set<string>();
    for (const id of selected) {
      const t = territoryOf.get(id);
      if (t) out.add(t);
    }
    return out;
  }, [selected, territoryOf]);

  const view = useMemo(
    () => ({
      minX: -camera.x / camera.zoom - HEX * 2,
      minY: -camera.y / camera.zoom - HEX * 2,
      maxX: (size.width - camera.x) / camera.zoom + HEX * 2,
      maxY: (size.height - camera.y) / camera.zoom + HEX * 2,
    }),
    [camera, size],
  );

  const onScreen = (x: number, y: number) =>
    x >= view.minX && x <= view.maxX && y >= view.minY && y <= view.maxY;

  // How many characters fit beside a structure at this zoom. Labels are held at a
  // constant size on screen, so the budget grows as the world is approached -- and a
  // rim structure only gets its share of the tile, never the whole width of it.
  const tilePx = HEX_WIDTH * camera.zoom;
  const budgetFor = (dominant: boolean) =>
    Math.max(6, Math.min(30, Math.round((tilePx * (dominant ? 0.9 : 0.62)) / CHAR_PX)));
  const showNames = camera.zoom >= NAME_ZOOM;
  const showTechnical = camera.zoom >= TECHNICAL_ZOOM;

  // Which names actually get drawn. Labels are claimed in order of standing -- place
  // names first, then the dominant structures, then the rest -- and a label that would
  // land on one already claimed is not drawn at all. Nothing moves; a name is simply
  // left to hover and the inspector.
  const named = useMemo(() => {
    if (!showNames) return new Set<string>();
    const line = 11 / camera.zoom;
    const claimed: Array<[number, number, number, number]> = [];
    const clear = (x: number, y: number, w: number, h: number) => {
      for (const [cx, cy, cw, ch] of claimed)
        if (Math.abs(x - cx) < (w + cw) / 2 && Math.abs(y - cy) < (h + ch) / 2) return false;
      claimed.push([x, y, w, h]);
      return true;
    };

    if (camera.zoom >= TERRITORY_LABEL_ZOOM)
      for (const label of labels) {
        const size = placeSize(label.name);
        clear(label.x, label.y, label.name.length * size * 0.95, size * 1.6);
      }

    const out = new Set<string>();
    const order = [...structures].sort(
      (a, b) => Number(b.dominant) - Number(a.dominant) || b.radius - a.radius || (a.id < b.id ? -1 : 1),
    );
    for (const s of order) {
      if (hidden.has(s.id) || !onScreen(s.x, s.y)) continue;
      const text = clip(s.names.display, budgetFor(s.dominant));
      const above = s.slot === 5 || s.slot === 6 || s.slot === 1;
      const y = s.y + (above ? -s.radius - line * 0.45 : s.radius + line);
      if (clear(s.x, y, text.length * (CHAR_PX / camera.zoom), line * 1.25)) out.add(s.id);
    }
    return out;
  }, [structures, labels, showNames, camera.zoom, hidden, view]);

  const hovered = hover ? structures.find((s) => s.id === hover.id) : null;

  if (!record) return null;

  return (
    <div className="world-frame">
      <svg
        ref={svgRef}
        className="world-map"
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={() => (dragRef.current = null)}
        onPointerLeave={() => setHover(null)}
      >
        <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.zoom})`}>
          <g className="world-land">
            {tiles.map((tile) => {
              const p = toPixel(tile.hex, HEX);
              if (!onScreen(p.x, p.y)) return null;
              const external = tile.territory === EXTERNAL_TERRITORY;
              const home = homeTerritories.has(tile.territory);
              return (
                <polygon
                  key={tile.hexKey}
                  points={polygonPoints(tile.hex, HEX)}
                  className="world-tile"
                  data-external={external ? "" : undefined}
                  data-home={home ? "" : undefined}
                  style={{
                    fill: external
                      ? `hsl(0 0% 55% / ${0.05 + tile.full * 0.05})`
                      : `hsl(${territoryHue(tile.territory)} 46% 52% / ${(home ? 0.16 : 0.06) + tile.full * 0.08})`,
                  }}
                />
              );
            })}
          </g>

          <g className="world-borders">
            {borders.map(({ hex, side, territory, outer }) => {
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
                  data-outer={outer ? "" : undefined}
                  data-external={territory === EXTERNAL_TERRITORY ? "" : undefined}
                  style={{ stroke: `hsl(${territoryHue(territory)} 55% 62% / ${outer ? 0.62 : 0.3})` }}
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
                built={built}
                lit={!lit ? null : lit.has(route.source) && lit.has(route.target)}
                zoom={camera.zoom}
                hidden={hidden.has(route.source) || hidden.has(route.target)}
              />
            ))}
          </g>

          {/* Place names sit under the structures, on the open ground chosen for them. */}
          <g className="world-places">
            {camera.zoom >= TERRITORY_LABEL_ZOOM &&
              labels.map((label) => (
                <text
                  key={label.id}
                  x={label.x}
                  y={label.y}
                  className="world-territory-label"
                  data-kind={label.kind}
                  data-home={homeTerritories.has(label.id) ? "" : undefined}
                  style={{ fontSize: placeSize(label.name) }}
                >
                  {label.name}
                </text>
              ))}
          </g>

          <g className="world-structures">
            {structures.map((s) => {
              if (!onScreen(s.x, s.y) || hidden.has(s.id)) return null;
              return (
                <Structure
                  key={s.id}
                  standing={s}
                  zoom={camera.zoom}
                  budget={budgetFor(s.dominant)}
                  showName={named.has(s.id) || selected.has(s.id)}
                  showTechnical={showTechnical}
                  selected={selected.has(s.id)}
                  dim={!!lit && !lit.has(s.id)}
                  step={traceSteps?.get(s.id)}
                  onPick={(additive) => selectNode({ id: s.id, additive })}
                  onTrace={() => setTrace({ rootId: s.id, depth: 1 })}
                  onHover={(at) => setHover(at ? { id: s.id, ...at } : null)}
                />
              );
            })}
          </g>
        </g>
      </svg>

      {/* Hover says the exact identity without moving anything on the map. */}
      {hovered && hover && (
        <div className="world-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <div className="world-tip-name">{hovered.names.display}</div>
          <div className="world-tip-exact">{hovered.names.canonical}</div>
          <div className="world-tip-meta">{TYPE_LABELS[hovered.component.type]}</div>
          {hovered.component.codeReferences[0] && (
            <div className="world-tip-meta">
              {hovered.component.codeReferences[0].path}
              {hovered.component.codeReferences[0].line ? `:${hovered.component.codeReferences[0].line}` : ""}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const RouteLine = memo(function RouteLine({
  route,
  world,
  record,
  built,
  lit,
  zoom,
  hidden,
}: {
  route: Route;
  world: World;
  record: OntologyRecord;
  built: Set<string>;
  lit: boolean | null;
  zoom: number;
  hidden: boolean;
}) {
  const points = useMemo(
    () => routePoints(route, world, record, HEX, built),
    [route, world, record, built],
  );
  if (hidden || points.length < 2) return null;
  const d = routeShape(points, HEX * 0.4);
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
      {/* Quiet by default: the type of a relationship is read when it is asked about. */}
      {lit === true && (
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
  standing,
  zoom,
  budget,
  showName,
  showTechnical,
  selected,
  dim,
  step,
  onPick,
  onTrace,
  onHover,
}: {
  standing: Standing;
  zoom: number;
  budget: number;
  showName: boolean;
  showTechnical: boolean;
  selected: boolean;
  dim: boolean;
  step?: number;
  onPick: (additive: boolean) => void;
  onTrace: () => void;
  onHover: (at: { x: number; y: number } | null) => void;
}) {
  const { component, names, x, y, radius, slot, dominant } = standing;
  // Labels radiate the way the structures do: what stands on the upper rim is named
  // above it, so two neighbouring tiles do not put their names in the same gap.
  const above = slot === 5 || slot === 6 || slot === 1;
  const Icon = TYPE_ICONS[component.type];
  const outline = structureShape(TYPE_SHAPE[component.type], radius);
  // A dominant structure carries a bigger mark: category has to read before the label.
  const glyph = radius * (dominant ? 1.15 : 0.95);
  const showIcon = zoom >= ICON_ZOOM && glyph * zoom >= 7;
  const line = 11 / zoom;
  const display = clip(names.display, selected ? budget + 10 : budget);
  const technical = names.technical ? clip(names.technical, budget) : null;

  return (
    <g
      transform={`translate(${x} ${y})`}
      className="world-structure"
      data-family={TYPE_FAMILY[component.type]}
      data-state={component.state}
      data-selected={selected ? "" : undefined}
      data-dim={dim ? "" : undefined}
      data-dominant={dominant ? "" : undefined}
      data-step={step}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerEnter={(e) => onHover({ x: e.clientX, y: e.clientY })}
      onPointerLeave={() => onHover(null)}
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
      {showName && (
        <text
          y={above ? -radius - line * 0.45 : radius + line}
          className="world-structure-name"
          style={{ fontSize: line }}
        >
          {display}
        </text>
      )}
      {showName && showTechnical && technical && (
        <text
          y={above ? -radius - line * 1.5 : radius + line * 2.05}
          className="world-structure-technical"
          style={{ fontSize: line * 0.82 }}
        >
          {technical}
        </text>
      )}
    </g>
  );
});
