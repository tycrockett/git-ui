import { createElement, useEffect, useRef, useState } from "react";
import { useSetAtom } from "jotai";
import { ArrowLeft, ArrowRight, ArrowClockwise, CircleNotch, Copy, Check } from "@phosphor-icons/react";
import { updateTabUrlAtom } from "../../stores/editorStore";
import { getWebviewScroll, setWebviewScroll } from "../../services/webviewScroll";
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
  executeJavaScript: (code: string) => Promise<unknown>;
};

export function WebTab({ tab, visible }: { tab: Tab; visible: boolean }) {
  const ref = useRef<WebviewEl | null>(null);
  const [url, setUrl] = useState(tab.url || "");
  const [nav, setNav] = useState({ back: false, forward: false });
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const setTabUrl = useSetAtom(updateTabUrlAtom);
  // Read once — rebinding src on every url change would fight the guest's own
  // navigation and loop.
  const initialUrl = useRef(tab.url || "");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.src = initialUrl.current;

    const sync = () => {
      const current = el.getURL();
      setUrl(current);
      setNav({ back: el.canGoBack(), forward: el.canGoForward() });
      setTabUrl({ id: tab.id, url: current });
    };
    // `did-start-loading` fires for iframes and lazy fragments too — GitHub
    // triggers those forever after the page is up — while `did-finish-load` only
    // ever fires for the main frame, so pairing them strands the spinner on.
    // Raise on a real page navigation, clear on the guest's own loading flag.
    const onStart = (e: Event) => {
      const nav = e as Event & { isMainFrame: boolean; isInPlace: boolean };
      if (nav.isMainFrame && !nav.isInPlace) setLoading(true);
    };

    // Restore where we left off before the guest was destroyed (workspace switch,
    // restart). The wait loop is because did-stop-loading fires before lazy
    // content settles, and scrollTo on a short document clamps to its bottom.
    let pending = getWebviewScroll(tab.id) ?? null;
    let holdSampler = pending !== null;
    const onStop = () => {
      setLoading(false);
      if (pending === null) return;
      const y = pending;
      pending = null;
      el.executeJavaScript(
        `(()=>{let n=0;const t=setInterval(()=>{if(document.documentElement.scrollHeight-innerHeight>=${y}-2||++n>10){clearInterval(t);scrollTo({top:${y},behavior:"smooth"})}},100)})()`
      ).catch(() => {});
      // Smooth lands late — the sampler would otherwise record a mid-animation offset.
      setTimeout(() => {
        holdSampler = false;
      }, 2500);
    };

    // ponytail: sampled rather than pushed — the guest can't message the host
    // without its own preload script. Add one if 1.5s of lost scrolling matters.
    const sampler = setInterval(() => {
      if (pending !== null || holdSampler) return; // fresh/animating page reads low — don't clobber
      el.executeJavaScript("scrollY")
        .then((y) => {
          if (typeof y === "number") setWebviewScroll(tab.id, y);
        })
        .catch(() => {});
    }, 1500);

    el.addEventListener("did-navigate", sync);
    el.addEventListener("did-navigate-in-page", sync);
    el.addEventListener("did-start-navigation", onStart);
    el.addEventListener("did-stop-loading", onStop);
    return () => {
      clearInterval(sampler);
      el.removeEventListener("did-navigate", sync);
      el.removeEventListener("did-navigate-in-page", sync);
      el.removeEventListener("did-start-navigation", onStart);
      el.removeEventListener("did-stop-loading", onStop);
    };
  }, [tab.id, setTabUrl]);

  const btn = "p-1 rounded transition-colors disabled:opacity-30 disabled:cursor-default cursor-pointer hover:bg-[var(--theme-bg-hover)]";

  return (
    <div
      className="absolute inset-0 flex flex-col"
      style={{ visibility: visible ? "visible" : "hidden", background: "var(--theme-bg)" }}
    >
      <div
        data-hint-group="web"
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
            <CircleNotch size={20} className="animate-spin" style={{ color: "var(--theme-fg-faint)" }} />
          </div>
        )}
      </div>
    </div>
  );
}
