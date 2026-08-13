import { useState, useCallback, useRef, useEffect } from "react";
import { useAtomValue } from "jotai";
import { sidebarWidthNudgeAtom } from "../stores/editorStore";

const STORE_KEY = "left-pane-width.json";

export function useSplitPane(defaultWidth = 400) {
  const [leftPaneWidth, setLeftPaneWidth] = useState(defaultWidth);
  const nudge = useAtomValue(sidebarWidthNudgeAtom);
  const dragging = useRef(false);
  const widthRef = useRef(defaultWidth);

  const applyWidth = useCallback((w: number) => {
    widthRef.current = w;
    setLeftPaneWidth(w);
  }, []);

  useEffect(() => {
    window.store
      .read(STORE_KEY)
      .then((stored) => {
        if (stored && typeof stored.width === "number") applyWidth(stored.width);
      })
      .catch(() => {});
  }, [applyWidth]);

  const handleDividerMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragging.current = true;

      const onMouseMove = (ev: MouseEvent) => {
        if (!dragging.current) return;
        const clamped = Math.max(
          100,
          Math.min(ev.clientX, window.innerWidth - 300)
        );
        applyWidth(clamped);
      };

      const onMouseUp = () => {
        dragging.current = false;
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        document.body.classList.remove("dragging");
        window.store.write(STORE_KEY, { width: widthRef.current }).catch(() => {});
      };

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.body.classList.add("dragging");
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [applyWidth]
  );

  return { leftPaneWidth: leftPaneWidth + nudge, handleDividerMouseDown };
}
