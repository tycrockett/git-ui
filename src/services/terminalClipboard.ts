import type { Terminal } from "@xterm/xterm";

export function attachClipboardKeys(term: Terminal, write: (text: string) => void) {
  const copy = () => {
    const sel = term.getSelection();
    if (sel) navigator.clipboard.writeText(sel).catch(() => {});
  };
  const paste = () => {
    navigator.clipboard.readText().then(write).catch(() => {});
  };

  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== "keydown" || !e.ctrlKey || e.altKey || e.metaKey) return true;
    const key = e.key.toLowerCase();
    if (e.shiftKey && key === "c") { e.preventDefault(); copy(); return false; }
    if (e.shiftKey && key === "v") { e.preventDefault(); paste(); return false; }
    if (!e.shiftKey && key === "c" && term.hasSelection()) { e.preventDefault(); copy(); return false; }
    return true;
  });
}
