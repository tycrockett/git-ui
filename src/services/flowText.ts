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

// An anchor is only openable when it names a file and a line. A bare symbol like
// submitTMobilePorts() has nowhere to go, and a link that does nothing is worse
// than plain text.
const ANCHOR_AT_LINE = /^(\S+\.[A-Za-z0-9]+):(\d+)$/;

export function anchorTarget(anchor: string): { file: string; line: number } | null {
  const hit = ANCHOR_AT_LINE.exec(anchor.trim());
  return hit ? { file: hit[1], line: Number(hit[2]) } : null;
}
