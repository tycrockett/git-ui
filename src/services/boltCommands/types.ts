export type InAppAction = "createWorktrees" | "startAgents" | "sync" | "fetch" | "push" | "palette";

export const IN_APP_ACTIONS: Record<InAppAction, { label: string; args: string[] }> = {
  createWorktrees: { label: "Create worktrees", args: ["target", "branches", "parent", "group"] },
  startAgents: { label: "Start agents", args: ["target", "prompt"] },
  sync: { label: "Sync (pull base)", args: ["target"] },
  fetch: { label: "Git fetch", args: ["target"] },
  push: { label: "Git push", args: ["target"] },
  palette: { label: "Palette command", args: ["command"] },
};

export type FetchType = "string" | "string[]" | "number" | "boolean";

export type BoltNode =
  | { id: string; kind: "in-app"; action: InAppAction; args: Record<string, string> }
  | { id: string; kind: "fetch"; target: string; prompt: string; as: FetchType; into: string; mode: "fork" | "live" }
  | { id: string; kind: "send"; target: string; text: string }
  | { id: string; kind: "for-each"; over: string; item: string; body: BoltNode[] }
  | { id: string; kind: "if"; var: string; op: "empty" | "not-empty" | "equals"; value: string; then: BoltNode[]; else: BoltNode[] }
  | { id: string; kind: "approve"; say: string };

export type NodeKind = BoltNode["kind"];

export type BoltCommand = {
  id: string;
  name: string;
  keyword: string;
  // Slot names; invoking binds the @handles that follow the keyword to them in order.
  targets: string[];
  nodes: BoltNode[];
};

export type Vars = Record<string, string | string[]>;

let seq = 0;
export const newId = (p: string) => `${p}${Date.now().toString(36)}${++seq}`;

export function newNode(kind: NodeKind): BoltNode {
  const id = newId("n");
  if (kind === "in-app") return { id, kind, action: "createWorktrees", args: {} };
  if (kind === "fetch") return { id, kind, target: "", prompt: "", as: "string", into: "", mode: "fork" };
  if (kind === "send") return { id, kind, target: "", text: "" };
  if (kind === "for-each") return { id, kind, over: "", item: "item", body: [] };
  if (kind === "if") return { id, kind, var: "", op: "not-empty", value: "", then: [], else: [] };
  return { id, kind, say: "" };
}

export function fill(text: string, vars: Vars): string {
  return text.replace(/\{([\w.-]+)\}/g, (whole, key: string) => {
    const v = vars[key];
    if (Array.isArray(v)) return v.join(", ");
    return v === undefined ? whole : v;
  });
}

export const truthy = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : !!v);

// A var naming a list is the list; anything else is split on commas, so `a, b` typed by hand works too.
export function listOf(raw: string, vars: Vars): string[] {
  const key = /^\{([\w.-]+)\}$/.exec(raw.trim())?.[1] ?? raw.trim();
  const v = vars[key];
  if (Array.isArray(v)) return v;
  return fill(raw, vars).split(",").map((s) => s.trim()).filter(Boolean);
}

export const answerTail = (key: string, as: FetchType): string =>
  `\n\nAnswer with one JSON object on the last line and nothing after it: {"${key}": <${as}>}.` +
  (as === "string[]" ? " The value is a JSON array of strings." : "");

// The last json object in the reply, not the first: an answer that thinks out loud writes examples on the way.
export function parseAnswer(text: string, key: string, as: FetchType): string | string[] | null {
  for (let i = text.lastIndexOf("{"); i >= 0; i = text.lastIndexOf("{", i - 1)) {
    const end = text.indexOf("}", i);
    if (end === -1) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.slice(i, end + 1));
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    const v = (parsed as Record<string, unknown>)[key];
    if (v === undefined) continue;
    if (as === "string[]") return Array.isArray(v) ? v.map(String) : [String(v)];
    if (as === "boolean") return v === true || v === "true" ? "true" : "";
    return Array.isArray(v) ? v.map(String).join(", ") : String(v);
  }
  return null;
}

// `do-thing @a @b` or `@a do-thing @b`: a leading handle is the first target, so the
// compose box's prefilled @ still works.
export function matchCommand(text: string, commands: BoltCommand[], handles: string[]) {
  const known = new Set(handles);
  let rest = text.trim();
  const lead: string[] = [];
  const at = /^@([a-z0-9/-]+)\s+/i.exec(rest);
  if (at && known.has(at[1].toLowerCase())) {
    lead.push(at[1].toLowerCase());
    rest = rest.slice(at[0].length);
  }
  const word = /^([a-z0-9][\w-]*)(?=\s|$)/i.exec(rest)?.[1]?.toLowerCase();
  const command = word ? commands.find((c) => c.keyword.toLowerCase() === word) : undefined;
  if (!command) return null;
  rest = rest.slice(word!.length);
  const handlesIn = [...lead];
  for (const m of rest.matchAll(/@([a-z0-9/-]+)/gi)) {
    const h = m[1].toLowerCase();
    if (known.has(h)) handlesIn.push(h);
  }
  const bound: Record<string, string> = {};
  command.targets.forEach((slot, i) => {
    if (handlesIn[i]) bound[slot] = handlesIn[i];
  });
  const missing = command.targets.filter((slot) => !bound[slot]);
  const input = rest.replace(/@([a-z0-9/-]+)/gi, "").trim();
  return { command, bound, missing, input };
}
