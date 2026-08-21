import { useEffect, useRef, useState } from "react";
import { useAtomValue, getDefaultStore } from "jotai";
import {
  browserPickerUrlAtom,
  browserTargetsAtom,
  browserThumbsAtom,
  openBrowserPickerAtom,
  closeBrowserPickerAtom,
} from "../../stores/browserPickerStore";
import { matchThumbnails } from "../../services/browserThumbs";

export function BrowserOverlay() {
  const url = useAtomValue(browserPickerUrlAtom);
  const targets = useAtomValue(browserTargetsAtom);
  const thumbs = useAtomValue(browserThumbsAtom);
  const store = useRef(getDefaultStore()).current;
  const [pressed, setPressed] = useState<string | null>(null);

  // Window ids and titles go stale the moment anyone touches a browser, so the
  // list is fetched per open rather than cached.
  useEffect(
    () =>
      window.browsers.onPick(async (pending) => {
        const list = await window.browsers.list().catch(() => []);
        store.set(openBrowserPickerAtom, { url: pending, targets: list });

        // Second phase: the overlay is already up, so a slow capture only delays
        // the pictures. Bail if the pick has since been answered or replaced.
        if (!list.some((t) => t.windowId !== null)) return;
        const sources = await window.browsers.thumbnails().catch(() => []);
        if (store.get(browserPickerUrlAtom) !== pending) return;
        store.set(browserThumbsAtom, matchThumbnails(list, sources));
      }),
    [store]
  );

  // Nothing to choose from (Automation permission denied, say) — a null target
  // makes main fall back to the OS default rather than swallowing the open.
  useEffect(() => {
    if (url && targets.length === 0) {
      window.browsers.open(null, url);
      store.set(closeBrowserPickerAtom);
    }
  }, [url, targets, store]);

  useEffect(() => {
    if (!url) return;
    setPressed(null);

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        store.set(closeBrowserPickerAtom);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = targets.find((t) => t.key === e.key.toUpperCase());
      if (!target) return;

      setPressed(target.key);
      window.browsers.open(target, url);
      store.set(closeBrowserPickerAtom);
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [url, targets, store]);

  // `pressed` outlives `url` by one animation so the cap can depress on exit.
  const exiting = !url && pressed !== null;
  if (!url && !exiting) return null;
  if (targets.length === 0) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        className={exiting ? "animate-pane-exit" : "animate-hint-pop"}
        onAnimationEnd={(e) => {
          if (exiting && e.target === e.currentTarget) setPressed(null);
        }}
        style={{
          background: "var(--theme-bg-widget)",
          border: "1px solid var(--theme-border)",
          borderRadius: 10,
          padding: "16px 18px",
          boxShadow: "0 12px 40px rgba(0,0,0,0.45)",
          fontFamily: "monospace",
          fontSize: 12,
          color: "var(--theme-fg)",
          minWidth: 420,
          maxWidth: 620,
        }}
      >
        <div
          style={{
            fontSize: 10,
            letterSpacing: 1.5,
            textTransform: "uppercase",
            color: "var(--theme-fg-faint)",
            marginBottom: 4,
          }}
        >
          Open in
        </div>
        <div
          title={url || ""}
          style={{
            color: "var(--theme-fg-muted)",
            marginBottom: 12,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {url}
        </div>
        {targets.map((target, i) => {
          const isPressed = pressed === target.key;
          return (
            <div
              key={`${target.app}-${target.windowId ?? "new"}`}
              className="animate-rise-in"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                marginBottom: 6,
                padding: "4px 6px",
                borderRadius: 4,
                background: isPressed ? "var(--theme-bg-hover)" : "var(--theme-bg-lighter)",
                animationDelay: exiting ? "0ms" : `calc(${i} * var(--juice-stagger))`,
                transition: "background 100ms var(--ease-snap)",
              }}
            >
              {thumbs[target.key] ? (
                <img
                  src={thumbs[target.key]}
                  alt=""
                  className="animate-hint-pop"
                  style={{
                    width: 96,
                    height: 60,
                    objectFit: "cover",
                    objectPosition: "top left",
                    borderRadius: 4,
                    border: "1px solid var(--theme-border)",
                    flexShrink: 0,
                  }}
                />
              ) : null}
              <span
                style={{
                  background: "var(--theme-accent)",
                  color: "var(--theme-bg)",
                  fontWeight: 700,
                  lineHeight: 1,
                  padding: "3px 5px",
                  borderRadius: 4,
                  minWidth: 24,
                  textAlign: "center",
                  boxShadow: isPressed ? "0 0 0 var(--theme-bg-hover)" : "0 2px 0 var(--theme-accent-muted)",
                  translate: isPressed ? "0 2px" : "0 0",
                  transition: "translate 90ms var(--ease-snap), box-shadow 90ms var(--ease-snap)",
                }}
              >
                {target.key}
              </span>
              <span style={{ color: "var(--theme-fg-faint)", flexShrink: 0 }}>{target.app}</span>
              <span
                title={target.title}
                style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              >
                {target.title}
              </span>
            </div>
          );
        })}
        <div style={{ marginTop: 10, color: "var(--theme-fg-faint)", fontSize: 10 }}>Esc to cancel</div>
      </div>
    </div>
  );
}
