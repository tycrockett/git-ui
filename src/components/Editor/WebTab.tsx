import { createElement, useEffect, useRef, useState } from "react";
import { useSetAtom } from "jotai";
import { ArrowLeft, ArrowRight, ArrowClockwise, CircleNotch, Copy, Check } from "@phosphor-icons/react";
import { updateTabUrlAtom } from "../../stores/editorStore";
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
  capturePage: () => Promise<{ toDataURL: () => string }>;
};

// A workspace switch unmounts the tab, which destroys the guest process — there
// is no way to keep it alive short of a floating render layer. Showing the last
// frame while the fresh guest loads costs a few KB and hides the blank flash.
const snapshots = new Map<string, string>();

export function WebTab({ tab, visible }: { tab: Tab; visible: boolean }) {
  const ref = useRef<WebviewEl | null>(null);
  const [url, setUrl] = useState(tab.url || "");
  const [nav, setNav] = useState({ back: false, forward: false });
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [snapshot] = useState(() => snapshots.get(tab.id) || null);
  const setTabUrl = useSetAtom(updateTabUrlAtom);
  // Read once — rebinding src on every url change would fight the guest's own
  // navigation and loop.
  const initialUrl = useRef(tab.url || "");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.src = initialUrl.current;

    // capturePage throws synchronously if the guest isn't attached and dom-ready
    // — including on StrictMode's immediate remount, where an uncaught throw in
    // this cleanup would take the whole React tree down with it.
    let ready = false;
    let captureTimer: ReturnType<typeof setTimeout> | null = null;
    const onReady = () => {
      ready = true;
    };
    const capture = () => {
      if (!ready) return;
      try {
        el.capturePage()
          .then((img) => snapshots.set(tab.id, img.toDataURL()))
          .catch(() => {});
      } catch {
        // guest already torn down
      }
    };

    const sync = () => {
      try {
        const current = el.getURL();
        setUrl(current);
        setNav({ back: el.canGoBack(), forward: el.canGoForward() });
        setTabUrl({ id: tab.id, url: current });
      } catch {
        // guest gone mid-event
      }
    };
    const onStart = () => setLoading(true);
    const onStop = () => {
      setLoading(false);
      // A beat after load so the capture catches painted content, not a white frame.
      captureTimer = setTimeout(capture, 500);
    };

    el.addEventListener("dom-ready", onReady);
    el.addEventListener("did-navigate", sync);
    el.addEventListener("did-navigate-in-page", sync);
    el.addEventListener("did-start-loading", onStart);
    el.addEventListener("did-finish-load", onStop);
    el.addEventListener("did-fail-load", onStop);
    return () => {
      if (captureTimer) clearTimeout(captureTimer);
      capture();
      el.removeEventListener("dom-ready", onReady);
      el.removeEventListener("did-navigate", sync);
      el.removeEventListener("did-navigate-in-page", sync);
      el.removeEventListener("did-start-loading", onStart);
      el.removeEventListener("did-finish-load", onStop);
      el.removeEventListener("did-fail-load", onStop);
    };
  }, [tab.id, setTabUrl]);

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
        <span className="text-xs truncate ml-1 flex-1" style={{ color: "var(--theme-fg-faint)" }} title={url}>
          {url}
        </span>
        <button
          className={btn}
          onClick={() => {
            navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          title="Copy URL"
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </div>
      <div className="flex-1 relative">
        {createElement("webview", {
          ref,
          // Popups (GitHub's OAuth/sign-in links) are routed to the OS browser by
          // the web-contents-created handler in main.js; without this they'd be
          // dropped silently.
          allowpopups: "true",
          style: { position: "absolute", inset: 0, width: "100%", height: "100%" },
        })}
        {loading && (
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
            style={{ background: "var(--theme-bg)" }}
          >
            {snapshot && (
              <img
                src={snapshot}
                alt=""
                className="absolute inset-0 w-full h-full object-cover object-top"
                style={{ opacity: 0.4 }}
              />
            )}
            <CircleNotch size={20} className="animate-spin" style={{ color: "var(--theme-fg-faint)" }} />
          </div>
        )}
      </div>
    </div>
  );
}
