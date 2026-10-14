import Fuse from "fuse.js";
import type { CodeReference, OntologyType, Component } from "../ontology/types";

export type Candidate = { name: string; source: "ontology" | "code" | "file"; ref?: CodeReference };

export const KIND_GROUPS: Array<{ label: string; kinds: OntologyType[] }> = [
  { label: "Business", kinds: ["domain", "capability", "workflow", "business_entity", "business_rule", "human_role"] },
  { label: "Code", kinds: ["service", "function", "model", "ui_surface", "file", "variable", "config"] },
  { label: "Data", kinds: ["database", "db_table", "db_column", "cache"] },
  { label: "Runtime", kinds: ["api_endpoint", "event", "queue", "trigger", "scheduled_job", "worker", "infrastructure"] },
  { label: "External", kinds: ["external_api", "external_vendor"] },
];

const Q = "[\"'`]";

// Group 1 is the name. No pattern for a kind means ontology names plus free text.
// ponytail: db_column has no pattern; reading the parent table's body per dialect is the upgrade.
export const NAME_PATTERNS: Partial<Record<OntologyType, Array<{ source: string; flags?: string }>>> = {
  db_table: [
    { source: "create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?[`\"\\[]?(?:\\w+\\.)?(\\w+)", flags: "i" },
    { source: `(?:pgTable|mysqlTable|sqliteTable)\\(\\s*${Q}(\\w+)` },
    { source: `__tablename__\\s*=\\s*${Q}(\\w+)` },
    { source: "^model\\s+(\\w+)\\s*\\{" },
    { source: `createTable\\(\\s*${Q}(\\w+)` },
    { source: `@(?:Entity|Table)\\(\\s*(?:name\\s*[:=]\\s*)?${Q}(\\w+)` },
  ],
  database: [{ source: "create\\s+database\\s+(?:if\\s+not\\s+exists\\s+)?[`\"]?(\\w+)", flags: "i" }],
  trigger: [{ source: "create\\s+(?:or\\s+replace\\s+)?trigger\\s+(\\w+)", flags: "i" }],
  api_endpoint: [{ source: `\\.(?:get|post|put|patch|delete|route)\\(\\s*${Q}(/[^"'\`\\s]*)` }],
  function: [
    { source: "^\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?function\\*?\\s+([a-z_$][\\w$]*)" },
    { source: "^\\s*export\\s+const\\s+([a-z_$][\\w$]*)\\s*=\\s*(?:async\\s*)?(?:\\([^)]*\\)|[\\w$]+)\\s*=>" },
    { source: "^\\s*(?:async\\s+)?def\\s+(\\w+)" },
    { source: "^func\\s+(?:\\([^)]*\\)\\s+)?(\\w+)" },
    { source: "^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?fn\\s+(\\w+)" },
  ],
  service: [{ source: "^\\s*(?:export\\s+)?(?:default\\s+)?(?:class|const|function)\\s+(\\w*Service)\\b" }],
  worker: [
    { source: "^\\s*(?:export\\s+)?class\\s+(\\w*Worker)\\b" },
    { source: `new\\s+Worker\\(\\s*${Q}([\\w:.-]+)` },
  ],
  model: [
    { source: "^\\s*(?:export\\s+)?(?:interface|type)\\s+([A-Z]\\w*)\\s*(?:<[^>]*>)?\\s*[={]" },
    { source: "^model\\s+(\\w+)\\s*\\{" },
    { source: "^\\s*class\\s+([A-Z]\\w*)\\((?:\\w+\\.)?(?:Model|BaseModel|Base)\\)" },
  ],
  ui_surface: [
    { source: "^\\s*(?:export\\s+)?(?:default\\s+)?function\\s+([A-Z]\\w*)\\s*\\(" },
    { source: "^\\s*(?:export\\s+)?const\\s+([A-Z]\\w*)\\s*=\\s*(?:\\([^)]*\\)|\\w+)\\s*=>" },
  ],
  event: [{ source: `\\b(?:emit|publish|dispatch)\\(\\s*${Q}([\\w:.-]+)` }],
  queue: [
    { source: `new\\s+Queue\\(\\s*${Q}([\\w:.-]+)` },
    { source: `queue(?:Name|Url)?\\s*[:=]\\s*${Q}([\\w:./-]+)`, flags: "i" },
  ],
  scheduled_job: [{ source: `(?:cron|schedule)\\w*\\(\\s*${Q}([^"'\`]+)`, flags: "i" }],
  config: [
    { source: "process\\.env\\.([A-Z][A-Z0-9_]*)" },
    { source: `os\\.(?:environ|getenv)(?:\\.get)?[\\[(]\\s*${Q}(\\w+)` },
    { source: "^([A-Z][A-Z0-9_]+)=" },
  ],
  variable: [{ source: "^\\s*(?:export\\s+)?const\\s+([A-Z][A-Z0-9_]{2,})\\s*=" }],
  external_api: [{ source: "https?://((?:[\\w-]+\\.)+[a-z]{2,})(?:/|[\"'`])" }],
  external_vendor: [{ source: '^\\s*"(@?[\\w.-]+(?:/[\\w.-]+)?)"\\s*:\\s*"[\\^~]?\\d' }],
};

export function patternsFor(kind: OntologyType) {
  return (NAME_PATTERNS[kind] ?? []).map((p) => ({ kind, ...p }));
}

export function fromOntology(components: Record<string, Component> | undefined, kind: OntologyType): Candidate[] {
  return Object.values(components ?? {})
    .filter((c) => c.type === kind)
    .map((c) => ({ name: c.name, source: "ontology" as const, ref: c.codeReferences[0] }));
}

export function mergeCandidates(...lists: Candidate[][]): Candidate[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const c of lists.flat()) {
    if (!c.name || seen.has(c.name)) continue;
    seen.add(c.name);
    out.push(c);
  }
  return out;
}

export function rankCandidates(cands: Candidate[], query: string, limit = 12): Candidate[] {
  const q = query.trim();
  if (!q) return cands.slice(0, limit);
  const lower = q.toLowerCase();
  const prefix = cands.filter((c) => c.name.toLowerCase().startsWith(lower));
  const rest = new Fuse(cands, { keys: ["name"], threshold: 0.4 }).search(q).map((r) => r.item);
  return mergeCandidates(prefix, rest).slice(0, limit);
}

const cache = new Map<string, { ts: number; cands: Candidate[] }>();

export async function loadCandidates(
  dir: string,
  kind: OntologyType,
  components: Record<string, Component> | undefined,
): Promise<Candidate[]> {
  const ontology = fromOntology(components, kind);
  const key = `${dir}\0${kind}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < 30_000) return mergeCandidates(ontology, hit.cands);

  let found: Candidate[] = [];
  try {
    if (kind === "file") {
      const res = await window.cli.git(["ls-files", "--cached", "--others", "--exclude-standard"], dir);
      found = (res.stdout || "")
        .split("\n")
        .filter(Boolean)
        .map((p: string) => ({ name: p, source: "file" as const, ref: { path: p } }));
    } else if (NAME_PATTERNS[kind]) {
      const { results } = await window.search.names({ cwd: dir, patterns: patternsFor(kind) });
      found = results.map((r) => ({ name: r.name, source: "code" as const, ref: { path: r.path, line: r.line } }));
    }
  } catch {
    // No git, no scan: ontology names and free text still work.
  }
  cache.set(key, { ts: Date.now(), cands: found });
  return mergeCandidates(ontology, found);
}
