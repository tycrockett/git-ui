import { createElement, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowClockwise } from "@phosphor-icons/react";
import type { Tab } from "../../stores/editorStore";

// Electron's <webview> guest API. Typed here rather than as a JSX intrinsic
// because React 19 moved the JSX namespace, and createElement sidesteps it.
type WebviewEl = HTMLElement & {
  src: string;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
  getURL: () => string;
};

export function WebTab({ tab, visible }: { tab: Tab; visible: boolean }) {
  const ref = useRef<WebviewEl | null>(null);
  const [url, setUrl] = useState(tab.url || "");
  const [nav, setNav] = useState({ back: false, forward: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => {
      setUrl(el.getURL());
      setNav({ back: el.canGoBack(), forward: el.canGoForward() });
    };
    el.addEventListener("did-navigate", sync);
    el.addEventListener("did-navigate-in-page", sync);
    return () => {
      el.removeEventListener("did-navigate", sync);
      el.removeEventListener("did-navigate-in-page", sync);
    };
  }, []);

  const btn = "p-1 rounded transition-colors disabled:opacity-30 disabled:cursor-default cursor-pointer hover:bg-[var(--theme-bg-hover)]";

  return (
    <div
      className="absolute inset-0 flex flex-col"
      style={{ visibility: visible ? "visible" : "hidden", background: "var(--theme-bg)" }}
    >
      <div
        className="flex items-center gap-1 px-2 py-1 flex-shrink-0"
        style={{ borderBottom: "1px solid var(--theme-border)", color: "var(--theme-fg-muted)" }}
      >
        <button className={btn} disabled={!nav.back} onClick={() => ref.current?.goBack()} title="Back">
          <ArrowLeft size={13} />
        </button>
        <button className={btn} disabled={!nav.forward} onClick={() => ref.current?.goForward()} title="Forward">
          <ArrowRight size={13} />
        </button>
        <button className={btn} onClick={() => ref.current?.reload()} title="Reload">
          <ArrowClockwise size={13} />
        </button>
        <span className="text-xs truncate ml-1" style={{ color: "var(--theme-fg-faint)" }} title={url}>
          {url}
        </span>
      </div>
      {createElement("webview", {
        ref,
        src: tab.url,
        // Popups (GitHub's OAuth/sign-in links) are routed to the OS browser by
        // the web-contents-created handler in main.js; without this they'd be
        // dropped silently.
        allowpopups: "true",
        style: { flex: 1, width: "100%" },
      })}
    </div>
  );
}
