import { useState, useCallback, useRef } from "react";

export function useSplitPane(defaultWidth = 400) {
  const [leftPaneWidth, setLeftPaneWidth] = useState(defaultWidth);
  const dragging = useRef(false);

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
        setLeftPaneWidth(clamped);
      };

      const onMouseUp = () => {
        dragging.current = false;
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    []
  );

  return { leftPaneWidth, handleDividerMouseDown };
}
