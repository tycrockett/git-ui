export type GitFileStatus = "unmodified" | "modified" | "added" | "deleted" | "untracked" | "renamed";

function pathDirname(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? "." : p.slice(0, i);
}

function pathJoin(...parts: string[]): string {
  return parts.join("/").replace(/\/+/g, "/");
}

function pathNormalize(p: string): string {
  const parts = p.split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "." || part === "") continue;
    if (part === ".." && out.length > 0 && out[out.length - 1] !== "..") {
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join("/");
}

export type ExportedSymbol = {
  name: string;
  kind: "function" | "class" | "type" | "interface" | "variable" | "other";
  line: number;
};

export type ImportedSymbol = {
  name: string;
  fromFile: string;
  isDefault: boolean;
};

export type ImportGraphNode = {
  filePath: string;
  absolutePath: string;
  extension: string;
  gitStatus: GitFileStatus;
  exports: ExportedSymbol[];
  imports: ImportedSymbol[];
};

export type ImportGraphEdge = {
  source: string;
  target: string;
};

export type ImportGraph = {
  nodes: Map<string, ImportGraphNode>;
  edges: ImportGraphEdge[];
  adjacency: Map<string, { imports: string[]; importedBy: string[] }>;
};

const CODE_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs",
  "py", "go", "rs", "rb", "java", "c", "cpp", "h", "hpp",
  "vue", "svelte", "dart", "kt", "swift", "cs",
]);

function getExtension(filePath: string): string {
  const dot = filePath.lastIndexOf(".");
  return dot === -1 ? "" : filePath.slice(dot + 1).toLowerCase();
}

function getLanguage(ext: string): string {
  switch (ext) {
    case "ts": case "tsx": return "typescript";
    case "js": case "jsx": case "mjs": case "cjs": return "javascript";
    case "py": return "python";
    case "go": return "go";
    case "rs": return "rust";
    case "rb": return "ruby";
    case "java": return "java";
    case "c": case "h": return "c";
    case "cpp": case "hpp": return "cpp";
    case "vue": return "vue";
    case "svelte": return "svelte";
    case "dart": return "dart";
    default: return "unknown";
  }
}

type RawImport = {
  specifier: string;
  names: { name: string; isDefault: boolean }[];
};

function parseImports(content: string, language: string): RawImport[] {
  const results: RawImport[] = [];

  if (language === "typescript" || language === "javascript" || language === "vue" || language === "svelte") {
    const importRe = /import\s+(?:type\s+)?(?:(\{[^}]*\})|(\w+)(?:\s*,\s*(\{[^}]*\}))?|(\*\s+as\s+\w+))\s+from\s+['"]([^'"]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = importRe.exec(content)) !== null) {
      const specifier = m[5];
      const names: { name: string; isDefault: boolean }[] = [];
      if (m[2]) names.push({ name: m[2], isDefault: true });
      const braces = m[1] || m[3] || "";
      if (braces) {
        const inner = braces.replace(/[{}]/g, "");
        for (const part of inner.split(",")) {
          const name = part.replace(/\s+as\s+\w+/, "").trim();
          if (name) names.push({ name, isDefault: false });
        }
      }
      if (m[4]) names.push({ name: m[4].replace(/\*\s+as\s+/, "").trim(), isDefault: false });
      results.push({ specifier, names });
    }

    const sideEffectRe = /import\s+['"]([^'"]+)['"]/g;
    while ((m = sideEffectRe.exec(content)) !== null) {
      if (!results.some(r => r.specifier === m![1])) {
        results.push({ specifier: m[1], names: [] });
      }
    }

    const requireRe = /(?:const|let|var)\s+(?:(\{[^}]*\})|(\w+))\s*=\s*require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    while ((m = requireRe.exec(content)) !== null) {
      const specifier = m[3];
      const names: { name: string; isDefault: boolean }[] = [];
      if (m[2]) names.push({ name: m[2], isDefault: true });
      if (m[1]) {
        const inner = m[1].replace(/[{}]/g, "");
        for (const part of inner.split(",")) {
          const name = part.replace(/\s+as\s+\w+/, "").trim();
          if (name) names.push({ name, isDefault: false });
        }
      }
      results.push({ specifier, names });
    }

    const reExportRe = /export\s+(?:type\s+)?(?:\{[^}]*\}|\*)\s+from\s+['"]([^'"]+)['"]/g;
    while ((m = reExportRe.exec(content)) !== null) {
      results.push({ specifier: m[1], names: [] });
    }
  } else if (language === "dart") {
    // import 'relative/path.dart'; or import 'relative/path.dart' show Foo, Bar;
    const dartImportRe = /import\s+['"]([^'"]+)['"]\s*(?:(?:show|hide)\s+([^;]+))?/g;
    let m: RegExpExecArray | null;
    while ((m = dartImportRe.exec(content)) !== null) {
      const specifier = m[1];
      const names: { name: string; isDefault: boolean }[] = [];
      if (m[2]) {
        for (const part of m[2].split(",")) {
          const name = part.trim();
          if (name) names.push({ name, isDefault: false });
        }
      }
      results.push({ specifier, names });
    }

    // export 'path.dart'; or export 'path.dart' show Foo;
    const dartExportRe = /export\s+['"]([^'"]+)['"]/g;
    while ((m = dartExportRe.exec(content)) !== null) {
      results.push({ specifier: m[1], names: [] });
    }

    // part 'path.dart';
    const partRe = /part\s+['"]([^'"]+)['"]/g;
    while ((m = partRe.exec(content)) !== null) {
      if (!m[0].startsWith("part of")) {
        results.push({ specifier: m[1], names: [] });
      }
    }
  } else if (language === "python") {
    const fromImportRe = /from\s+(\.+\w[\w.]*|\w[\w.]*)\s+import\s+([^;\n]+)/g;
    let m: RegExpExecArray | null;
    while ((m = fromImportRe.exec(content)) !== null) {
      const specifier = m[1];
      const names = m[2].split(",").map(n => ({
        name: n.replace(/\s+as\s+\w+/, "").trim(),
        isDefault: false,
      })).filter(n => n.name);
      results.push({ specifier, names });
    }
  }

  return results;
}

function parseExports(content: string, language: string): ExportedSymbol[] {
  const exports: ExportedSymbol[] = [];
  const lines = content.split("\n");

  if (language === "typescript" || language === "javascript" || language === "vue" || language === "svelte") {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      let m: RegExpMatchArray | null;

      m = line.match(/\bexport\s+(?:default\s+)?function\s+(\w+)/);
      if (m) { exports.push({ name: m[1], kind: "function", line: i + 1 }); continue; }

      m = line.match(/\bexport\s+(?:default\s+)?class\s+(\w+)/);
      if (m) { exports.push({ name: m[1], kind: "class", line: i + 1 }); continue; }

      m = line.match(/\bexport\s+(?:default\s+)?(?:const|let|var)\s+(\w+)/);
      if (m) { exports.push({ name: m[1], kind: "variable", line: i + 1 }); continue; }

      m = line.match(/\bexport\s+type\s+(\w+)/);
      if (m) { exports.push({ name: m[1], kind: "type", line: i + 1 }); continue; }

      m = line.match(/\bexport\s+interface\s+(\w+)/);
      if (m) { exports.push({ name: m[1], kind: "interface", line: i + 1 }); continue; }

      m = line.match(/\bexport\s+\{([^}]+)\}/);
      if (m) {
        for (const part of m[1].split(",")) {
          const name = part.replace(/\s+as\s+\w+/, "").trim();
          if (name) exports.push({ name, kind: "other", line: i + 1 });
        }
      }
    }
  } else if (language === "python") {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let m: RegExpMatchArray | null;

      m = line.match(/^def\s+(\w+)/);
      if (m && !m[1].startsWith("_")) { exports.push({ name: m[1], kind: "function", line: i + 1 }); continue; }

      m = line.match(/^class\s+(\w+)/);
      if (m && !m[1].startsWith("_")) { exports.push({ name: m[1], kind: "class", line: i + 1 }); continue; }
    }
  } else if (language === "dart") {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let m: RegExpMatchArray | null;

      m = line.match(/^class\s+(\w+)/);
      if (m && !m[1].startsWith("_")) { exports.push({ name: m[1], kind: "class", line: i + 1 }); continue; }

      m = line.match(/^mixin\s+(\w+)/);
      if (m && !m[1].startsWith("_")) { exports.push({ name: m[1], kind: "class", line: i + 1 }); continue; }

      m = line.match(/^enum\s+(\w+)/);
      if (m && !m[1].startsWith("_")) { exports.push({ name: m[1], kind: "type", line: i + 1 }); continue; }

      m = line.match(/^typedef\s+(\w+)/);
      if (m && !m[1].startsWith("_")) { exports.push({ name: m[1], kind: "type", line: i + 1 }); continue; }

      m = line.match(/^extension\s+(\w+)/);
      if (m && !m[1].startsWith("_")) { exports.push({ name: m[1], kind: "other", line: i + 1 }); continue; }

      m = line.match(/^(?:\w+\s+)*(\w+)\s*\([^)]*\)\s*(?:async\s*)?[{=]/);
      if (m && !m[1].startsWith("_") && !["if", "for", "while", "switch", "catch"].includes(m[1])) {
        exports.push({ name: m[1], kind: "function", line: i + 1 }); continue;
      }
    }
  } else if (language === "go") {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let m: RegExpMatchArray | null;

      m = line.match(/^func\s+(\w+)/);
      if (m && m[1][0] === m[1][0].toUpperCase()) { exports.push({ name: m[1], kind: "function", line: i + 1 }); continue; }

      m = line.match(/^type\s+(\w+)/);
      if (m && m[1][0] === m[1][0].toUpperCase()) { exports.push({ name: m[1], kind: "type", line: i + 1 }); continue; }
    }
  } else if (language === "rust") {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let m: RegExpMatchArray | null;

      m = line.match(/\bpub\s+(?:\([^)]*\)\s+)?fn\s+(\w+)/);
      if (m) { exports.push({ name: m[1], kind: "function", line: i + 1 }); continue; }

      m = line.match(/\bpub\s+(?:\([^)]*\)\s+)?(?:struct|enum|trait)\s+(\w+)/);
      if (m) { exports.push({ name: m[1], kind: "class", line: i + 1 }); continue; }

      m = line.match(/\bpub\s+(?:\([^)]*\)\s+)?type\s+(\w+)/);
      if (m) { exports.push({ name: m[1], kind: "type", line: i + 1 }); continue; }
    }
  }

  return exports;
}

const TS_JS_EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const INDEX_FILES = ["index.ts", "index.tsx", "index.js", "index.jsx"];

function resolveImportPath(
  specifier: string,
  fromFile: string,
  allFiles: Set<string>,
  language: string,
): string | null {
  if (language === "dart") {
    if (specifier.startsWith("package:") || specifier.startsWith("dart:")) return null;
    const fromDir = pathDirname(fromFile);
    const resolved = pathNormalize(pathJoin(fromDir, specifier));
    if (allFiles.has(resolved)) return resolved;
    return null;
  }

  if (!specifier.startsWith(".")) return null;

  const fromDir = pathDirname(fromFile);
  const resolved = pathNormalize(pathJoin(fromDir, specifier));

  for (const ext of TS_JS_EXTENSIONS) {
    const candidate = resolved + ext;
    if (allFiles.has(candidate)) return candidate;
  }

  for (const indexFile of INDEX_FILES) {
    const candidate = pathJoin(resolved, indexFile);
    if (allFiles.has(candidate)) return candidate;
  }

  return null;
}

function parseGitStatus(porcelain: string): Map<string, GitFileStatus> {
  const map = new Map<string, GitFileStatus>();
  for (const line of porcelain.split("\n")) {
    if (line.length < 4) continue;
    const x = line[0];
    const y = line[1];
    const filePath = line.slice(3).trim();
    if (!filePath) continue;

    if (x === "?" && y === "?") {
      map.set(filePath, "untracked");
    } else if (x === "A" || y === "A") {
      map.set(filePath, "added");
    } else if (x === "D" || y === "D") {
      map.set(filePath, "deleted");
    } else if (x === "R" || y === "R") {
      map.set(filePath, "renamed");
    } else if (x === "M" || y === "M") {
      map.set(filePath, "modified");
    }
  }
  return map;
}

async function batchReadFiles(
  files: string[],
  directory: string,
  batchSize: number = 50,
): Promise<Map<string, string>> {
  const results = new Map<string, string>();

  for (let i = 0; i < files.length; i += batchSize) {
    const batch = files.slice(i, i + batchSize);
    const reads = batch.map(async (f) => {
      try {
        const content = await window.file.read(pathJoin(directory, f));
        results.set(f, content);
      } catch {
        // skip unreadable files
      }
    });
    await Promise.all(reads);
  }

  return results;
}

async function getBranchChanges(directory: string): Promise<Map<string, GitFileStatus>> {
  const map = new Map<string, GitFileStatus>();
  try {
    const baseResult = await window.cli.git(
      ["merge-base", "HEAD", "main"],
      directory,
    );
    const base = (baseResult.stdout || "").trim();
    if (!base) return map;

    const diffResult = await window.cli.git(
      ["diff", "--name-status", base],
      directory,
    );
    for (const line of (diffResult.stdout || "").split("\n")) {
      if (!line.trim()) continue;
      const parts = line.split("\t");
      if (parts.length < 2) continue;
      const code = parts[0][0];
      const filePath = parts[parts.length - 1];
      if (code === "A") map.set(filePath, "added");
      else if (code === "D") map.set(filePath, "deleted");
      else if (code === "R") map.set(filePath, "renamed");
      else if (code === "M") map.set(filePath, "modified");
    }
  } catch {
    // not on a branch or no main — skip
  }
  return map;
}

export async function buildImportGraph(
  directory: string,
  onProgress?: (current: number, total: number) => void,
): Promise<ImportGraph> {
  const lsResult = await window.cli.git(
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    directory,
  );

  const allRelativePaths = (lsResult.stdout || "")
    .split("\n")
    .map((l: string) => l.trim())
    .filter((l: string) => l.length > 0);

  const codeFiles = allRelativePaths.filter((f: string) => CODE_EXTENSIONS.has(getExtension(f)));
  const allFilesSet = new Set(allRelativePaths);

  const statusResult = await window.cli.git(["status", "--porcelain"], directory);
  let gitStatuses = parseGitStatus(statusResult.stdout || "");

  if (gitStatuses.size === 0) {
    gitStatuses = await getBranchChanges(directory);
  }

  const nodes = new Map<string, ImportGraphNode>();
  const edges: ImportGraphEdge[] = [];
  const adjacency = new Map<string, { imports: string[]; importedBy: string[] }>();

  for (const f of codeFiles) {
    adjacency.set(f, { imports: [], importedBy: [] });
  }

  const fileContents = await batchReadFiles(codeFiles, directory);
  let processed = 0;

  for (const filePath of codeFiles) {
    const content = fileContents.get(filePath);
    if (content === undefined) continue;

    const ext = getExtension(filePath);
    const lang = getLanguage(ext);

    const rawImports = parseImports(content, lang);
    const exportedSymbols = parseExports(content, lang);

    const resolvedImports: ImportedSymbol[] = [];
    const importTargets: string[] = [];

    for (const raw of rawImports) {
      const resolved = resolveImportPath(raw.specifier, filePath, allFilesSet, lang);
      if (resolved) {
        importTargets.push(resolved);
        for (const n of raw.names) {
          resolvedImports.push({ name: n.name, fromFile: resolved, isDefault: n.isDefault });
        }
        if (raw.names.length === 0) {
          resolvedImports.push({ name: "*", fromFile: resolved, isDefault: false });
        }
      }
    }

    nodes.set(filePath, {
      filePath,
      absolutePath: pathJoin(directory, filePath),
      extension: ext,
      gitStatus: gitStatuses.get(filePath) || "unmodified",
      exports: exportedSymbols,
      imports: resolvedImports,
    });

    const adj = adjacency.get(filePath);
    if (adj) {
      adj.imports = [...new Set(importTargets)];
    }

    for (const target of new Set(importTargets)) {
      edges.push({ source: target, target: filePath });
      const targetAdj = adjacency.get(target);
      if (targetAdj) {
        targetAdj.importedBy.push(filePath);
      }
    }

    processed++;
    if (onProgress && processed % 20 === 0) {
      onProgress(processed, codeFiles.length);
    }
  }

  if (onProgress) onProgress(codeFiles.length, codeFiles.length);

  return { nodes, edges, adjacency };
}

export function getTransitiveDeps(
  graph: ImportGraph,
  rootId: string,
  depth: number | "all",
): Set<string> {
  const visited = new Set<string>();
  const queue: { id: string; d: number }[] = [{ id: rootId, d: 0 }];

  while (queue.length > 0) {
    const { id, d } = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);

    if (depth !== "all" && d >= depth) continue;

    const adj = graph.adjacency.get(id);
    if (!adj) continue;

    for (const neighbor of [...adj.imports, ...adj.importedBy]) {
      if (!visited.has(neighbor)) {
        queue.push({ id: neighbor, d: d + 1 });
      }
    }
  }

  return visited;
}
