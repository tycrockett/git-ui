import type { CodeReference } from "../ontology/types";

export const SCHEMA_VERSION = 1;
export const MAX_REVISIONS = 20;

export type BoardMeta = { id: string; name: string; updatedAt: number };

export type Viewport = { scrollX: number; scrollY: number; zoom: number };

export type BoardDoc = {
  schemaVersion: number;
  elements: any[];
  viewport: Viewport | null;
  files: Record<string, any>;
};

export type Revision = { ts: number; name?: string; elements: any[] };

export type ShapeSemantics = {
  kind?: string;
  interpretation?: string;
  confidence?: number;
  relatedIds?: string[];
  codeRefs?: CodeReference[];
  notes?: string;
};

export type Decision = {
  chosen?: string;
  alternatives?: string[];
  reasons?: string[];
  limitations?: string[];
  files?: string[];
  status?: string;
};

export type Semantics = {
  schemaVersion: number;
  shapes: Record<string, ShapeSemantics>;
  decisions: Record<string, Decision>;
};

export const emptyDoc = (): BoardDoc => ({ schemaVersion: SCHEMA_VERSION, elements: [], viewport: null, files: {} });
export const emptySemantics = (): Semantics => ({ schemaVersion: SCHEMA_VERSION, shapes: {}, decisions: {} });

function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

export const repoKey = (dir: string): string => {
  const trimmed = dir.replace(/\/+$/, "");
  const base = trimmed.split("/").pop()?.replace(/[^a-zA-Z0-9_-]+/g, "_") || "root";
  return `${base}-${fnv1a(trimmed)}`;
};

const root = (dir: string) => `whiteboards/${repoKey(dir)}`;
export const indexPath = (dir: string) => `${root(dir)}/index.json`;
export const docPath = (dir: string, id: string) => `${root(dir)}/${id}.json`;
export const semanticPath = (dir: string, id: string) => `${root(dir)}/${id}.semantic.json`;
export const revisionsPath = (dir: string, id: string) => `${root(dir)}/${id}.revs.json`;

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

export function migrateDoc(raw: unknown): BoardDoc {
  if (!isObj(raw)) return emptyDoc();
  const elements = Array.isArray(raw.elements) ? raw.elements : [];
  const files = isObj(raw.files) ? raw.files : {};
  if (!raw.schemaVersion) {
    // v0: a bare Excalidraw scene, as exported by its own Save-to-file.
    const a = isObj(raw.appState) ? raw.appState : {};
    const viewport =
      typeof a.scrollX === "number" && typeof a.scrollY === "number"
        ? { scrollX: a.scrollX, scrollY: a.scrollY, zoom: typeof a.zoom?.value === "number" ? a.zoom.value : 1 }
        : null;
    return { schemaVersion: SCHEMA_VERSION, elements, viewport, files };
  }
  const v = isObj(raw.viewport) ? raw.viewport : null;
  const viewport =
    v && typeof v.scrollX === "number" && typeof v.scrollY === "number" && typeof v.zoom === "number"
      ? { scrollX: v.scrollX, scrollY: v.scrollY, zoom: v.zoom }
      : null;
  return { schemaVersion: SCHEMA_VERSION, elements, viewport, files };
}

export function migrateSemantics(raw: unknown): Semantics {
  if (!isObj(raw)) return emptySemantics();
  return {
    schemaVersion: SCHEMA_VERSION,
    shapes: isObj(raw.shapes) ? raw.shapes : {},
    decisions: isObj(raw.decisions) ? raw.decisions : {},
  };
}

export function migrateIndex(raw: unknown): BoardMeta[] {
  const boards = isObj(raw) && Array.isArray(raw.boards) ? raw.boards : [];
  return boards.filter((b: any) => isObj(b) && typeof b.id === "string" && typeof b.name === "string");
}

// Named checkpoints never age out; only unnamed autosave revisions count toward the cap.
export function pushRevision(revs: Revision[], rev: Revision, cap = MAX_REVISIONS): Revision[] {
  const next = [...revs, rev];
  let unnamed = next.filter((r) => !r.name).length;
  return next.filter((r) => {
    if (r.name || unnamed <= cap) return true;
    unnamed--;
    return false;
  });
}

export const slugId = (name: string): string =>
  `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "board"}-${Date.now().toString(36)}`;

const CODE_LINK = "bolt-code:";

export const codeLink = (ref: CodeReference): string => `${CODE_LINK}${encodeURI(ref.path)}${ref.line ? `#L${ref.line}` : ""}`;

export function parseCodeLink(link: string | null | undefined): CodeReference | null {
  if (!link?.startsWith(CODE_LINK)) return null;
  const m = link.slice(CODE_LINK.length).match(/^(.+?)(?:#L(\d+))?$/);
  if (!m) return null;
  return m[2] ? { path: decodeURIComponent(m[1]), line: Number(m[2]) } : { path: decodeURIComponent(m[1]) };
}
