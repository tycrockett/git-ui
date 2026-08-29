import { useEffect } from "react";

// Keystrokes over a focused <webview> land in the guest process, so the host's
// document-level shortcut listener never sees them. Main forwards the modified
// ones back here; replay them as real events so every existing listener works
// unchanged. Call once — one dispatch per keypress, not one per open web tab.
export const useWebviewKeys = () => {
  useEffect(
    () =>
      window.webview.onKey((input) => {
        document.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: input.key,
            code: input.code,
            metaKey: input.meta,
            ctrlKey: input.control,
            shiftKey: input.shift,
            altKey: input.alt,
            bubbles: true,
          })
        );
      }),
    []
  );
};
