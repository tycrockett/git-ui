// How a card's prose is read, shared by the node, the container and the sidebar so
// the three cannot disagree. Pure string work, free of the store and of React.

// A code reference is only openable when it names a line. A bare symbol has
// nowhere to go, and a link that does nothing is worse than plain text.
export function refLine(ref: { path: string; line?: number }): number | undefined {
  return typeof ref.line === "number" && ref.line > 0 ? ref.line : undefined;
}

// What a card shows of a list. Nothing is dropped from the model -- the sidebar
// shows the lot -- but a card that scrolls past this stops being scannable, which
// is the only job it has.
export const MAX_CARD_REFS = 3;
export const MAX_CARD_PORTS = 4;

export function hiddenCount(list: unknown[] | undefined, cap: number): number {
  return Math.max(0, (list?.length ?? 0) - cap);
}

// A landmark says one thing about itself. The rest of the description is what the
// sidebar is for.
export function firstSentence(text: string | undefined): string {
  const line = (text ?? "").split("\n")[0]?.trim() ?? "";
  const stop = line.search(/[.;](\s|$)/);
  return stop === -1 ? line : line.slice(0, stop);
}

// Identifiers, filenames and anchors are what a reader hunts for inside a
// sentence, so they are drawn as code rather than left to blend into the prose.
// Order matters: a path is matched before the camelCase name sitting inside it.
const CODE_TOKEN =
  /(`[^`]+`|[\w~<>][\w./~<>-]*\.[A-Za-z][A-Za-z0-9]{1,4}(?::\d+)?|[A-Za-z_$][\w$]*\(\)|[a-z][a-z0-9$]*(?:[A-Z][A-Za-z0-9$]*)+|[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+|\b[a-z]+\/[a-z]+\b)/;

export type ProseSegment = { text: string; code: boolean };

export function codeSegments(text: string): ProseSegment[] {
  const out: ProseSegment[] = [];
  text.split(CODE_TOKEN).forEach((part, i) => {
    if (!part) return;
    const code = i % 2 === 1;
    out.push({ text: code && part.startsWith("`") ? part.slice(1, -1) : part, code });
  });
  return out;
}

// A mapping is written as a lead line and one line per case, so its line breaks are
// content: collapsing them turns the mapping into a run-on sentence.
const BULLET = /^[-*•]\s+/;

export type ProseLine = { bullet: boolean; text: string };

export function proseLines(text: string): ProseLine[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ bullet: BULLET.test(line), text: line.replace(BULLET, "") }));
}

const HTTP_ROUTE = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*)$/;

export function looksLikeCode(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  // A route is the one identifier allowed to contain a space.
  if (/\s/.test(trimmed)) return HTTP_ROUTE.test(trimmed);
  return /[./]/.test(trimmed) || trimmed.includes("::") || /_/.test(trimmed) || /[a-z][A-Z]/.test(trimmed);
}

const titleCase = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

// The readable half of an identifier: the last thing it names, spelled out.
export function humanise(identifier: string): string {
  let rest = identifier.trim();

  const route = rest.match(HTTP_ROUTE);
  if (route) {
    // The whole path is noise; the tail is what the endpoint is about.
    const segments = route[2].split("/").filter(Boolean);
    rest = segments.slice(-2).join(" ");
  } else if (rest.startsWith("/")) {
    rest = rest.split("/").filter(Boolean).slice(-2).join(" ");
  } else if (rest.includes(".")) {
    // insurance.canopy_pull_event is a table in a schema; the schema is not the name.
    rest = rest.split(".").filter(Boolean).pop() ?? rest;
  }

  const words = rest
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_\-/]+/)
    .filter(Boolean);
  return words.length ? words.map(titleCase).join(" ") : identifier;
}

export type NodeText = { title: string; identity: string | null; purpose: string | null };

export function nodeText(component: {
  name: string;
  description?: string;
  metadata?: Record<string, string>;
  codeReferences?: Array<{ path: string; line?: number; symbol?: string }>;
}): NodeText {
  const name = component.name.trim();
  const nameIsCode = looksLikeCode(name);
  const refs = component.codeReferences ?? [];
  const first = refs[0];

  const identity =
    component.metadata?.identifier ||
    // The model chose this name; if it is already an identifier it is the truest one.
    (nameIsCode ? name : null) ||
    refs.find((r) => r.symbol)?.symbol ||
    (first ? `${first.path.split("/").pop()}${first.line ? `:${first.line}` : ""}` : null);

  return {
    title: nameIsCode ? humanise(name) : name,
    // Never say the same thing twice on two lines.
    identity: identity && identity !== (nameIsCode ? humanise(name) : name) ? identity : null,
    purpose: component.description?.trim() || null,
  };
}
