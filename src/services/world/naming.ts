import type { Component } from "../ontology/types";

// What a structure is called on the map, and what it is called in the code. The map
// answers "what is this"; the inspector answers "what is its exact identity". The
// canonical name is never changed -- these are derived for the renderer alone.

export type Naming = {
  // 1-4 words. The strongest label on the tile.
  display: string;
  // The short form of the identifier, or null when it would only repeat the display
  // name. Quieter, truncated hard, dropped first when room runs out.
  technical: string | null;
  // Exactly what the ontology and the code call it. Hover, selection and the inspector.
  canonical: string;
};

const STOP_WORDS = new Set(["to", "from", "for", "the", "a", "an", "of", "and", "by", "with", "on", "in"]);

// Tokens that are already how the word is written, and would read as a typo title-cased.
const ACRONYMS = new Set([
  "id", "api", "db", "url", "uri", "http", "https", "sql", "ui", "ux", "aws", "gcp",
  "csv", "pdf", "json", "xml", "html", "css", "jwt", "sso", "cli", "mcp", "ipc", "pid",
  "ide", "npm", "s3", "ec2", "dns", "tls", "ssl", "cdn", "orm", "crud", "acl",
]);

const HTTP_VERBS = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);

// A trailing source extension is part of a filename, not a namespace: tiers.ts is the
// Tiers file, not a thing called "ts".
const SOURCE_EXT =
  /\.(ts|tsx|js|jsx|mjs|cjs|py|rb|go|rs|dart|java|kt|kts|php|swift|c|h|cpp|cs|sql|json|ya?ml|css|scss|html|md|sh)$/i;

// A path segment that is a parameter or an id says nothing about what the thing is.
const isNoise = (segment: string) =>
  !segment || segment.startsWith(":") || /^\{.*\}$/.test(segment) || /^\d+$/.test(segment);

function words(text: string): string[] {
  return text
    .replace(/\(\s*\)\s*$/, "")
    .split(/[_\-\s]+/)
    .flatMap((part) => part.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/))
    .map((w) => w.trim())
    .filter(Boolean);
}

const titleCase = (word: string): string => {
  if (ACRONYMS.has(word.toLowerCase())) return word.toUpperCase();
  // Already written the way it is meant to be read: EZLynx, canopyID, HTTPClient.
  if (/[A-Z]/.test(word.slice(1)) || (word.length > 1 && word === word.toUpperCase())) return word;
  return word[0].toUpperCase() + word.slice(1);
};

// The part of an identifier that names the thing rather than where it lives.
function tail(canonical: string): string {
  const trimmed = canonical.trim();

  // An endpoint is a method and a path; the last couple of path segments are the noun.
  const route = /^([A-Za-z]+)\s+(\/\S*)$/.exec(trimmed);
  if (route && HTTP_VERBS.has(route[1].toLowerCase())) {
    const segments = route[2].split("/").filter((s) => !isNoise(s));
    return segments.slice(-2).join(" ") || route[1];
  }

  const path = trimmed.replace(/\(\s*\)\s*$/, "");
  const file = path.split("/").pop() ?? path;
  const stem = file.replace(SOURCE_EXT, "");
  const parts = (stem || file).split(/::|\./).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function displayName(canonical: string): string {
  let tokens = words(tail(canonical)).map(titleCase);
  if (!tokens.length) return canonical;

  // `updateOrCreatePull` is one decision, not three: it reads as Update/Create Pull.
  const joined: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === "Or" && joined.length && i + 1 < tokens.length) {
      joined[joined.length - 1] = `${joined[joined.length - 1]}/${tokens[++i]}`;
      continue;
    }
    joined.push(tokens[i]);
  }
  tokens = joined;

  // Over budget: drop the connective words first, and only then the middle.
  if (tokens.length > 4) {
    const trimmed = tokens.filter((t) => !STOP_WORDS.has(t.toLowerCase()));
    if (trimmed.length >= 1 && trimmed.length <= 4) tokens = trimmed;
    else if (trimmed.length > 4) tokens = [trimmed[0], ...trimmed.slice(-3)];
  }

  return tokens.join(" ");
}

function shortTechnical(canonical: string, isFunction: boolean): string {
  const name = tail(canonical).replace(/\(\s*\)\s*$/, "");
  return isFunction ? `${name}()` : name;
}

export function naming(component: Pick<Component, "name" | "type" | "codeReferences">): Naming {
  // The code reference's symbol is the exact identity when there is one; the ontology
  // name is what this means in the project, and that is what the map is derived from.
  const symbol = component.codeReferences.find((ref) => ref.symbol)?.symbol;
  const canonical = symbol ?? component.name;
  const display = displayName(component.name);
  const technical = shortTechnical(canonical, component.type === "function");
  return {
    display,
    technical: technical.toLowerCase() === display.toLowerCase() ? null : technical,
    canonical,
  };
}

// A label may never spill past the parcel it belongs to. When it will not fit, it is
// cut here rather than left to run across a neighbouring tile.
export function clip(text: string, max: number): string {
  if (max <= 1) return "";
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1)).trimEnd()}\u2026`;
}

// A name written across the parcel its own object stands on. Broken on spaces so the
// words stay whole, and never more lines than the ground can hold -- what will not fit
// is cut rather than spilled onto a neighbour.
export function wrap(text: string, perLine: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= perLine) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    if (lines.length === maxLines) return lines;
    line = word.length > perLine ? clip(word, perLine) : word;
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}
