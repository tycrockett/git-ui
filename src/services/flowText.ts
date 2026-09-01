// How a step's text is read, shared by the card, the sidebar and the export so
// the three cannot disagree about what a fact or an anchor is. Pure string work,
// deliberately free of the store and of React: the export's check bundles this
// without dragging the editor in behind it.

// A fact leads with the kind of thing it is -- "Loads: pending ports" -- and that
// lead is what makes a column of facts scannable, so it is drawn apart from the
// rest. Only an early colon counts: a colon deep in a sentence is punctuation.
export function splitFact(fact: string): [string, string] {
  const i = fact.indexOf(":");
  return i > 0 && i <= 14 ? [fact.slice(0, i + 1), fact.slice(i + 1).trim()] : ["", fact];
}

// The code is the source of truth, so a highlight that states a likely reason
// rather than established behaviour says so, and is drawn as the guess it is.
// Presenting inferred intent as confirmed is the failure this exists to prevent.
const INFERRED = /^likely(\s+purpose)?\s*:\s*/i;

export function splitInferred(text: string): [boolean, string] {
  const rest = text.replace(INFERRED, "");
  return rest === text ? [false, text] : [true, rest];
}

// What the card shows of each list. Nothing is dropped from the step -- the
// sidebar and the export show the lot -- but a card that scrolls past these stops
// being scannable in the few seconds it gets, which is the only job it has.
// Basenames only for files: a 220px card cannot hold a path.
export const MAX_NODE_TAGS = 3;
export const MAX_NODE_HIGHLIGHTS = 2;
export const MAX_NODE_ANCHORS = 2;
export const MAX_NODE_FILES = 4;

// How many items the card is holding back. One number rather than four
// comparisons, so a card can ask whether it has anything to expand at all -- and
// so "show less" can never appear on a card that capped nothing.
export function hiddenCount(step: {
  tags?: string[];
  highlights?: string[];
  anchors?: string[];
  files?: string[];
}): number {
  const over = (list: string[] | undefined, cap: number) => Math.max(0, (list?.length ?? 0) - cap);
  return (
    over(step.tags, MAX_NODE_TAGS) +
    over(step.highlights, MAX_NODE_HIGHLIGHTS) +
    over(step.anchors, MAX_NODE_ANCHORS) +
    over(step.files, MAX_NODE_FILES)
  );
}

// An anchor is only openable when it names a file and a line. A bare symbol like
// submitTMobilePorts() has nowhere to go, and a link that does nothing is worse
// than plain text.
const ANCHOR_AT_LINE = /^(\S+\.[A-Za-z0-9]+):(\d+)$/;

export function anchorTarget(anchor: string): { file: string; line: number } | null {
  const hit = ANCHOR_AT_LINE.exec(anchor.trim());
  return hit ? { file: hit[1], line: Number(hit[2]) } : null;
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

// A branching summary is written as a lead line and one line per outgoing edge, so
// its line breaks are content: collapsing them turns the mapping into a run-on
// sentence. Shared so the card, the sidebar and the export break it the same way.
const BULLET = /^[-*•]\s+/;

export type ProseLine = { bullet: boolean; text: string };

export function proseLines(text: string): ProseLine[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ bullet: BULLET.test(line), text: line.replace(BULLET, "") }));
}
