import { useState } from "react";
import { getDefaultStore } from "jotai";
import { settingsAtom } from "../../stores/directoryStore";
import { focusedTerminalAtom, terminalStatusAtom, terminalsByWorkspaceAtom } from "../../stores/editorStore";
import { byRecency, dispatchToTerminals } from "../../stores/terminalSendStore";
import { trimSlash } from "../../services/ontology/normalize";
import type { InspectedElement } from "../../services/webviewInspect";

function claudeTerminal(dir: string): string | null {
  const store = getDefaultStore();
  const status = store.get(terminalStatusAtom);
  const focused = store.get(focusedTerminalAtom);
  if (focused && status[focused]?.claudePid) return focused;
  const terms = (store.get(terminalsByWorkspaceAtom)[dir] || []).filter((t) => status[t.sessionId]?.claudePid);
  return byRecency(terms, status)[0]?.sessionId ?? null;
}

export function WebNote({ el, onClose }: { el: InspectedElement; onClose: (sent: boolean) => void }) {
  const [note, setNote] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const onPaste = (e: React.ClipboardEvent) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    for (const f of files) {
      const reader = new FileReader();
      reader.onload = () => setImages((xs) => [...xs, reader.result as string]);
      reader.readAsDataURL(f);
    }
  };

  const submit = async () => {
    if (busy || (!note.trim() && !images.length)) return;
    const dir = trimSlash(getDefaultStore().get(settingsAtom).directory);
    const target = claudeTerminal(dir);
    if (!target) return setError("No claude terminal in this workspace.");
    setBusy(true);
    // ponytail: basename of the workspace, which is /q's repo name only when the workspace is the git toplevel.
    const shots = `~/.claude/queue/${dir.split("/").pop()}/shots`;
    const stamp = Date.now();
    const all = [el.image, ...images].filter((x): x is string => !!x);
    const paths: string[] = [];
    for (const [i, dataUrl] of all.entries()) {
      const ext = /^data:image\/(\w+)/.exec(dataUrl)?.[1]?.replace("jpeg", "jpg") || "png";
      const res = await window.webview.saveImage(dataUrl, `${shots}/${stamp}-${i}.${ext}`);
      if ("error" in res) {
        setBusy(false);
        return setError(`Save failed: ${res.error}`);
      }
      paths.push(res.path);
    }
    // The PTY takes \r as Enter, so a newline inside the note would submit it early.
    const text = note.trim().replace(/\s*\n\s*/g, " ");
    const line = `/q ${text} — ${el.url} \`${el.selector}\`${paths.length ? ` — images: ${paths.join(" ")}` : ""}`;
    const store = getDefaultStore();
    dispatchToTerminals(store.get, store.set, [target], line);
    onClose(true);
  };

  const send = () =>
    submit().catch((err) => {
      setBusy(false);
      setError(err?.message || String(err));
    });

  return (
    <div
      className="absolute z-10 flex flex-col gap-2 p-2 rounded text-xs shadow-lg"
      style={{
        width: 320,
        left: `max(8px, min(${el.rect.x}px, calc(100% - 328px)))`,
        top: `max(8px, min(${el.rect.y + el.rect.height + 6}px, calc(100% - 240px)))`,
        background: "var(--theme-bg)",
        border: "1px solid var(--theme-border)",
        color: "var(--theme-fg)",
      }}
    >
      <div className="truncate" style={{ color: "var(--theme-fg-muted)" }} title={el.selector}>
        {el.tag}
        {el.id ? `#${el.id}` : ""} · {el.text || el.selector}
      </div>
      <textarea
        autoFocus
        rows={4}
        value={note}
        placeholder="What should change? Paste images with ⌘V."
        className="w-full resize-none p-1 rounded outline-none bg-transparent"
        style={{ border: "1px solid var(--theme-border)" }}
        onChange={(e) => setNote(e.target.value)}
        onPaste={onPaste}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void send();
          }
          if (e.key === "Escape") onClose(false);
        }}
      />
      {images.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {images.map((src, i) => (
            <img key={i} src={src} className="h-12 rounded" style={{ border: "1px solid var(--theme-border)" }} />
          ))}
        </div>
      )}
      {error && <div style={{ color: "var(--theme-error, #e06c75)" }}>{error}</div>}
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto" style={{ color: "var(--theme-fg-faint)" }}>
          Enter · Esc
        </span>
        <button className="px-2 py-0.5 rounded cursor-pointer hover:bg-[var(--theme-bg-hover)]" onClick={() => onClose(false)}>
          Cancel
        </button>
        <button
          className="px-2 py-0.5 rounded cursor-pointer disabled:opacity-50"
          style={{ background: "var(--theme-bg-hover)" }}
          disabled={busy}
          onClick={() => void send()}
        >
          Submit
        </button>
      </div>
    </div>
  );
}
