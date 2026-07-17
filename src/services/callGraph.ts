import type { ImportGraph, ExportedSymbol } from "./importGraph";
import type { VizGraph, VizNode, VizEdge } from "./vizGraph";

const COMPONENT_EXTS = new Set(["tsx", "jsx", "vue", "svelte"]);

// A React/JSX component export: PascalCase function or variable in a JSX-capable file.
export function isComponentSymbol(sym: ExportedSymbol, extension: string): boolean {
  if (!COMPONENT_EXTS.has(extension)) return false;
  if (sym.kind !== "function" && sym.kind !== "variable") return false;
  return /^[A-Z]/.test(sym.name);
}

function basename(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? p : p.slice(i + 1);
}

// Files → nodes, imports → edges (arrow points from a file to the file it imports).
export function importGraphToVizGraph(ig: ImportGraph): VizGraph {
  const nodes = new Map<string, VizNode>();
  const adjacency = new Map<string, { outgoing: string[]; incoming: string[] }>();

  for (const [id, n] of ig.nodes) {
    const hasComponent = n.exports.some((s) => isComponentSymbol(s, n.extension));
    nodes.set(id, {
      id,
      type: hasComponent ? "component" : n.extension || "file",
      label: basename(id),
      description: id,
      details: {
        exports: n.exports.length,
        status: n.gitStatus,
      },
    });
    const iadj = ig.adjacency.get(id);
    adjacency.set(id, {
      outgoing: iadj ? [...iadj.imports] : [],
      incoming: iadj ? [...iadj.importedBy] : [],
    });
  }

  const edges: VizEdge[] = [];
  for (const [id, adj] of adjacency) {
    for (const target of adj.outgoing) {
      if (nodes.has(target)) edges.push({ source: id, target });
    }
  }

  return { nodes, edges, adjacency };
}

// ---- Claude-assisted search --------------------------------------

export type ClaudeResult = { fileId: string; symbols: string[] };

// A compact `path | symbol1, symbol2` index Claude selects from.
export function buildClaudeIndex(ig: ImportGraph): string {
  const lines: string[] = [];
  for (const [id, n] of ig.nodes) {
    const syms = n.exports.map((e) => e.name).join(", ");
    lines.push(syms ? `${id} | ${syms}` : id);
  }
  return lines.join("\n");
}

// `claude -p --output-format json` prints a JSON envelope; the answer is in
// `.result`. Fall back to the raw text if it isn't JSON.
export function extractClaudeResultText(stdout: string): string {
  const s = (stdout || "").trim();
  if (!s) return "";
  try {
    const obj = JSON.parse(s);
    if (obj && typeof obj.result === "string") return obj.result;
  } catch {
    // not JSON — treat as plain text
  }
  return s;
}

function resolveFileId(path: string, ids: string[], exact: Set<string>): string | null {
  if (exact.has(path)) return path;
  const suffix = ids.filter((id) => id.endsWith("/" + path));
  if (suffix.length > 0) return suffix[0];
  const base = basename(path);
  const byBase = ids.filter((id) => basename(id) === base);
  return byBase.length > 0 ? byBase[0] : null;
}

// Parse Claude's line output into results, matching paths to real graph node
// ids and dropping any symbol Claude invented that the file doesn't export.
export function parseClaudeResponse(text: string, ig: ImportGraph): ClaudeResult[] {
  const ids = [...ig.nodes.keys()];
  const exact = new Set(ids);
  const results: ClaudeResult[] = [];
  const seen = new Set<string>();

  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^[-*]\s*/, "");
    if (!line || line.startsWith("```") || line.startsWith("#")) continue;

    const bar = line.indexOf("|");
    const pathPart = (bar === -1 ? line : line.slice(0, bar)).trim();
    const symPart = bar === -1 ? "" : line.slice(bar + 1);
    if (!pathPart) continue;

    const id = resolveFileId(pathPart, ids, exact);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const realExports = ig.nodes.get(id)?.exports ?? [];
    const symbols: string[] = [];
    for (const s of symPart.split(",")) {
      const name = s.trim();
      if (!name) continue;
      const match = realExports.find((e) => e.name.toLowerCase() === name.toLowerCase());
      if (match && !symbols.includes(match.name)) symbols.push(match.name);
    }
    results.push({ fileId: id, symbols });
  }

  return results;
}
