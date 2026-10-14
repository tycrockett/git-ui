import { useEffect, useMemo, useRef, useState } from "react";
import { getDefaultStore } from "jotai";
import { CaptureUpdateAction, convertToExcalidrawElements, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { TYPE_ICONS } from "./boltIcons";
import { KIND_GROUPS, loadCandidates, rankCandidates, type Candidate } from "../../services/whiteboard/names";
import { codeLink } from "../../services/whiteboard/doc";
import type { OntologyType } from "../../services/ontology/types";
import { ontologyByDirectoryAtom } from "../../stores/ontologyStore";
import { saveSemantics, type LiveBoard } from "../../stores/whiteboardStore";

const KIND_MIME = "application/x-bolt-kind";

const GROUP_STYLE: Record<string, { strokeColor: string; backgroundColor: string; strokeStyle?: "dashed" }> = {
  Business: { strokeColor: "#9c36b5", backgroundColor: "#eebefa" },
  Code: { strokeColor: "#1971c2", backgroundColor: "#a5d8ff" },
  Data: { strokeColor: "#2f9e44", backgroundColor: "#b2f2bb" },
  Runtime: { strokeColor: "#e8590c", backgroundColor: "#ffd8a8" },
  External: { strokeColor: "#495057", backgroundColor: "#e9ecef", strokeStyle: "dashed" },
};

const groupOf = (kind: OntologyType) => KIND_GROUPS.find((g) => g.kinds.includes(kind))?.label ?? "Code";

const newId = () => Math.random().toString(36).slice(2, 12);

export function addKindShape(
  live: LiveBoard,
  kind: OntologyType,
  name: string,
  at: { x: number; y: number },
  ref?: Candidate["ref"],
) {
  const api = live.api;
  const style = GROUP_STYLE[groupOf(kind)];
  const parent =
    kind === "db_column"
      ? api.getSceneElements().find(
          (e) =>
            e.customData?.kind === "db_table" &&
            at.x >= e.x && at.x <= e.x + e.width && at.y >= e.y && at.y <= e.y + e.height,
        )
      : undefined;

  const id = newId();
  const groupId = parent?.groupIds[0] ?? newId();
  const box = {
    type: "rectangle" as const,
    id,
    x: at.x,
    y: at.y,
    width: kind === "db_column" ? 140 : 200,
    height: kind === "db_column" ? 36 : 64,
    roundness: { type: 3 },
    fillStyle: "solid" as const,
    ...style,
    groupIds: parent ? [...parent.groupIds] : [groupId],
    link: ref ? codeLink(ref) : null,
    customData: { kind, ...(parent ? { parentId: parent.id } : {}) },
    label: { text: name, fontSize: kind === "db_column" ? 16 : 20, groupIds: parent ? [...parent.groupIds] : [groupId] },
  };
  const tag = parent
    ? []
    : [{
        type: "text" as const,
        id: newId(),
        x: at.x + 4,
        y: at.y - 20,
        text: kind,
        fontSize: 14,
        strokeColor: style.strokeColor,
        groupIds: [groupId],
        customData: { kindTagFor: id },
      }];

  const created = convertToExcalidrawElements([box, ...tag] as any, { regenerateIds: false });
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...created],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  live.semantics.shapes[id] = { ...live.semantics.shapes[id], kind, codeRefs: ref ? [ref] : [] };
  saveSemantics(live);
  return id;
}

export function KindPalette() {
  const [filter, setFilter] = useState("");
  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase().replace(/\s+/g, "_");
    return KIND_GROUPS.map((g) => ({ ...g, kinds: g.kinds.filter((k) => !q || k.includes(q)) })).filter((g) => g.kinds.length);
  }, [filter]);

  return (
    <div
      className="absolute z-10 flex flex-col gap-1 rounded-md p-1 overflow-y-auto"
      style={{ right: 12, top: 64, bottom: 64, width: 152, background: "var(--theme-bg-lighter)", border: "1px solid var(--theme-border)" }}
    >
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter kinds"
        className="w-full rounded px-1.5 py-0.5 text-xs outline-none"
        style={{ background: "var(--theme-bg)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
      />
      {groups.map((g) => (
        <div key={g.label}>
          <div className="px-1 pt-1 text-[10px] uppercase opacity-60" style={{ color: "var(--theme-fg)" }}>{g.label}</div>
          {g.kinds.map((kind) => {
            const Icon = TYPE_ICONS[kind];
            return (
              <div
                key={kind}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(KIND_MIME, kind);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                title={`Drag a ${kind} onto the board`}
                className="flex items-center gap-1.5 rounded px-1 py-0.5 text-xs cursor-grab hover:bg-[var(--theme-bg-hover)]"
                style={{ color: "var(--theme-fg)" }}
              >
                <Icon size={14} color={GROUP_STYLE[g.label].strokeColor} />
                <span className="truncate">{kind}</span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export type PendingDrop = { kind: OntologyType; scene: { x: number; y: number }; left: number; top: number };

export function dropToPending(e: React.DragEvent<HTMLElement>, api: ExcalidrawImperativeAPI): PendingDrop | null {
  const kind = e.dataTransfer.getData(KIND_MIME) as OntologyType;
  if (!kind) return null;
  const rect = e.currentTarget.getBoundingClientRect();
  const scene = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, api.getAppState());
  return { kind, scene, left: e.clientX - rect.left, top: e.clientY - rect.top };
}

export const isKindDrag = (e: React.DragEvent) => e.dataTransfer.types.includes(KIND_MIME);

export function NamePicker({
  live,
  pending,
  onDone,
}: {
  live: LiveBoard;
  pending: PendingDrop;
  onDone: () => void;
}) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState<Candidate[]>([]);
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const components = getDefaultStore().get(ontologyByDirectoryAtom)[live.dir]?.components;
    void loadCandidates(live.dir, pending.kind, components).then(setAll);
  }, [live.dir, pending.kind]);

  const shown = useMemo(() => rankCandidates(all, query), [all, query]);

  const commit = (c?: Candidate) => {
    const name = c?.name ?? query.trim();
    if (name) addKindShape(live, pending.kind, name, pending.scene, c?.ref);
    onDone();
  };

  return (
    <div
      className="absolute z-20 rounded-md text-xs shadow-lg"
      style={{ left: pending.left, top: pending.top, width: 280, background: "var(--theme-bg-lighter)", border: "1px solid var(--theme-border)", color: "var(--theme-fg)" }}
    >
      <input
        ref={inputRef}
        value={query}
        placeholder={`Name this ${pending.kind}`}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onBlur={onDone}
        onKeyDown={(e) => {
          if (e.key === "Escape") onDone();
          else if (e.key === "ArrowDown") setIndex((i) => Math.min(i + 1, shown.length - 1));
          else if (e.key === "ArrowUp") setIndex((i) => Math.max(i - 1, 0));
          else if (e.key === "Enter") commit(e.shiftKey ? undefined : shown[index]);
          else return;
          e.preventDefault();
        }}
        className="w-full rounded-t-md px-2 py-1 outline-none"
        style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}
      />
      {shown.map((c, i) => (
        <div
          key={`${c.source}:${c.name}`}
          onMouseDown={(e) => {
            e.preventDefault();
            commit(c);
          }}
          className="flex items-center justify-between gap-2 px-2 py-0.5 cursor-pointer"
          style={{ background: i === index ? "var(--theme-bg-hover)" : undefined }}
        >
          <span className="truncate">{c.name}</span>
          <span className="truncate opacity-50">{c.ref ? `${c.ref.path}${c.ref.line ? `:${c.ref.line}` : ""}` : c.source}</span>
        </div>
      ))}
      {query.trim() && <div className="px-2 py-0.5 opacity-50">shift+enter keeps "{query.trim()}" as typed</div>}
    </div>
  );
}
