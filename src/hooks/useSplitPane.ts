import { useState, useCallback, useRef, useEffect } from "react";
import { useAtomValue } from "jotai";
import { sidebarWidthNudgeAtom } from "../stores/editorStore";

interface SplitPaneOptions {
  storeKey?: string;
  fromRight?: boolean;
}

export function useSplitPane(defaultWidth = 400, opts: SplitPaneOptions = {}) {
  const { storeKey = "left-pane-width.json", fromRight = false } = opts;
  const [paneWidth, setPaneWidth] = useState(defaultWidth);
  const nudge = useAtomValue(sidebarWidthNudgeAtom);
  const dragging = useRef(false);
  const widthRef = useRef(defaultWidth);

  const applyWidth = useCallback((w: number) => {
    widthRef.current = w;
    setPaneWidth(w);
  }, []);

  useEffect(() => {
    window.store
      .read(storeKey)
      .then((stored) => {
        if (stored && typeof stored.width === "number") applyWidth(stored.width);
      })
      .catch(() => {});
  }, [applyWidth, storeKey]);

  const handleDividerMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragging.current = true;

      const onMouseMove = (ev: MouseEvent) => {
        if (!dragging.current) return;
        const x = fromRight ? window.innerWidth - ev.clientX : ev.clientX;
        const clamped = Math.max(100, Math.min(x, window.innerWidth - 300));
        applyWidth(clamped);
      };

      const onMouseUp = () => {
        dragging.current = false;
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        document.body.classList.remove("dragging");
        window.store.write(storeKey, { width: widthRef.current }).catch(() => {});
      };

      document.body.style.cursor = "col-resize";
      document.body.classList.add("dragging");
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [applyWidth, fromRight, storeKey]
  );

  return { width: paneWidth + (fromRight ? 0 : nudge), handleDividerMouseDown };
}
