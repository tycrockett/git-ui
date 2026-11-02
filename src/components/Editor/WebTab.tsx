import { createElement, useEffect, useRef, useState } from "react";
import { getDefaultStore, useAtomValue, useSetAtom } from "jotai";
import { ArrowLeft, ArrowRight, ArrowClockwise, CircleNotch, Camera, Copy, Check, Robot, Crosshair } from "@phosphor-icons/react";
import { updateTabUrlAtom } from "../../stores/editorStore";
import { settingsAtom } from "../../stores/directoryStore";
import { getWebviewScroll, setWebviewScroll } from "../../services/webviewScroll";
import { setInspected, type InspectedElement } from "../../services/webviewInspect";
import { clearActiveWebview, setActiveWebview, setArmed } from "../../services/webviewRegistry";
import { overlayAtom, clearShapes, type Shape } from "../../services/webviewOverlay";
import { trimSlash } from "../../services/ontology/normalize";
import { toUrl } from "../../utils";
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
  getWebContentsId: () => number;
};

export function WebTab({ tab, visible, groupActive }: { tab: Tab; visible: boolean; groupActive: boolean }) {
  const ref = useRef<WebviewEl | null>(null);
  const barRef = useRef<HTMLInputElement | null>(null);
  const [url, setUrl] = useState(tab.url || "");
  const [nav, setNav] = useState({ back: false, forward: false });
  const [loading, setLoading] = useState(Boolean(tab.url));
  const [copied, setCopied] = useState(false);
  const [shot, setShot] = useState(false);
  const [sent, setSent] = useState(false);
  const [armed, setArmedState] = useState(false);
  const [scroll, setScroll] = useState({ x: 0, y: 0 });
  const shapes = useAtomValue(overlayAtom)[tab.id];
  const setTabUrl = useSetAtom(updateTabUrlAtom);
  // Read once — rebinding src on every url change would fight the guest's own
  // navigation and loop.
  const initialUrl = useRef(tab.url || "");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // A blank tab has nothing to load — src="" would strand the guest, and the
    // URL bar takes focus instead. 50ms because App.tsx refocuses the command
    // input in a finally after the command resolves.
    if (initialUrl.current) el.src = initialUrl.current;
    const focusBar = initialUrl.current || !groupActive ? null : setTimeout(() => barRef.current?.focus(), 50);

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

    // Shift+click inside the guest, reported by webviewPreload.js. Cropped to the
    // element so Claude gets a picture of the thing, not the whole page.
    const onInspect = async (e: Event) => {
      const msg = e as Event & { channel: string; args: unknown[] };
      if (msg.channel === "bolt:scroll") return setScroll(msg.args[0] as { x: number; y: number });
      if (msg.channel !== "bolt:inspect") return;
      const payload = msg.args[0] as InspectedElement;
      const r = payload.rect;
      const rect = {
        x: Math.max(0, Math.floor(r.x)),
        y: Math.max(0, Math.floor(r.y)),
        width: Math.ceil(r.width),
        height: Math.ceil(r.height),
      };
      const image = rect.width && rect.height ? await window.webview.screenshot(el.getWebContentsId(), rect) : null;
      setInspected({ ...payload, image });
      setSent(true);
      setTimeout(() => setSent(false), 1500);
      // Lands in the session unprompted; getInspectedElement is the reliable path.
      // Sent straight to the bridge, not through reportSelection, whose dedupe
      // would swallow the next real editor selection.
      void window.mcp.selection({
        filePath: payload.url,
        selection: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
        text: payload.outerHTML,
        cwd: trimSlash(getDefaultStore().get(settingsAtom).directory),
      });
    };

    el.addEventListener("ipc-message", onInspect);
    const onNavigate = () => {
      clearShapes(tab.id);
      setScroll({ x: 0, y: 0 });
    };

    el.addEventListener("did-navigate", sync);
    el.addEventListener("did-navigate", onNavigate);
    el.addEventListener("did-navigate-in-page", sync);
    el.addEventListener("did-start-navigation", onStart);
    el.addEventListener("did-stop-loading", onStop);
    return () => {
      if (focusBar) clearTimeout(focusBar);
      clearInterval(sampler);
      el.removeEventListener("ipc-message", onInspect);
      el.removeEventListener("did-navigate", sync);
      el.removeEventListener("did-navigate", onNavigate);
      el.removeEventListener("did-navigate-in-page", sync);
      el.removeEventListener("did-start-navigation", onStart);
      el.removeEventListener("did-stop-loading", onStop);
    };
  }, [tab.id, setTabUrl]);

  // The `browse` MCP tool acts on whichever web tab is showing, and only writes
  // to it while that tab is armed.
  useEffect(() => {
    const el = ref.current;
    if (!visible || !el) return;
    setActiveWebview(tab.id, el);
    setArmed(tab.id, armed);
    return () => clearActiveWebview(tab.id, el);
  }, [visible, tab.id, armed]);

  const btn = "p-1 rounded transition-colors disabled:opacity-30 disabled:cursor-default cursor-pointer hover:bg-[var(--theme-bg-hover)]";

  // Deliberately bypasses the write-once initialUrl guard — this is the user
  // driving navigation, not a re-render fighting the guest.
  const go = () => {
    const el = ref.current;
    if (!el || !url.trim()) return;
    const next = toUrl(url);
    setUrl(next);
    setLoading(true);
    el.src = next;
    barRef.current?.blur();
  };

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
        {/* data-url-bar exempts this input from the capture-phase global keydown
            handler, which otherwise eats Space/Enter/Tab. */}
        <input
          ref={barRef}
          data-url-bar
          value={url}
          spellCheck={false}
          placeholder="Search or enter address"
          title={url}
          className="text-xs ml-1 flex-1 min-w-0 bg-transparent outline-none border-none"
          style={{ color: "var(--theme-fg-faint)" }}
          onChange={(e) => setUrl(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === "Enter") go();
            if (e.key === "Escape") {
              setUrl(ref.current?.getURL() || "");
              e.currentTarget.blur();
            }
          }}
        />
        {sent && <Crosshair size={13} style={{ color: "var(--theme-fg)" }} />}
        <button
          className={btn}
          onClick={() => setArmedState((a) => !a)}
          title={armed ? "Claude can drive this tab — click to disarm" : "Let Claude drive this tab"}
          style={armed ? { color: "var(--theme-fg)", background: "var(--theme-bg-hover)" } : undefined}
        >
          <Robot size={13} weight={armed ? "fill" : "regular"} />
        </button>
        <button
          className={btn}
          onClick={async () => {
            const el = ref.current;
            if (!el || !(await window.webview.capture(el.getWebContentsId()))) return;
            setShot(true);
            setTimeout(() => setShot(false), 1500);
          }}
          title="Screenshot"
        >
          {shot ? <Check size={13} /> : <Camera size={13} />}
        </button>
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
          // Set as a prop, not in the ref effect — it has to be on the element
          // before el.src is assigned or the guest loads without it.
          preload: window.webview.preloadPath || undefined,
          style: { position: "absolute", inset: 0, width: "100%", height: "100%" },
        })}
        {shapes && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none">
            <g transform={`translate(${-scroll.x} ${-scroll.y})`}>
              {shapes.map((s, i) => (
                <OverlayShape key={i} shape={s} />
              ))}
            </g>
          </svg>
        )}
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

const INK = "#f5a524";

function Note({ x, y, text, color }: { x: number; y: number; text: string; color: string }) {
  return (
    <text
      x={x}
      y={y}
      fill={color}
      stroke="#000"
      strokeWidth={3}
      paintOrder="stroke"
      style={{ font: "600 13px system-ui, sans-serif" }}
    >
      {text}
    </text>
  );
}

function OverlayShape({ shape: s }: { shape: Shape }) {
  const color = s.color || INK;
  const line = { stroke: color, strokeWidth: 3, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (s.type) {
    case "box":
      return (
        <>
          <rect x={s.x} y={s.y} width={s.width} height={s.height} rx={4} {...line} />
          {s.label && <Note x={s.x} y={s.y - 6} text={s.label} color={color} />}
        </>
      );
    case "arrow": {
      const [x1, y1] = s.from;
      const [x2, y2] = s.to;
      const a = Math.atan2(y2 - y1, x2 - x1);
      const head = [a - 0.45, a + 0.45].map((t) => `${x2 - 14 * Math.cos(t)},${y2 - 14 * Math.sin(t)}`);
      return (
        <>
          <line x1={x1} y1={y1} x2={x2} y2={y2} {...line} />
          <polygon points={`${x2},${y2} ${head.join(" ")}`} fill={color} />
          {s.label && <Note x={x1} y={y1 - 6} text={s.label} color={color} />}
        </>
      );
    }
    case "text":
      return <Note x={s.x} y={s.y} text={s.text} color={color} />;
    case "path":
      return (
        <>
          <polyline points={s.points.map((p) => p.join(",")).join(" ")} {...line} />
          {s.label && s.points[0] && <Note x={s.points[0][0]} y={s.points[0][1] - 6} text={s.label} color={color} />}
        </>
      );
  }
}
