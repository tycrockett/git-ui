export type InAppAction = "createWorktrees" | "startAgents" | "terminal" | "tab" | "group" | "palette";

export type FetchType = "string" | "string[]" | "number" | "boolean";

export type BoltNode =
  | { id: string; kind: "in-app"; action: InAppAction; args: Record<string, string> }
  | { id: string; kind: "fetch"; target: string; prompt: string; as?: FetchType; into?: string; mode: "fork" | "live" | "fresh" }
  | { id: string; kind: "send"; target: string; text: string; mode: "terminal" | "headless"; into?: string }
  | { id: string; kind: "read"; target: string; into?: string }
  | { id: string; kind: "for-each"; over: string; item: string; body: BoltNode[] }
  | { id: string; kind: "if"; var: string; op: "empty" | "not-empty" | "equals"; value: string; then: BoltNode[]; else: BoltNode[] }
  | { id: string; kind: "approve"; say: string }
  | { id: string; kind: "alert"; say: string }
  | { id: string; kind: "set"; into: string; value: string };

export type BoltCommand = {
  id: string;
  name: string;
  keyword: string;
  // Slot names; invoking binds the @handles that follow the keyword to them in order.
  targets: string[];
  script: string;
};

export type Vars = Record<string, string | string[]>;

let seq = 0;
export const newId = (p: string) => `${p}${Date.now().toString(36)}${++seq}`;

export function fill(text: string, vars: Vars, escape: (v: string) => string = (v) => v): string {
  return text.replace(/\{([\w.-]+)\}/g, (whole, key: string) => {
    const v = vars[key];
    if (Array.isArray(v)) return escape(v.join(", "));
    return v === undefined ? whole : escape(v);
  });
}

// A value spliced into a palette line keeps its own quotes, so `commit "{msg}"` stays one arg.
export const paletteSafe = (v: string) => v.replace(/["'\\]/g, "\\$&");

export const truthy = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : !!v);

// A var naming a list is the list; anything else is split on commas or lines, so `a, b` typed by hand and a #send's output both work.
export function listOf(raw: string, vars: Vars): string[] {
  const key = /^\{([\w.-]+)\}$/.exec(raw.trim())?.[1] ?? raw.trim();
  const v = vars[key];
  if (Array.isArray(v)) return v;
  return fill(raw, vars).split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
}

export const answerTail = (key: string, as: FetchType): string =>
  `\n\nAnswer with one JSON object on the last line and nothing after it: {"${key}": <${as}>}.` +
  (as === "string[]" ? " The value is a JSON array of strings." : "");

// The last json object in the reply, not the first: an answer that thinks out loud writes examples on the way.
export function parseAnswer(text: string, key: string, as: FetchType): string | string[] | null {
  // lastIndexOf(x, -1) searches from 0, so stepping back from 0 must stop by hand or it never ends.
  for (let i = text.lastIndexOf("{"); i >= 0; i = i > 0 ? text.lastIndexOf("{", i - 1) : -1) {
    // A value can hold its own `}`, so the object may close at any later one.
    for (let end = text.lastIndexOf("}"); end > i; end = text.lastIndexOf("}", end - 1)) {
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

export type ScriptError = { line: number; message: string };

type Item = { line: number; indent: number; word: string; rest: string };

// Old git words, kept so saved scripts still parse; #run {t1} <command> is the spelling now.
const GIT_WORDS: Record<string, string> = { sync: "sync", "git-fetch": "fetch", push: "push" };

// One table for the parser and the editor's completion, so a word the menu offers is a word the parser reads.
export const CREATE_OBJECTS: Record<string, { action: InAppAction; quoted: string; bare: boolean; target: boolean; keys: string[]; need: string[]; hint: string }> = {
  terminal: { action: "terminal", quoted: "command", bare: false, target: true, keys: [], need: [], hint: '{t1} terminal "npm run dev" [as $term]' },
  claude: { action: "startAgents", quoted: "prompt", bare: false, target: true, keys: [], need: [], hint: '{t1} claude "prompt" [as $term] — waits for claude' },
  worktree: { action: "createWorktrees", quoted: "branches", bare: true, target: true, keys: ["from", "in"], need: ["branches"], hint: '{t1} worktree "a, b" from main in x [as $wts]' },
  tab: { action: "tab", quoted: "path", bare: true, target: false, keys: ["in"], need: ["path"], hint: 'tab "/path/to/dir" in x [as $tab]' },
  group: { action: "group", quoted: "name", bare: true, target: false, keys: ["with"], need: ["name", "tabs"], hint: 'group "name" with {wts} [as $g]' },
};
export const CREATE_WORDS: Record<string, string> = { from: "parent", in: "group", with: "tabs" };
const CREATE_SYNTAX = 'expected #create {target} terminal | claude | worktree …, #create tab "path" or #create group "name" with …';

const SYNTAX: Record<string, string> = {
  ask: '#ask [live] [{t1}] "<question>" [as $var[:type]]',
  fetch: '#fetch [live] {t1} "<question>" as $var[:type]',
  prompt: '#prompt "<prompt>" as $var[:type]',
  send: '#send [headless] "<text>" to {t1} [as $var]',
  read: "#read {t1} [as $var]",
  "for-each": "#for-each {list} as $item",
  if: "#if {var} empty | not-empty | = <value>",
  set: '#set $var "<value>"',
  alert: '#alert "<message>" [wait]',
};

// `from main in my cut`: each word's value runs until the next word.
function tail(tokens: string[], keys: string[]): { lead: string[]; args: Record<string, string> } {
  const lead: string[] = [];
  const args: Record<string, string> = {};
  let key = "";
  for (const t of tokens) {
    if (keys.includes(t)) args[(key = CREATE_WORDS[t])] = "";
    else if (key) args[key] = `${args[key]} ${t}`.trim();
    else lead.push(t);
  }
  return { lead, args };
}

function items(script: string): Item[] {
  const out: Item[] = [];
  script.split("\n").forEach((raw, i) => {
    const text = raw.replace(/\t/g, "  ");
    if (!text.trim()) return;
    const indent = text.length - text.trimStart().length;
    const head = /^#([\w-]+)\s*([\s\S]*)$/.exec(text.trim());
    if (head) out.push({ line: i + 1, indent, word: head[1], rest: head[2] });
    else if (out.length) out[out.length - 1].rest += `\n${text.trim()}`;
    else out.push({ line: i + 1, indent, word: "", rest: text.trim() });
  });
  return out;
}

export function parseScript(script: string): { nodes: BoltNode[]; errors: ScriptError[] } {
  const all = items(script);
  const errors: ScriptError[] = [];
  const fail = (it: Item, message: string) => errors.push({ line: it.line, message });

  const block = (start: number, indent: number): { nodes: BoltNode[]; next: number } => {
    const nodes: BoltNode[] = [];
    let i = start;
    while (i < all.length && all[i].indent >= indent) {
      const it = all[i];
      let j = i + 1;
      while (j < all.length && all[j].indent > it.indent) j++;
      const kids = () => block(i + 1, all[i + 1]?.indent ?? 0).nodes;
      const hasKids = j > i + 1;
      const node = one(it, hasKids ? kids : () => []);
      if (hasKids && node && node.kind !== "for-each" && node.kind !== "if")
        fail(all[i + 1], "only #for-each and #if take indented lines");
      i = j;
      if (node?.kind === "if" && all[i]?.word === "else" && all[i].indent === it.indent) {
        const e = i;
        i++;
        while (i < all.length && all[i].indent > it.indent) i++;
        node.else = i > e + 1 ? block(e + 1, all[e + 1].indent).nodes : [];
      }
      if (node) nodes.push(node);
    }
    return { nodes, next: i };
  };

  const one = (it: Item, kids: () => BoltNode[]): BoltNode | null => {
    const id = newId("n");
    const rest = it.rest.trim();
    const m = (re: RegExp) => re.exec(rest);
    const bad = () => (fail(it, `expected ${SYNTAX[it.word]}`), null);
    if (!it.word) return fail(it, "a node starts with #, e.g. #fetch or #send"), null;
    if (it.word === "ask") {
      const f = m(/^(live\s+)?(?:([^\s"]+)\s+)?"([\s\S]*)"(?:\s+as\s+\$([\w.-]+)(?::(string\[\]|string|number|boolean))?)?$/i);
      if (!f) return bad();
      const [, live, target, prompt, into, as] = f;
      if (live && !target) return fail(it, "#ask live needs a {target}"), null;
      // An untyped ask of a target is a headless send, which fans out over a group.
      if (target && !live && !as) return { id, kind: "send", text: prompt, target, mode: "headless", ...(into ? { into } : {}) };
      return { id, kind: "fetch", mode: live ? "live" : target ? "fork" : "fresh", target: target ?? "", prompt, ...(into ? { into } : {}), ...(as ? { as: as as FetchType } : {}) };
    }
    if (it.word === "fetch") {
      const f = m(/^(live\s+)?(\S+)\s+"([\s\S]*)"\s+as\s+\$([\w.-]+)(?::(string\[\]|string|number|boolean))?$/i);
      if (!f) return bad();
      return { id, kind: "fetch", mode: f[1] ? "live" : "fork", target: f[2], prompt: f[3], into: f[4], as: (f[5] as FetchType) || "string" };
    }
    if (it.word === "prompt") {
      const f = m(/^"([\s\S]*)"\s+as\s+\$([\w.-]+)(?::(string\[\]|string|number|boolean))?$/i);
      if (!f) return bad();
      return { id, kind: "fetch", mode: "fresh", target: "", prompt: f[1], into: f[2], as: (f[3] as FetchType) || "string" };
    }
    if (it.word === "send") {
      const s = m(/^(headless\s+)?"([\s\S]*)"\s+to\s+(\{[\w.-]+\}|@[\w/-]+|[\w-]+)(?:\s+as\s+\$([\w.-]+))?$/);
      return s ? { id, kind: "send", text: s[2], target: s[3], mode: s[1] ? "headless" : "terminal", ...(s[4] ? { into: s[4] } : {}) } : bad();
    }
    if (it.word === "read") {
      const r = m(/^(\{[\w.-]+\}|@[\w/-]+|[\w-]+)(?:\s+as\s+\$([\w.-]+))?$/);
      return r ? { id, kind: "read", target: r[1], ...(r[2] ? { into: r[2] } : {}) } : bad();
    }
    if (it.word === "for-each") {
      const f = m(/^(\S+)\s+as\s+\$([\w.-]+)$/);
      return f ? { id, kind: "for-each", over: f[1], item: f[2], body: kids() } : bad();
    }
    if (it.word === "if") {
      const c = m(/^(\S+)\s+(empty|not-empty|=\s*([\s\S]*))$/);
      if (!c) return bad();
      const op = c[2] === "empty" ? "empty" : c[2] === "not-empty" ? "not-empty" : "equals";
      return { id, kind: "if", var: c[1].replace(/^\{|\}$/g, ""), op, value: c[3] ?? "", then: kids(), else: [] };
    }
    if (it.word === "approve") return { id, kind: "approve", say: rest };
    if (it.word === "alert") {
      const a = m(/^(["'])([\s\S]*)\1(\s+wait)?$/);
      if (!a) return bad();
      return a[3] ? { id, kind: "approve", say: a[2] } : { id, kind: "alert", say: a[2] };
    }
    if (it.word === "set") {
      const f = m(/^\$([\w.-]+)\s+"([\s\S]*)"$/);
      return f ? { id, kind: "set", into: f[1], value: f[2] } : bad();
    }
    if (it.word === "run") {
      const r = m(/^(?:(\{[\w.-]+\}|@[\w/-]+)\s+)?([\s\S]+)$/);
      if (!r) return fail(it, "expected #run [{target}] <palette command>"), null;
      return { id, kind: "in-app", action: "palette", args: { command: r[2], ...(r[1] ? { target: r[1] } : {}) } };
    }
    if (it.word === "else") return fail(it, "#else must follow an #if at the same indent"), null;
    if (it.word === "create") {
      const named = /\s+as\s+\$([\w.-]+)$/.exec(rest);
      const body = named ? rest.slice(0, named.index) : rest;
      const quote = /\s"([^"]*)"\s*/.exec(` ${body}`);
      const plain = quote ? ` ${body}`.replace(quote[0], " ").trim() : body;
      const [a = "", b = "", ...after] = plain.split(/\s+/);
      const spec = CREATE_OBJECTS[a] ?? CREATE_OBJECTS[b];
      if (!spec || (!spec.target && !CREATE_OBJECTS[a])) return fail(it, CREATE_SYNTAX), null;
      const target = spec.target ? (CREATE_OBJECTS[a] ? b : a) : "";
      if (spec.target && (!target || CREATE_WORDS[target])) return fail(it, CREATE_SYNTAX), null;
      const { lead, args } = tail((spec.target ? after : [b, ...after]).filter(Boolean), spec.keys);
      if (lead.length && (quote || !spec.bare)) return fail(it, spec.bare ? `expected #create ${spec.hint}` : `quote the ${spec.quoted}: #create ${spec.hint}`), null;
      const value = quote?.[1] ?? lead[0];
      const out: Record<string, string> = { ...(target ? { target } : {}), ...(value ? { [spec.quoted]: value } : {}), ...args, ...(named ? { as: named[1] } : {}) };
      if (lead.length > 1 || [...spec.need, ...Object.keys(args)].some((k) => !out[k])) return fail(it, `expected #create ${spec.hint}`), null;
      return { id, kind: "in-app", action: spec.action, args: out };
    }
    const command = GIT_WORDS[it.word];
    if (!command) return fail(it, `unknown #${it.word}`), null;
    const [target = "", ...more] = rest.split(/\s+/);
    if (!target || more.length) return fail(it, `expected #${it.word} {target}`), null;
    return { id, kind: "in-app", action: "palette", args: { command, target } };
  };

  return { nodes: block(0, 0).nodes, errors };
}
