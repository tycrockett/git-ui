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

/**
 * Holds restored scrollback content keyed by sessionId.
 * Populated by loadSessionAtom, consumed once by TerminalTab on mount.
 */
export const pendingScrollback = new Map<string, string>();

// Spawned into a background workspace: output printed before the tab mounts was never rendered.
export const replayOnMount = new Set<string>();
