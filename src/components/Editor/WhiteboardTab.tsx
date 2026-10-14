import { useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Excalidraw, getSceneVersion } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import { openFileAtLineAtom, openFileAtom, type Tab } from "../../stores/editorStore";
import { isDarkThemeAtom } from "../../stores/themeStore";
import { flushBoard, liveBoards, markBoardFocused, readBoard, scheduleSave, type LiveBoard } from "../../stores/whiteboardStore";
import { emptySemantics, parseCodeLink } from "../../services/whiteboard/doc";

// ponytail: checked once on load; watching renames live is the upgrade if links go stale mid-session.
async function staleCodeLinks(dir: string, elements: readonly { link?: string | null }[]) {
  const paths = [...new Set(elements.map((e) => parseCodeLink(e.link)?.path).filter((p): p is string => !!p))];
  const stats = await Promise.all(paths.map((p) => window.file.stat(p.startsWith("/") ? p : `${dir}/${p}`).catch(() => null)));
  return stats.filter((s) => !s?.exists).length;
}
import { KindPalette, NamePicker, dropToPending, isKindDrag, type PendingDrop } from "./WhiteboardPalette";
import { ProposalBar } from "./WhiteboardProposals";
import { AgentBar } from "./WhiteboardAgentBar";

export function WhiteboardTab({ tab, visible }: { tab: Tab; visible: boolean }) {
  const dark = useAtomValue(isDarkThemeAtom);
  const openFileAtLine = useSetAtom(openFileAtLineAtom);
  const openFile = useSetAtom(openFileAtom);
  const id = tab.boardId!;
  const dir = tab.boardDir!;
  const liveRef = useRef<LiveBoard | null>(null);
  const [live, setLive] = useState<LiveBoard | null>(null);
  const [pending, setPending] = useState<PendingDrop | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  const loaded = useMemo(() => readBoard(dir, id), [dir, id]);
  const initialData = useMemo(
    () =>
      loaded.then(({ doc }) => ({
        elements: doc.elements,
        files: doc.files,
        appState: doc.viewport
          ? { scrollX: doc.viewport.scrollX, scrollY: doc.viewport.scrollY, zoom: { value: doc.viewport.zoom as any } }
          : {},
        scrollToContent: !doc.viewport,
      })),
    [loaded],
  );

  const onApi = (api: ExcalidrawImperativeAPI) => {
    const board: LiveBoard = { id, dir, api, semantics: emptySemantics(), files: {}, savedVersion: -1, dirtySinceRevision: false, outcomes: [] };
    liveRef.current = board;
    liveBoards.set(id, board);
    markBoardFocused(id);
    loaded.then(({ doc, semantics }) => {
      board.semantics = semantics;
      board.files = doc.files;
      board.savedVersion = getSceneVersion(doc.elements);
      setLive(board);
      void staleCodeLinks(dir, doc.elements).then((n) => {
        if (n) api.setToast({ message: `${n} code link(s) point at files that no longer exist`, duration: 6000 });
      });
    });
  };

  useEffect(
    () => () => {
      flushBoard(id);
      liveBoards.delete(id);
    },
    [id],
  );

  useEffect(() => {
    if (!visible || !liveRef.current) return;
    markBoardFocused(id);
    liveRef.current.api.refresh();
  }, [visible, id]);

  return (
    <div
      className="absolute inset-0 bolt-whiteboard"
      style={{ display: visible ? "block" : "none" }}
      onPointerDownCapture={() => markBoardFocused(id)}
      onDragOverCapture={(e) => {
        if (!isKindDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onDropCapture={(e) => {
        if (!isKindDrag(e) || !live) return;
        e.preventDefault();
        e.stopPropagation();
        setPending(dropToPending(e, live.api));
      }}
    >
      <Excalidraw
        excalidrawAPI={onApi}
        initialData={initialData}
        theme={dark ? "dark" : "light"}
        onLinkOpen={(element, event) => {
          const ref = parseCodeLink(element.link);
          if (!ref) return;
          event.preventDefault();
          const filePath = ref.path.startsWith("/") ? ref.path : `${dir}/${ref.path}`;
          if (ref.line) void openFileAtLine({ filePath, line: ref.line, column: 1 });
          else void openFile(filePath);
        }}
        onChange={(elements, appState) => {
          const sel = Object.keys(appState.selectedElementIds).filter((k) => appState.selectedElementIds[k]);
          setSelected((prev) => (prev.length === sel.length && prev.every((p, i) => p === sel[i]) ? prev : sel));
          const board = liveRef.current;
          if (!board || board.savedVersion < 0) return;
          const v = getSceneVersion(elements);
          if (v === board.savedVersion) return;
          board.savedVersion = v;
          board.dirtySinceRevision = true;
          scheduleSave(id);
        }}
      />
      {live && <KindPalette />}
      {live && <ProposalBar live={live} />}
      {live && <AgentBar live={live} selected={selected} />}
      {live && pending && <NamePicker live={live} pending={pending} onDone={() => setPending(null)} />}
    </div>
  );
}
