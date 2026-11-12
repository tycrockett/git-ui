import type { Terminal } from "@xterm/xterm";

// Terminal references for scrollback extraction during session save.
// Kept here (not in TerminalTab.tsx or editorStore.ts) to avoid circular deps.

const terminals = new Map<string, Terminal>();

/** Store a Terminal reference so serializeSession can read its buffer. */
export function registerTerminal(sessionId: string, term: Terminal) {
  terminals.set(sessionId, term);
}

/** Look up a live Terminal by session, for the shared pty:data dispatcher. */
export function getTerminal(sessionId: string) {
  return terminals.get(sessionId);
}

/** Remove the Terminal reference and any unconsumed pending scrollback. */
export function unregisterTerminal(sessionId: string) {
  terminals.delete(sessionId);
  pendingScrollback.delete(sessionId);
}

/** Read the last N non-empty lines from a terminal's normal buffer. */
export function getTerminalBuffer(sessionId: string, maxLines = 100): string[] {
  const term = terminals.get(sessionId);
  if (!term) return [];

  const buf = term.buffer.normal;
  const lines: string[] = [];

  // Walk backwards from the bottom of the buffer to collect non-empty lines
  for (let i = buf.length - 1; i >= 0 && lines.length < maxLines; i--) {
    const line = buf.getLine(i);
    if (!line) continue;
    const text = line.translateToString(true);
    if (text.trim().length === 0 && lines.length === 0) continue; // skip trailing blanks
    lines.push(text);
  }

  lines.reverse();
  return lines;
}

// Whitespace and box-drawing borders: a TUI re-wraps, indents and frames what it echoes.
const NOISE = /[\s\u2500-\u257f]+/g;

/**
 * Scroll the terminal to the latest place `text` was printed and flash it selected.
 * Rows are compared with whitespace and borders stripped, so a prompt the agent wrapped
 * across lines still matches. False when the scrollback no longer holds it.
 */
export function revealText(sessionId: string, text: string): boolean {
  const term = terminals.get(sessionId);
  const full = text.replace(NOISE, "");
  if (!term || !full) return false;
  const buf = term.buffer.active;
  let flat = "";
  const rowStart: number[] = [];
  for (let y = 0; y < buf.length; y++) {
    rowStart.push(flat.length);
    flat += buf.getLine(y)?.translateToString(true).replace(NOISE, "") ?? "";
  }
  // The whole opening first; a short head survives an agent eliding the rest (pasted text, long prompts).
  for (const needle of [full.slice(0, 80), full.slice(0, 20)]) {
    const at = flat.lastIndexOf(needle);
    if (at < 0) continue;
    const rowOf = (i: number) => {
      let lo = 0, hi = rowStart.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (rowStart[mid] <= i) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };
    const first = rowOf(at);
    const last = rowOf(at + needle.length - 1);
    // A third of the way down, clear of the card floating over the top rows.
    term.scrollToLine(Math.max(0, first - Math.floor(term.rows / 3)));
    term.selectLines(first, last);
    term.focus();
    // Cleared again so Ctrl+C goes back to interrupting rather than copying; a selection
    // the user made in the meantime is theirs and stays.
    const ours = term.getSelection();
    setTimeout(() => {
      if (term.getSelection() === ours) term.clearSelection();
    }, 1500);
    return true;
  }
  return false;
}

/**
 * Holds restored scrollback content keyed by sessionId.
 * Populated by loadSessionAtom, consumed once by TerminalTab on mount.
 */
export const pendingScrollback = new Map<string, string>();

// Spawned into a background workspace: output printed before the tab mounts was never rendered.
export const replayOnMount = new Set<string>();
