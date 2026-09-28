// Ordered by finger reach: home row, then top, then bottom.
const CHARS = "ASDFGHJKLQWERTYUIOPZXCVBNM";

// A location's first letter never changes, so labels become muscle memory.
export const GROUP_PREFIXES: Record<string, string> = {
  "editor-view": "J",
  "editor-tabs": "F",
  "editor-column": "D",
  "file-tree": "E",
  search: "S",
  changes: "G",
  workspaces: "A",
  palette: "R",
  "sidebar-chrome": "K",
  "sidebar-footer": "L",
  overlay: "H",
  "row-controls": "X",
  web: "W",
  graph: "M",
  bolt: "C",
  "bolt-node": "V",
  "bolt-card": "N",
  debug: "B",
  settings: "P",
  bookmarks: "O",
  "bookmark-open": "I",
  "bookmark-tab": "T",
  "bookmark-nav": "U",
};

export const FALLBACK_PREFIX = "Y";
export const BANNED_PREFIXES = ["Q", "Z"];

// Group headers are an ordered list, so their hints are the ordinals, not letters.
const GROUP_ALPHABETS: Record<string, string> = { "workspace-group": "123456789" };

// `skip` drops characters a caller cannot use -- bare labels sharing a pass with
// prefixed groups must not start with one of those prefixes.
export function generateLabels(count: number, skip: string[] = [], alphabet = CHARS): string[] {
  if (count <= 0) return [];
  const chars = [...alphabet].filter((c) => !skip.includes(c));

  // Uniform-length labels keep the set prefix-free, which matters because
  // matching is done with startsWith. Grow the length until it fits count.
  let length = 1;
  while (Math.pow(chars.length, length) < count) {
    length++;
  }

  const labels: string[] = [];
  const build = (prefix: string, depth: number) => {
    if (labels.length >= count) return;
    if (depth === 0) {
      labels.push(prefix);
      return;
    }
    for (const c of chars) {
      build(prefix + c, depth - 1);
      if (labels.length >= count) return;
    }
  };
  build("", length);
  return labels;
}

export function labelsForGroup(group: string, count: number): string[] {
  const alphabet = GROUP_ALPHABETS[group];
  if (alphabet) return generateLabels(count, [], alphabet);
  const prefix = GROUP_PREFIXES[group] || FALLBACK_PREFIX;
  return generateLabels(count).map((suffix) => prefix + suffix);
}
