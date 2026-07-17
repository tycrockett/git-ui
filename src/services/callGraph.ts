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
