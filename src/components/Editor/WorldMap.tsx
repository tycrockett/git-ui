import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { TYPE_ICONS } from "./boltIcons";
import { TYPE_FAMILY, TYPE_SHAPE } from "../../services/ontology/visuals";
import { TYPE_LABELS } from "../../services/ontology/types";
import {
  ANCHOR_RADIUS,
  HEX_SLOTS,
  LAND_TYPES,
  SATELLITE_RADIUS,
  cost,
  footprint,
} from "../../services/world/capacity";
import { corners, fromPixel, key, parseKey, toPixel, type Hex, type Point } from "../../services/world/hex";
import { clip, naming, wrap, type Naming } from "../../services/world/naming";
import {
  borderEdges,
  gatePoint,
  occupiedHexes,
  routePoints,
  routeShape,
  structurePoint,
  type Route,
} from "../../services/world/route";
import { type Reach, type Way } from "../../services/world/scope";
import { TYPE_ROLE, upstream } from "../../services/world/grammar";
import { structureShape } from "../../services/world/structure";
import { EXTERNAL_TERRITORY } from "../../services/world/types";
import type { JourneyRole } from "../../services/world/journey";
import {
  cameraTargetAtom,
  journeyAtom,
  journeyModeAtom,
  clearSelectionAtom,
  hiddenIdsAtom,
  ontologyAtom,
  gatesAtom,
  detailBandsAtom,
  detailRoutesAtom,
  draftAtom,
  dropDraftAtom,
  flowAnchorsAtom,
  hoveredIdAtom,
  selectNodeAtom,
  spineAtom,
  siteOfAtom,
  selectedIdsAtom,
  territoriesAtom,
  territoryHexesAtom,
  territoryOfAtom,
  traceAtom,
  traceStepsAtom,
  viewportAtom,
  worldAtom,
} from "../../stores/ontologyStore";
import type { Component, OntologyType } from "../../services/ontology/types";

// The world. Land is hexes, territory is the hexes a responsibility owns, structures
// stand in fixed slots on them and relationships are roads laid over the tiles. Nothing
// here decides where anything goes -- placement is upstream and permanent.
//
// The map is read through its objects, not through a label on every object. At rest it
// carries place names and the landmark that gives each place its character; everything
// else is silhouette, size and hue. Names arrive on hover, on the hex under the pointer
// and on what is picked, and leave again with them.

// A parcel is sized from what has to stand on it: seven places, an icon in each, a name
// beside the ones that earn one, and room left over. Everything else on the map is a
// fraction of this, so the land is the one number that sets the scale of the world.
const HEX = 96;
const HEX_WIDTH = HEX * Math.sqrt(3);

// How wide one parcel is on screen. The map is read in parcels, not in worlds: the
// camera opens at the size a tile is readable at and the world runs off the edge, which
// is what a map is meant to do.
const REST_TILE_PX = 220;
// The map is three maps, not one map at three sizes. Under REGION it is a story: where
// work enters, the run of territories it travels, where it ends. Between the two it is an
// architecture. Past CODE it is the code. What cannot be read at a scale is not drawn
// small there -- it is not drawn.
const REGION_TILE_PX = 150;
const CODE_TILE_PX = 260;
const ICON_TILE_PX = 40;
const PLACE_TILE_PX = 14;
const MIN_ZOOM = 24 / HEX_WIDTH;
const MAX_ZOOM = 900 / HEX_WIDTH;
const CHAR_PX = 7;
// How far apart two runs leaving the same node have to be before the eye reads them as
// two doors rather than one smear.
const PORT_GAP = (26 * Math.PI) / 180;
// A picked or pointed-at thing is always identifiable, so its name is cut rather than
// dropped. This is the only place on the map where a name is ever shortened.
const HELD_LABEL_MAX = 34;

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

const polygonPoints = (hex: Hex, size: number, grow = 1) =>
  corners(hex, size, grow)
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
  // The middle of a site is what the place is about; everything else explains it.
  anchor: boolean;
  siteId: string | null;
  role: JourneyRole;
  gate: boolean;
};
type MapLabel = {
  id: string;
  x: number;
  y: number;
  size: number;
  lines: string[];
  technical: string | null;
  tone: "held" | "gate" | "far";
  above: boolean;
};
type Box = [number, number, number, number];
type Detail = "system" | "region" | "code";

export function WorldMap() {
  const record = useAtomValue(ontologyAtom);
  const world = useAtomValue(worldAtom);
  const terr = useAtomValue(territoriesAtom);
  const territoryHexes = useAtomValue(territoryHexesAtom);
  const territoryOf = useAtomValue(territoryOfAtom);
  const siteOf = useAtomValue(siteOfAtom);
  const detailRoutes = useAtomValue(detailRoutesAtom);
  const detail = useAtomValue(detailBandsAtom);
  const anchors = useAtomValue(flowAnchorsAtom);
  const gates = useAtomValue(gatesAtom);
  const selected = useAtomValue(selectedIdsAtom);
  const hidden = useAtomValue(hiddenIdsAtom);
  const traceSteps = useAtomValue(traceStepsAtom);
  const journey = useAtomValue(journeyAtom);
  const spine = useAtomValue(spineAtom);
  const journeyMode = useAtomValue(journeyModeAtom);
  const [savedCamera, saveCamera] = useAtom(viewportAtom);
  const [target, setTarget] = useAtom(cameraTargetAtom);
  const selectNode = useSetAtom(selectNodeAtom);
  const clearSelection = useSetAtom(clearSelectionAtom);
  const setTrace = useSetAtom(traceAtom);
  const setHoveredId = useSetAtom(hoveredIdAtom);

  const svgRef = useRef<SVGSVGElement>(null);
  // Zero until the frame is measured: framing the world against a guessed viewport is
  // what used to open the map half off the edge of it.
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState<Camera>(() => savedCamera ?? { x: 0, y: 0, zoom: 0.7 });
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  // Pointing at a run asks what it is. Runs are only on the map once something has been
  // pointed at, so this is the second question, asked of an answer.
  const [hoverRoute, setHoverRoute] = useState<{ id: string; x: number; y: number } | null>(null);
  // The parcel under the pointer. Entering one is what lets a settlement say the names
  // of the things standing on it, without the rest of the world saying anything.
  const [hoverHex, setHoverHex] = useState<string | null>(null);
  const [draft, setDraft] = useAtom(draftAtom);
  const dropDraft = useSetAtom(dropDraftAtom);
  const aimRef = useRef<{ x: number; y: number } | null>(null);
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
        const { at: offset } = footprint(at.slot, HEX);
        const membership = siteOf.get(id);
        const isAnchor = membership ? membership.role === "anchor" : true;
        const radius = HEX * (isAnchor ? ANCHOR_RADIUS : SATELLITE_RADIUS);
        return {
          id,
          component,
          names: naming(component),
          hexKey: key(at),
          x: centre.x + offset.x,
          y: centre.y + offset.y,
          radius,
          weight: cost(component.type),
          slot: at.slot,
          anchor: isAnchor,
          siteId: siteOf.get(id)?.siteId ?? null,
          role: journey?.roles.get(id) ?? "supporting",
          gate: !!journey?.gates.has(id),
        };
      })
      .filter((s): s is Standing => !!s);
  }, [record, world, journey, siteOf]);

  const byId = useMemo(() => new Map(structures.map((s) => [s.id, s])), [structures]);

  // The territories the work actually runs through. They carry the map's weight; what
  // stands beside them supports it and is drawn as support.
  const onTrunk = useMemo(() => new Set(spine?.trunk ?? []), [spine]);

  // Every parcel, with how full it is: a dense tile reads more solid, so a busy corner
  // of the world looks busy before anything is read.
  const tiles = useMemo(() => {
    const fullness = new Map<string, number>();
    for (const s of structures) fullness.set(s.hexKey, (fullness.get(s.hexKey) ?? 0) + 1);
    const anchorAt = new Map<string, Standing>();
    for (const s of structures) if (s.anchor) anchorAt.set(s.hexKey, s);
    return Object.entries(world.owners)
      // Empty ground in the outside is the one field on the map that means nothing: land
      // founded for somebody else's systems and never stood on. It is not drawn.
      .filter(
        ([hexKey, territory]) =>
          territory !== EXTERNAL_TERRITORY || (fullness.get(hexKey) ?? 0) > 0,
      )
      .map(([hexKey, territory]) => ({
      hexKey,
      hex: parseKey(hexKey),
      territory,
      site: world.sites[hexKey] ?? null,
      // A site's character is its anchor's: a table reads as data ground, a vendor as
      // integration ground. Nothing has to classify the place separately.
      anchorFamily: anchorAt.has(hexKey)
        ? TYPE_FAMILY[anchorAt.get(hexKey)!.component.type]
        : undefined,
      full: Math.min(1, (fullness.get(hexKey) ?? 0) / HEX_SLOTS),
    }));
  }, [world, structures]);

  const shownHex = useMemo(() => new Set(tiles.map((tile) => tile.hexKey)), [tiles]);

  // A region is a field, not a caption. Every parcel it owns is filled as one shape, so
  // which land belongs to which responsibility reads before a single name is.
  const fields = useMemo(
    () =>
      [...territoryHexes]
        .map(([id, hexes]) => {
          const live = hexes.filter((hex) => shownHex.has(key(hex)));
          if (!live.length) return null;
          return {
            id,
            external: id === EXTERNAL_TERRITORY,
            role: id === EXTERNAL_TERRITORY ? "external" : onTrunk.has(id) ? "trunk" : "aside",
            d: live.map((hex) => `M${polygonPoints(hex, HEX, 1.06).replace(/ /g, "L")}Z`).join(""),
          };
        })
        .filter((f): f is { id: string; external: boolean; role: string; d: string } => !!f),
    [territoryHexes, shownHex, onTrunk],
  );

  // A place nobody has mapped anything into holds a spot on the map, not a parcel. It is
  // drawn as a marker on open ground: a concept or a dependency the world knows about
  // and has not been inside of.
  const outposts = useMemo(() => {
    const out: Array<{ id: string; name: string; x: number; y: number; type?: OntologyType }> = [];
    for (const [id, place] of terr) {
      if (territoryHexes.get(id)?.length) continue;
      const home = world.homes[id];
      if (!home) continue;
      const at = toPixel(parseKey(home), HEX);
      out.push({ id, name: place.name, x: at.x, y: at.y, type: record?.components[id]?.type });
    }
    return out;
  }, [terr, territoryHexes, world, record]);

  // Ground that is never painted has no outline either. The outside's empty parcels were
  // drawing a coloured shape around land that is not on the map.
  const borders = useMemo(
    () => borderEdges(world).filter((edge) => shownHex.has(key(edge.hex))),
    [world, shownHex],
  );
  // What one parcel is worth on screen right now. Every "is there room for this" question
  // on the map is asked in these terms.
  const tilePx = HEX_WIDTH * camera.zoom;
  const level: Detail =
    tilePx < REGION_TILE_PX ? "system" : tilePx < CODE_TILE_PX ? "region" : "code";
  // A place name is set smaller the longer it is, so it stays within its own ground
  // instead of spanning the territory next door.
  // A region marker orients; it is not content. The stage number carries the weight and
  // the name is set quietly under it, sized to be legible and no larger.
  const placeSize = (name: string) =>
    Math.min(HEX * 0.24, 15 / camera.zoom) *
    Math.max(0.72, Math.min(1, 18 / Math.max(name.length, 1)));
  // Uppercase and widely tracked, a character is about this much of the type size, which
  // is how a name's drawn width is known before it is drawn.
  const PLACE_CHAR = 0.78;
  const built = useMemo(() => occupiedHexes(world), [world]);

  // Every revealed run, laid once. Nothing is on the map that the selection did not ask
  // for, so there is no resting road network to merge with any more.
  const roads = useMemo(
    () =>
      record
        ? detailRoutes
            .map((route) => {
              const points = routePoints(route, world, record, HEX, built, gates);
              // Laid the way the work moves, not the way the line was written. routeAll
              // walks source to target; a read's data comes back the other way, and the
              // arrowhead, the drift and the endpoint dots all read off the point order.
              return { route, points: upstream(route.type) ? points.reverse() : points };
            })
            .filter((road) => road.points.length >= 2)
        : [],
    [detailRoutes, world, record, built, gates],
  );

  // Runs leave what was picked through their own doors. Every leg that touches the anchor
  // is given a distinct bearing on a small ring around it, so the first segment of each
  // one is unmistakable and no two cross in the ground immediately around the node.
  const laid = useMemo(() => {
    if (!anchors.size || !roads.length) return roads;
    const out = roads.map((road) => ({ route: road.route, points: [...road.points] }));
    const reach = (node: Standing) => node.radius * 1.9;
    for (const id of anchors) {
      const node = byId.get(id);
      if (!node) continue;
      const near = (p: Point) => Math.hypot(p.x - node.x, p.y - node.y) <= node.radius * 1.7;
      const legs: Array<{ points: Point[]; end: number; angle: number }> = [];
      for (const road of out) {
        const p = road.points;
        const at = near(p[0]) ? 0 : near(p[p.length - 1]) ? p.length - 1 : -1;
        if (at < 0) continue;
        const toward = p[at === 0 ? 1 : p.length - 2];
        legs.push({ points: p, end: at, angle: Math.atan2(toward.y - node.y, toward.x - node.x) });
      }
      if (!legs.length) continue;
      legs.sort((a, b) => a.angle - b.angle);
      // Open the fan until no two doors are closer than PORT_GAP, without letting it wrap
      // past a full turn: a node with nine runs on it gets nine evenly spaced doors.
      const span = Math.min(PORT_GAP, (Math.PI * 2) / legs.length);
      for (let pass = 0; pass < 3; pass++)
        for (let i = 1; i < legs.length; i++)
          if (legs[i].angle - legs[i - 1].angle < span)
            legs[i].angle = legs[i - 1].angle + span;
      for (const leg of legs)
        leg.points[leg.end] = {
          x: node.x + Math.cos(leg.angle) * reach(node),
          y: node.y + Math.sin(leg.angle) * reach(node),
        };
    }
    return out;
  }, [roads, anchors, byId]);

  // What each drawn run stands for: which way it travels relative to what was picked, and
  // whether the pick is actually on it or it is only there to explain a neighbour.
  const bandOf = useMemo(() => {
    const out = new Map<string, { count: number; way: Way | null; reach: Reach }>();
    for (const band of detail)
      out.set(band.rel.id, {
        count: band.members.length,
        way: band.way ?? null,
        reach: band.reach ?? "direct",
      });
    return out;
  }, [detail]);

  // A place name belongs over open ground, not on top of the structures. Score every
  // parcel the territory owns by how built up it and its neighbours are, then take the
  // first one whose label actually clears every footprint near it.
  // The stages of the story, numbered 1..n in the order the work runs through them. Only
  // the trunk is numbered: a number on land beside the journey would say it is a step of
  // a sequence it is not part of.
  const stageRank = useMemo(() => {
    const out = new Map<string, number>();
    let n = 0;
    for (const id of spine?.trunk ?? []) if (territoryHexes.get(id)?.length) out.set(id, ++n);
    return out;
  }, [spine, territoryHexes]);

  const labels = useMemo(() => {
    const busy = new Map<string, number>();
    for (const s of structures) busy.set(s.hexKey, (busy.get(s.hexKey) ?? 0) + 1);
    const out: Array<{
      id: string;
      lines: string[];
      x: number;
      y: number;
      size: number;
      kind: string;
      role: "trunk" | "aside" | "external";
      stage: number | null;
    }> = [];
    // One place name never sits on another: the first one down keeps its ground.
    const taken: Box[] = [];

    for (const [id, hexes] of territoryHexes) {
      const place = terr.get(id);
      if (!place || !hexes.length) continue;
      // Where this region sits in the run of work. The number is the mark a reader scans;
      // the name is the small print under it, so the two are measured together and set
      // apart. "4 / ELIGIBILITY ENGINE", never "4 · ELIGIBILITY ENGINE" spanning a country.
      const at = stageRank.get(id) ?? -1;
      const shown = place.name;
      const points = hexes.map((hex) => toPixel(hex, HEX));
      const span =
        Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x)) + HEX * 1.7;
      const size = placeSize(shown);
      // Too small to read is not a name -- it is noise shaped like one. Far enough out the
      // world is terrain and shape, which is better than a caption nobody can read.
      if (size * camera.zoom < 9) continue;
      // A name belongs to its own land. Set too long for that land it wraps rather than
      // shrinking: a stage of the story whose name reaches across two neighbours to get
      // itself said is a caption for the wrong country.
      const perLine = Math.max(8, Math.floor((span * 1.2) / (size * PLACE_CHAR)));
      const rows = wrap(shown, perLine, 3);
      if (!rows.length) continue;
      const widest = Math.max(...rows.map((r) => r.length));
      // The stage number is the mark; the name is the small print beneath it. Measured
      // together so the pair is placed as one marker and never lands on a structure.
      const mark = at > 0 ? size * 2.4 : 0;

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

      // Above the settlement first, the way a name sits over a city on a map, then the
      // openest ground it owns. Nothing on the map gives way to a label: if no setting
      // clears the structures and the names already down, this one is set at its
      // smallest over the emptiest parcel and left there.
      const top = Math.min(...points.map((p) => p.y));
      const bottom = Math.max(...points.map((p) => p.y));
      const left = Math.min(...points.map((p) => p.x));
      const right = Math.max(...points.map((p) => p.x));
      const row = (pick: (p: { y: number }) => boolean) =>
        points.filter(pick).reduce((n, p) => n + p.x, 0) /
        Math.max(points.filter(pick).length, 1);
      const middle = (top + bottom) / 2;
      // A stage of the story has neighbours to its east and west and open ground above and
      // below, so its name is set off the chain -- alternating sides, the way a route is
      // labelled -- and two consecutive stages can never want the same band. Everything
      // beside the story labels its own ground first: it has the room, and the space above
      // it belongs to somebody else.
      const off = [
        { x: row((p) => p.y <= top + 1), y: top - HEX * 0.95 },
        { x: row((p) => p.y >= bottom - 1), y: bottom + HEX * 1.05 },
      ];
      const own = ranked.map((r) => toPixel(r.hex, HEX));
      const ends = [
        { x: left - HEX * 0.9, y: middle },
        { x: right + HEX * 0.9, y: middle },
      ];
      const candidates = onTrunk.has(id)
        ? [...(at % 2 ? off : [off[1], off[0]]), ...own, ...ends]
        : [...own, ...off, ...ends];
      const clearOf = (at: { x: number; y: number }, halfW: number, halfH: number) =>
        !structures.some(
          (s) =>
            Math.abs(s.x - at.x) < halfW + s.radius && Math.abs(s.y - at.y) < halfH + s.radius,
        ) &&
        !taken.some(
          ([cx, cy, cw, ch]) =>
            Math.abs(at.x - cx) < halfW + cw / 2 && Math.abs(at.y - cy) < halfH + ch / 2,
        );

      const overlaps = (at: { x: number; y: number }, halfW: number, halfH: number) =>
        structures.filter(
          (s) =>
            Math.abs(s.x - at.x) < halfW + s.radius && Math.abs(s.y - at.y) < halfH + s.radius,
        ).length;

      let put: { at: { x: number; y: number }; size: number } | null = null;
      outer: for (const scale of [1, 0.86]) {
        const halfW = (widest * size * scale * PLACE_CHAR) / 2;
        const halfH = size * scale * 0.72 * rows.length + mark * 0.6;
        for (const at of candidates)
          if (clearOf(at, halfW, halfH)) {
            put = { at, size: size * scale };
            break outer;
          }
      }
      if (!put) {
        // Nowhere is clear. Take the least covered ground rather than shrinking the name
        // until it is unreadable: a name too small to read is worse than one that overlaps.
        const small = size;
        const halfW = (widest * small * PLACE_CHAR) / 2;
        const halfH = small * 0.72 * rows.length + mark * 0.6;
        const at = candidates.reduce((best, next) =>
          overlaps(next, halfW, halfH) < overlaps(best, halfW, halfH) ? next : best,
        );
        put = { at, size: small };
      }
      taken.push([
        put.at.x,
        put.at.y,
        Math.max(widest * put.size * PLACE_CHAR, mark),
        put.size * 1.44 * rows.length + mark * 1.2,
      ]);
      out.push({
        id,
        lines: rows,
        x: put.at.x,
        y: put.at.y,
        size: put.size,
        kind: place.kind,
        role: place.kind === "external" ? "external" : onTrunk.has(id) ? "trunk" : "aside",
        stage: at > 0 ? at : null,
      });
    }
    return out;
  }, [territoryHexes, terr, structures, camera.zoom, stageRank, level, onTrunk]);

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
    // Open on the settled part of the world at a tile size that can actually be read.
    // Fitting every parcel into one viewport is what made them too small to use.
    const on = tiles.filter((tile) => built.has(tile.hexKey));
    const spots = (on.length ? on : tiles).map((tile) => toPixel(tile.hex, HEX));
    const middle = {
      x: spots.reduce((n, p) => n + p.x, 0) / spots.length,
      y: spots.reduce((n, p) => n + p.y, 0) / spots.length,
    };
    // Open where the work starts, held near the left of the frame, so the story runs away
    // to the east rather than beginning off screen.
    const start = spine?.trunk[0] ? world.homes[spine.trunk[0]] : null;
    const at = start ? toPixel(parseKey(start), HEX) : middle;
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, REST_TILE_PX / HEX_WIDTH));
    setCamera({
      x: (start ? size.width * 0.28 : size.width / 2) - at.x * zoom,
      y: size.height / 2 - at.y * zoom,
      zoom,
    });
  }, [tiles, built, spine, world, savedCamera, size]);

  // Search and reveal both ask the camera to travel. The object does not move, and it
  // is selected on arrival, which is what puts its name on the map.
  useEffect(() => {
    if (!target || !record) return;
    const at =
      structurePoint(world, record, target.id, HEX) ??
      (() => {
        const hexes = territoryHexes.get(target.id);
        if (!hexes?.length) {
          const home = world.homes[target.id];
          return home ? toPixel(parseKey(home), HEX) : null;
        }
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

  // Pointing is a question, and the answer costs a route each. Held briefly so travelling
  // across the world does not ask it once a frame.
  useEffect(() => {
    const timer = setTimeout(() => setHoveredId(hover?.id ?? null), 90);
    return () => clearTimeout(timer);
  }, [hover, setHoveredId]);

  useEffect(() => () => setHoveredId(null), [setHoveredId]);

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

  const hexAt = (event: React.MouseEvent<SVGSVGElement>): Hex => {
    const rect = event.currentTarget.getBoundingClientRect();
    return fromPixel(
      {
        x: (event.clientX - rect.left - camera.x) / camera.zoom,
        y: (event.clientY - rect.top - camera.y) / camera.zoom,
      },
      HEX,
    );
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (drag) {
      setHover(null);
      setHoverHex(null);
      setCamera((prev) => ({
        ...prev,
        x: drag.cx + (event.clientX - drag.x),
        y: drag.cy + (event.clientY - drag.y),
      }));
      return;
    }
    const k = key(hexAt(event));
    setHoverHex((prev) => (prev === k ? prev : k));
  };

  const endDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    const moved = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    if (moved < 4 && event.target === event.currentTarget) clearSelection();
  };

  // Every parcel, whatever is standing on it. Tiles and structures each stop the pointer
  // reaching the map so their own click can mean something, so a drop that works on
  // ground and on a neighbour alike has to be read on the way down rather than back up.
  const onClickCapture = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!draft) return;
    const aim = aimRef.current;
    if (aim && Math.hypot(event.clientX - aim.x, event.clientY - aim.y) >= 4) return;
    event.stopPropagation();
    const at = hexAt(event);
    if (!("error" in dropDraft({ ...draft, q: at.q, r: at.r }))) setDraft(null);
  };

  // What is lit. Trace wins over selection, and neither hides anything: the world is
  // the same world, read at a different contrast.
  const lit = useMemo(() => {
    if (traceSteps) return new Set(traceSteps.keys());
    // Pointing at something is asking about it, and the answer is the same one a pick
    // gets: this, what it works with, and nothing else.
    if (!anchors.size || !record) return null;
    // Exactly what the revealed flow explains: the anchor, and the two ends of every run
    // laid for it. Nothing is lit because it happens to neighbour something lit -- that is
    // what put lines on the map nobody could account for.
    const out = new Set(anchors);
    // Whatever the selection is owed is lit with it. Picking a region reveals the runs
    // inside it, and their ends are components no region id ever matches -- without this
    // the road is drawn and then dimmed to nothing.
    for (const band of detail) {
      out.add(band.rel.source);
      out.add(band.rel.target);
    }
    return out;
  }, [traceSteps, anchors, record, detail]);

  // The resting map has no roads on it at all, and a revealed one is only ever there
  // because the selection called for it. There is nothing left to filter: if it is drawn,
  // it can be explained in terms of what the user picked.
  const shownRoads = laid;

  // The land under whatever is picked is lit with it, so a selection reads as a place.
  const homeTerritories = useMemo(() => {
    const out = new Set<string>();
    for (const id of selected) {
      if (terr.has(id)) out.add(id);
      const t = territoryOf.get(id);
      if (t) out.add(t);
    }
    return out;
  }, [selected, territoryOf, terr]);

  // Focus. A picked region is the map for as long as it is picked; every other territory
  // steps back rather than disappearing, so the geography still reads around it.
  const focused = selected.size > 0 && homeTerritories.size > 0;

  // Hovering a revealed run narrows the question again: that run, its two ends, and
  // nothing else on the map holds attention.
  const onRoute = useMemo(() => {
    const rel = hoverRoute ? record?.relationships[hoverRoute.id] : null;
    return rel ? new Set([rel.source, rel.target]) : null;
  }, [hoverRoute, record]);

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

  // The only names the map says on its own: where the story starts and where it ends.
  // Every other structure is read by its shape, its colour and the land it stands on, and
  // says its name when it is pointed at. A map that prints its own contents is a list.
  const landmarks = useMemo(() => {
    const out = new Set<string>();
    const trunk = spine?.trunk.filter((id) => territoryHexes.get(id)?.length) ?? [];
    const head = trunk[0];
    const tail = trunk[trunk.length - 1];
    if (!head) return out;
    for (const s of structures) {
      if (hidden.has(s.id) || !s.gate) continue;
      const place = territoryOf.get(s.id);
      if (s.role === "entry" ? place === head : place === tail) out.add(s.id);
    }
    return out;
  }, [structures, hidden, spine, territoryHexes, territoryOf]);

  // The far end of every direct run. A revealed flow that says CALLS and points at an
  // unnamed dot cannot answer the question the click asked, so this is the one place a
  // name is not decoration -- it is the answer.
  const farEnds = useMemo(() => {
    const out = new Set<string>();
    for (const band of detail) {
      if (band.reach !== "direct") continue;
      const far = anchors.has(band.rel.source) ? band.rel.target : band.rel.source;
      if (!anchors.has(far)) out.add(far);
    }
    return out;
  }, [detail, anchors]);

  // Picking anything in a site is picking the site: the parcel it anchors and every
  // parcel it grew into answer together, which is what makes a site one place.
  const heldSites = useMemo(() => {
    const out = new Set<string>();
    const under = hoverHex ? world.sites[hoverHex] : null;
    if (under) out.add(under);
    for (const id of selected) {
      const site = siteOf.get(id)?.siteId;
      if (site) out.add(site);
    }
    if (hover) {
      const site = siteOf.get(hover.id)?.siteId;
      if (site) out.add(site);
    }
    return out;
  }, [hoverHex, selected, hover, siteOf, world]);

  // Which names are actually drawn, and where. Claimed in order of standing -- place
  // names, then what is held, then the landmarks -- and a name that would land on one
  // already claimed is not drawn at all. Nothing on the map moves to make room for text.
  const drawn = useMemo(() => {
    const claimed: Box[] = [];
    // A name laid over a road hides the road and is itself harder to read. Roads cannot
    // move for text, so the text moves for them -- and only a resting name does: one the
    // user asked for is always drawn.
    const onARoad = (box: Box) => {
      const [x, y, w, h] = box;
      const left = x - w / 2;
      const right = x + w / 2;
      const top = y - h / 2;
      const bottom = y + h / 2;
      for (const { points } of shownRoads)
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1];
          const b = points[i];
          if (Math.max(a.x, b.x) < left || Math.min(a.x, b.x) > right) continue;
          if (Math.max(a.y, b.y) < top || Math.min(a.y, b.y) > bottom) continue;
          if (segmentCrosses(a, b, left, top, right, bottom)) return true;
        }
      return false;
    };
    const clear = (box: Box) => {
      const [x, y, w, h] = box;
      for (const [cx, cy, cw, ch] of claimed)
        if (Math.abs(x - cx) < (w + cw) / 2 && Math.abs(y - cy) < (h + ch) / 2) return false;
      claimed.push(box);
      return true;
    };

    if (tilePx >= PLACE_TILE_PX)
      for (const label of labels)
        clear([
          label.x,
          label.y,
          Math.max(...label.lines.map((line) => line.length)) * label.size * PLACE_CHAR,
          label.size * (1.44 * label.lines.length + (label.stage !== null ? 2.88 : 0)),
        ]);

    // A revealed run says what it is, and it says it before any name is set, so a name
    // never lands on top of the answer the user just asked for.
    for (const { route, points } of shownRoads) {
      const at = verbAt(points);
      clear([at.x, at.y, route.type.length * CHAR_PX, 14]);
    }

    const out: MapLabel[] = [];
    const seen = new Set<string>();
    const add = (s: Standing, tone: MapLabel["tone"]) => {
      if (seen.has(s.id) || hidden.has(s.id) || !onScreen(s.x, s.y)) return;
      // A system reading has no room for the things inside a region, so it does not draw
      // them and does not name them. Only the region, its gates, and whatever a selection
      // revealed are read at that scale.
      if (level === "system" && !s.anchor && !s.gate && !lit?.has(s.id)) return;
      const held = tone === "held";
      // Where work enters and where it ends anchor the whole map, so they are named at
      // every scale and are sized to be read rather than to fit a parcel.
      const gate = tone === "gate";
      // A name the user asked for one way or another. It moves to fit rather than being
      // dropped, because dropping it loses the answer.
      const firm = held || gate || tone === "far";
      // A name is part of the map, not an overlay on it: it is set in world units, so it
      // fills the parcel its own object stands on at every zoom instead of shrinking to a
      // speck inside it. Whether it is drawn at all is still a question of zoom, asked by
      // the thresholds above.
      const size = gate ? Math.max(13, 15 / camera.zoom) : held ? 13 : 12;
      const charW = size * 0.56;
      // Written across its own parcel and no wider, so there is never a question which
      // hex a label belongs to. It wraps rather than being dropped.
      const perLine = gate ? 20 : Math.max(6, Math.floor((HEX_WIDTH * 0.92) / CHAR_PX));
      const text = held ? clip(s.names.display, HELD_LABEL_MAX) : s.names.display;
      const rows = wrap(text, perLine, held ? 3 : 2);
      if (!rows.length) return;
      // The exact name is one more row, and only for what the user actually asked about.
      // Zoom is not a question, so no amount of it puts an identifier on the map.
      const technical = held ? s.names.technical : null;
      const lines = rows.length + (technical ? 1 : 0);
      const width =
        Math.max(...rows.map((r) => r.length), technical?.length ?? 0) * charW * (held ? 0.95 : 1);
      const w = width;
      const h = size * (0.4 + lines);
      const boxAt = (bx: number, by: number, up: boolean): Box => [
        bx,
        by + (up ? -1 : 1) * size * 0.55 * (lines - 1),
        w,
        h,
      ];
      const fits = (box: Box) =>
        !claimed.some(
          ([cx, cy, cw, ch]) =>
            Math.abs(box[0] - cx) < (box[2] + cw) / 2 && Math.abs(box[1] - cy) < (box[3] + ch) / 2,
        );
      // Where a name may sit, best first: its own side of the parcel, then the other, then
      // a line further out, then shouldered sideways.
      const deltas: Array<[number, number, boolean]> = [
        [0, s.radius + size, false],
        [0, -s.radius - size * 0.5 - h, true],
        [0, s.radius + size + h, false],
        [w * 0.6, s.radius + size, false],
      ];

      // A name the user asked for is always drawn, so it moves instead of being dropped.
      // Resting names still keep their one setting and give way to everything on the map.
      const [dx, dy, up] =
        (firm && deltas.find(([ox, oy, oup]) => fits(boxAt(s.x + ox, s.y + oy, oup)))) ||
        deltas[0];
      const y = s.y + dy;
      const box = boxAt(s.x + dx, y, up);
      // A resting name never sits on a structure that is not its own.
      if (
        !firm &&
        structures.some(
          (other) =>
            other.id !== s.id &&
            Math.abs(other.x - box[0]) < box[2] / 2 + other.radius &&
            Math.abs(other.y - box[1]) < box[3] / 2 + other.radius,
        )
      )
        return;
      if (!firm && onARoad(box)) return;
      if (!firm && !clear(box)) return;
      if (firm) claimed.push(box);
      seen.add(s.id);
      out.push({ id: s.id, x: s.x + dx, y, size, lines: rows, technical, tone, above: up });
    };

    for (const id of selected) {
      const s = byId.get(id);
      if (s) add(s, "held");
    }
    if (hover) {
      const s = byId.get(hover.id);
      if (s) add(s, "held");
    }
    // Entering a site names what stands in it, and only what stands in it.
    if (heldSites.size)
      for (const s of structures) if (s.siteId && heldSites.has(s.siteId)) add(s, "held");
    // What the revealed flow runs to and from. Named after what is held, so the thing that
    // was clicked keeps the brighter label and stays the origin of the picture.
    for (const s of structures) if (farEnds.has(s.id)) add(s, "far");
    // Where the story starts and where it ends, at every scale. Nothing else on the map
    // says its name unasked.
    for (const s of structures) if (landmarks.has(s.id)) add(s, "gate");
    return out;
  }, [structures, byId, labels, landmarks, farEnds, lit, shownRoads, bandOf, level, selected, hover, heldSites, hidden, camera, view]);

  const hovered = hover ? byId.get(hover.id) : null;

  // What the thing under the pointer works with, in the model's own verbs. Capped: a tip
  // is an answer, not the inspector -- that is what clicking opens.
  const wiring = useMemo(() => {
    if (!hovered || !record) return [];
    const name = (id: string) =>
      record.components[id]?.name ?? record.containers[id]?.name ?? id;
    const out: Array<{ key: string; verb: string; other: string; way: "out" | "in" }> = [];
    for (const rel of Object.values(record.relationships)) {
      if (out.length >= 5) break;
      if (rel.source === hovered.id) out.push({ key: rel.id, verb: rel.type, other: name(rel.target), way: "out" });
      else if (rel.target === hovered.id) out.push({ key: rel.id, verb: rel.type, other: name(rel.source), way: "in" });
    }
    return out;
  }, [hovered, record]);

  const wire = useMemo(() => {
    const rel = hoverRoute ? record?.relationships[hoverRoute.id] : null;
    if (!rel || !record) return null;
    const name = (id: string) =>
      record.components[id]?.name ?? record.containers[id]?.name ?? id;
    return { type: rel.type, from: name(rel.source), to: name(rel.target), note: rel.description ?? null };
  }, [hoverRoute, record]);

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
        onPointerDownCapture={(e) => (aimRef.current = { x: e.clientX, y: e.clientY })}
        onClickCapture={onClickCapture}
        data-draft={draft ? "" : undefined}
        data-settled={draft && hoverHex && world.owners[hoverHex] ? "" : undefined}
        onPointerLeave={() => {
          setHover(null);
          setHoverHex(null);
          setHoverRoute(null);
        }}
      >
        <defs>
          {/* The way the work is going, taken from the road's own colour. */}
          <marker
            id="world-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M0,1.5 L9,5 L0,8.5 Z" fill="context-stroke" />
          </marker>
        </defs>
        <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.zoom})`}>
          {/* Under everything: whose land this is, as a field rather than a border. */}
          <g className="world-fields">
            {fields.map((field) => (
              <path
                key={field.id}
                d={field.d}
                className="world-field"
                data-role={field.role}
                data-external={field.external ? "" : undefined}
                data-home={homeTerritories.has(field.id) ? "" : undefined}
                data-away={focused && !homeTerritories.has(field.id) ? "" : undefined}
                style={
                  field.external
                    ? undefined
                    : { fill: `hsl(${territoryHue(field.id)} 52% 54% / 0.1)` }
                }
              />
            ))}
          </g>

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
                  data-away={focused && !home ? "" : undefined}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    // Picking ground is picking the place. The outside is not a place we
                    // own, so there is nothing to focus on and nothing to inspect.
                    if (external) return;
                    selectNode({ id: tile.territory, additive: e.metaKey || e.ctrlKey });
                  }}
                  data-under={tile.hexKey === hoverHex ? "" : undefined}
                  data-site={tile.site && heldSites.has(tile.site) ? "" : undefined}
                  data-anchor-family={tile.anchorFamily}
                  data-fog={tile.full === 0 ? "" : undefined}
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

          <g className="world-gates">
            {[...gates.values()].map((gate) => {
              const at = gatePoint(gate, HEX);
              if (!onScreen(at.x, at.y)) return null;
              const pts = corners(gate.hex, HEX);
              const a = pts[gate.side];
              const b = pts[(gate.side + 1) % 6];
              const along = Math.hypot(b.x - a.x, b.y - a.y) || 1;
              const nx = -((b.y - a.y) / along);
              const ny = (b.x - a.x) / along;
              const reach = HEX * 0.16;
              return (
                <g
                  key={gate.portId}
                  className="world-gate"
                  data-direction={gate.direction}
                  data-state={gate.state}
                  data-lit={
                    lit && gate.componentIds.some((id) => lit.has(id)) ? "" : undefined
                  }
                >
                  <line
                    x1={at.x - nx * reach}
                    y1={at.y - ny * reach}
                    x2={at.x + nx * reach}
                    y2={at.y + ny * reach}
                  />
                  {!!lit && gate.componentIds.some((id) => lit.has(id)) && (
                    <text
                      x={at.x + nx * reach * 1.9}
                      y={at.y + ny * reach * 1.9}
                      className="world-gate-name"
                      style={{ fontSize: 10 / camera.zoom }}
                    >
                      {gate.name}
                    </text>
                  )}
                </g>
              );
            })}
          </g>

          {/* A run the user is following is laid last, so it passes over everything it
              crosses rather than being broken by it. */}
          <g className="world-routes">
            {[...shownRoads]
              // Direct runs are laid last so they pass over the context they are being
              // explained against, never under it.
              .sort(
                (a, b) =>
                  Number(bandOf.get(a.route.relationshipId)?.reach === "direct") -
                  Number(bandOf.get(b.route.relationshipId)?.reach === "direct"),
              )
              .map(({ route, points }) => {
                const band = bandOf.get(route.relationshipId);
                return (
                  <RouteLine
                    key={route.id}
                    route={route}
                    points={points}
                    way={band?.way ?? null}
                    reach={band?.reach ?? "direct"}
                    aside={!!hoverRoute && hoverRoute.id !== route.relationshipId}
                    count={band?.count ?? 1}
                    level={level}
                    hidden={hidden.has(route.source) || hidden.has(route.target)}
                    onHover={(at) =>
                      setHoverRoute(at ? { id: route.relationshipId, ...at } : null)
                    }
                  />
                );
              })}
          </g>

          {/* Place names are the map's own layer: under the structures, over open ground. */}
          <g className="world-places">
            {tilePx >= PLACE_TILE_PX &&
              labels.map((label) => (
                <g key={label.id}>
                  {label.stage !== null && (
                    <text
                      x={label.x}
                      y={label.y - label.size * (0.56 * label.lines.length + 0.5)}
                      className="world-territory-stage"
                      data-role={label.role}
                      data-home={homeTerritories.has(label.id) ? "" : undefined}
                      style={{ fontSize: label.size * 2.4 }}
                    >
                      {label.stage}
                    </text>
                  )}
                  {label.lines.map((line, row) => (
                    <text
                      key={row}
                      x={label.x}
                      y={label.y + (row - (label.lines.length - 1) / 2) * label.size * 1.12 + (label.stage !== null ? label.size * 0.9 : 0)}
                      className="world-territory-label"
                      data-kind={label.kind}
                      data-role={label.role}
                      data-home={homeTerritories.has(label.id) ? "" : undefined}
                      style={{ fontSize: label.size }}
                    >
                      {line}
                    </text>
                  ))}
                </g>
              ))}
          </g>

          <g className="world-outposts">
            {outposts.map((outpost) => {
              if (!onScreen(outpost.x, outpost.y)) return null;
              const r = HEX * 0.17;
              const Icon = outpost.type ? TYPE_ICONS[outpost.type] : null;
              const glyph = r * 1.1;
              return (
                <g
                  key={outpost.id}
                  transform={`translate(${outpost.x} ${outpost.y})`}
                  className="world-outpost"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    selectNode({ id: outpost.id, additive: e.metaKey || e.ctrlKey });
                  }}
                  data-selected={selected.has(outpost.id) ? "" : undefined}
                >
                  <path
                    d={`M0 ${-r}L${r} 0L0 ${r}L${-r} 0Z`}
                    className="world-outpost-mark"
                  />
                  {Icon && tilePx >= ICON_TILE_PX && (
                    <Icon
                      size={glyph}
                      x={-glyph / 2}
                      y={-glyph / 2}
                      weight="duotone"
                      className="world-outpost-icon"
                    />
                  )}
                  {(selected.has(outpost.id) || hoverHex === key(fromPixel({ x: outpost.x, y: outpost.y }, HEX))) && (
                    <text
                      y={r + 12 / camera.zoom}
                      className="world-outpost-name"
                      style={{ fontSize: 11 / camera.zoom }}
                    >
                      {outpost.name}
                    </text>
                  )}
                </g>
              );
            })}
          </g>

          <g className="world-structures">
            {structures.map((s) => {
              if (!onScreen(s.x, s.y) || hidden.has(s.id)) return null;
              // Zoomed out the contents of a region are not the story. Its anchors give the
              // land its texture and its gates are landmarks; the rest is not drawn -- unless
              // a selection revealed it, which is the user asking for exactly that thing.
              if (level === "system" && !s.anchor && !s.gate && !lit?.has(s.id)) return null;
              return (
                <Structure
                  key={s.id}
                  standing={s}
                  zoom={camera.zoom}
                  selected={selected.has(s.id)}
                  anchored={anchors.has(s.id)}
                  dim={
                    (onRoute ? !onRoute.has(s.id) : !!lit && !lit.has(s.id)) ||
                    (journeyMode && s.role === "supporting")
                  }
                  journeyMode={journeyMode}
                  step={traceSteps?.get(s.id)}
                  onPick={(additive) => selectNode({ id: s.id, additive })}
                  onTrace={() => setTrace({ rootId: s.id, depth: 1 })}
                  onHover={(at) => setHover(at ? { id: s.id, ...at } : null)}
                />
              );
            })}
          </g>

          {/* Names sit above everything so a structure can never bury one. */}
          <g className="world-labels">
            {drawn.map((label) => (
              <g key={label.id} className="world-label" data-tone={label.tone}>
                {label.lines.map((line, row) => (
                  <text
                    key={row}
                    x={label.x}
                    y={label.y + row * label.size * 1.05}
                    className="world-structure-name"
                    style={{ fontSize: label.size }}
                  >
                    {line}
                  </text>
                ))}
                {label.technical && (
                  <text
                    x={label.x}
                    y={label.y + label.lines.length * label.size * 1.05}
                    className="world-structure-technical"
                    style={{ fontSize: label.size * 0.78 }}
                  >
                    {label.technical}
                  </text>
                )}
              </g>
            ))}
          </g>
        </g>
      </svg>

      {/* Hover says what this is. The map itself never has to, which is what keeps it
          quiet -- and a tip can afford to say more than a caption because it leaves. */}
      {hovered && hover && !hoverRoute && (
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
          {wiring.length > 0 && (
            <div className="world-tip-wiring">
              {wiring.map((line) => (
                <div key={line.key} className="world-tip-wire" data-way={line.way}>
                  <span className="world-tip-verb">{line.verb}</span>
                  <span className="world-tip-other">{line.other}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* And what a run is. Only ever asked of a run the user already revealed. */}
      {hoverRoute && wire && (
        <div className="world-tip" style={{ left: hoverRoute.x + 14, top: hoverRoute.y + 14 }}>
          <div className="world-tip-name">{wire.type}</div>
          <div className="world-tip-exact">
            {wire.from} → {wire.to}
          </div>
          {wire.note && <div className="world-tip-meta">{wire.note}</div>}
        </div>
      )}
    </div>
  );
}

// Half way along a run, and which way is sideways there. Taking the middle of the point
// list instead lands on the far end of a two-point run -- exactly where that end's own
// name goes -- and two thirds along a four-point one.
function midway(points: Point[]): { x: number; y: number; nx: number; ny: number } {
  let total = 0;
  for (let i = 1; i < points.length; i++)
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  let want = total / 2;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    if (want > len && i < points.length - 1) {
      want -= len;
      continue;
    }
    const t = Math.min(1, want / len);
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      nx: (b.y - a.y) / len,
      ny: -(b.x - a.x) / len,
    };
  }
  return { x: points[0].x, y: points[0].y, nx: 0, ny: -1 };
}

// The verb's own ground, beside the run rather than on it.
const verbAt = (points: Point[]) => {
  const half = midway(points);
  return { x: half.x + half.nx * HEX * 0.16, y: half.y + half.ny * HEX * 0.16 };
};

// Does this run of road pass through the box a name wants? Either an end sits inside it,
// or the run cuts one of its sides.
function segmentCrosses(
  a: Point,
  b: Point,
  left: number,
  top: number,
  right: number,
  bottom: number,
): boolean {
  const inside = (p: Point) => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom;
  if (inside(a) || inside(b)) return true;
  const side = (
    p1: Point,
    p2: Point,
    p3: Point,
    p4: Point,
  ): boolean => {
    const d = (m: Point, n: Point, o: Point) => (n.x - m.x) * (o.y - m.y) - (n.y - m.y) * (o.x - m.x);
    const d1 = d(p3, p4, p1);
    const d2 = d(p3, p4, p2);
    const d3 = d(p1, p2, p3);
    const d4 = d(p1, p2, p4);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  };
  const corners: Array<[Point, Point]> = [
    [{ x: left, y: top }, { x: right, y: top }],
    [{ x: right, y: top }, { x: right, y: bottom }],
    [{ x: right, y: bottom }, { x: left, y: bottom }],
    [{ x: left, y: bottom }, { x: left, y: top }],
  ];
  return corners.some(([c, d]) => side(a, b, c, d));
}

const RouteLine = memo(function RouteLine({
  route,
  points,
  way,
  reach,
  aside,
  count,
  level,
  hidden,
  onHover,
}: {
  route: Route;
  points: Point[];
  way: Way | null;
  reach: Reach;
  aside: boolean;
  count: number;
  level: Detail;
  hidden: boolean;
  onHover: (at: { x: number; y: number } | null) => void;
}) {
  if (hidden || points.length < 2) return null;
  const d = routeShape(points, HEX * 0.4);
  const head = points[0];
  const tail = points[points.length - 1];
  const label = verbAt(points);
  const dot = HEX * 0.055;
  return (
    <g
      className="world-route"
      data-kind={route.kind}
      data-state={route.state}
      data-crossing={route.crossesBorder ? "" : undefined}
      data-gated={route.gates.length ? "" : undefined}
      data-way={way ?? undefined}
      data-reach={reach}
      data-aside={aside ? "" : undefined}
    >
      <path d={d} className="world-route-casing" />
      <path d={d} markerEnd="url(#world-arrow)" />
      {/* Which way the work is going, readable from any segment rather than only from the
          far end. Direct runs alone -- context is quiet by definition. */}
      {reach === "direct" && <path d={d} className="world-route-drift" />}
      {/* A run either terminates at something or passes behind it. A dot is what makes the
          difference visible: a line merely crossing a node never has one. */}
      <circle cx={head.x} cy={head.y} r={dot} className="world-route-end" data-at="from" />
      <circle cx={tail.x} cy={tail.y} r={dot} className="world-route-end" data-at="to" />
      {/* A run is thin, and the pointer is not. This is the part the user can actually hit. */}
      <path
        d={d}
        className="world-route-hit"
        onPointerEnter={(e) => onHover({ x: e.clientX, y: e.clientY })}
        onPointerMove={(e) => onHover({ x: e.clientX, y: e.clientY })}
        onPointerLeave={() => onHover(null)}
      />
      {/* Why the two are connected, in the model's own verb and nothing more. What it
          means in prose belongs on the run's own tip, which leaves again. */}
      {reach === "direct" && (
        <text x={label.x} y={label.y} className="world-route-label" style={{ fontSize: 10 }}>
          {`${route.type}${count > 1 && level === "code" ? ` ×${count}` : ""}`}
        </text>
      )}
    </g>
  );
});

const Structure = memo(function Structure({
  standing,
  zoom,
  selected,
  anchored,
  dim,
  journeyMode,
  step,
  onPick,
  onTrace,
  onHover,
}: {
  standing: Standing;
  zoom: number;
  selected: boolean;
  anchored: boolean;
  dim: boolean;
  journeyMode: boolean;
  step?: number;
  onPick: (additive: boolean) => void;
  onTrace: () => void;
  onHover: (at: { x: number; y: number } | null) => void;
}) {
  const { component, x, y, radius, anchor, role, gate } = standing;
  const Icon = TYPE_ICONS[component.type];
  const outline = structureShape(TYPE_SHAPE[component.type], radius);
  // The mark is the label. It is drawn as large as the silhouette will hold, because
  // nothing else on a resting map says what this is.
  const glyph = radius * (anchor ? 1 : 1.15);
  const showIcon = HEX_WIDTH * zoom >= ICON_TILE_PX && glyph * zoom >= 6;

  return (
    <g
      transform={`translate(${x} ${y})`}
      className="world-structure"
      data-family={TYPE_FAMILY[component.type]}
      data-grammar={TYPE_ROLE[component.type]}
      data-state={component.state}
      data-selected={selected ? "" : undefined}
      data-anchor-of={anchored ? "" : undefined}
      data-dim={dim ? "" : undefined}
      data-anchor={anchor ? "" : undefined}
      data-role={role}
      data-journey={journeyMode ? "" : undefined}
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
      {/* A gate is marked on the ground it stands on: work arrives here, or leaves from
          here. Ringed, because where the story starts and where it ends are the two things
          a first look at the map has to find, at any scale. */}
      {/* The target. A structure is a small shape with a bigger icon over it, and both are
          mostly transparent, so hitting one meant hitting a painted pixel of it -- and
          missing meant picking the region underneath instead. Clicking the thing is the
          primary action on this map, so the thing gets a target, not an outline. */}
      <circle r={radius * 1.45} className="world-structure-hit" />
      {/* What the flow on screen is being explained around. It has to stay the strongest
          thing on the map or the user loses what they clicked. */}
      {anchored && <circle r={radius * 2.1} className="world-structure-anchor" />}
      {gate && <circle r={radius * 1.5} className="world-structure-halo" />}
      {gate && role === "entry" && (
        <path
          d={`M${-radius * 0.62} ${-radius * 2.1}H${radius * 0.62}L0 ${-radius * 1.32}Z`}
          className="world-structure-gate"
        />
      )}
      {gate && (role === "exit" || role === "outcome") && (
        <path
          d={`M${-radius * 0.9} ${radius * 1.9}H${radius * 0.9}`}
          className="world-structure-gate"
        />
      )}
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
    </g>
  );
});
