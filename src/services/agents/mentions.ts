import { groupKey } from "../workspaces/workspaceActions";
import type { Settings, Tab } from "../../types/app";

// Same normalisation directoryStore does; inlined so this stays free of the store
// and can be checked on its own.
const normalizeTab = (t: any): Tab =>
  typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t;

export type Target = { path: string; name: string; color?: string };

export type Mention = {
  raw: string;
  targets: Target[];
};

const tabsOf = (settings: Settings): Tab[] =>
  [...(settings.pinned || []), ...(settings.tabs || [])].map(normalizeTab);

const repoOf = (tab: Tab) => tab.path.split("/").filter(Boolean).slice(-2, -1)[0] ?? "";

const slug = (s: string) => s.toLowerCase().replace(/[\s_]+/g, "-");

// A mention is a group, a repo, a tab, or a path -- optionally narrowed by a second
// segment. `@permits` is every tab under permits; `@permits/tra-99` is the one.
export function resolveMention(raw: string, settings: Settings): Target[] {
  const tabs = tabsOf(settings);
  const groups: string[] = settings.groups || [];
  const as = (t: Tab): Target => ({ path: t.path, name: t.name, color: t.color });

  const exact = tabs.find((t) => t.path === raw);
  if (exact) return [as(exact)];

  const [head, ...rest] = raw.split("/").filter(Boolean);
  const tail = rest.join("/");
  const want = slug(head || "");

  const widen = tabs.filter(
    (t) =>
      slug(groupKey(t, groups) || "") === want ||
      slug(repoOf(t)) === want ||
      slug(t.name) === want,
  );
  if (!widen.length) return [];
  if (!tail) return widen.map(as);

  const narrow = slug(tail);
  const inside = widen.filter(
    (t) => slug(t.name) === narrow || slug(t.path.split("/").pop() || "") === narrow,
  );
  return (inside.length ? inside : widen.filter((t) => slug(t.name).includes(narrow))).map(as);
}

export type Parsed = {
  mentions: Mention[];
  // The text left once the leading mentions are taken off.
  body: string;
  // A slash command goes straight to the terminals, with no session in between.
  command: string | null;
  // `@target open` jumps the window to that terminal instead of dispatching anything.
  open: boolean;
};

const MENTION = /^@([^\s]+)\s*/;

export function parseSubmission(input: string, settings: Settings): Parsed {
  let rest = input.trim();
  const mentions: Mention[] = [];
  for (;;) {
    const hit = MENTION.exec(rest);
    if (!hit) break;
    mentions.push({ raw: hit[1], targets: resolveMention(hit[1], settings) });
    rest = rest.slice(hit[0].length);
  }
  const body = rest.trim();
  // Only a mention makes either verb direct: a bare "/foo" or "open" with no target
  // has nowhere to land, so it goes to the hub to work out.
  const targeted = mentions.length > 0;
  const command = targeted && body.startsWith("/") ? body : null;
  const open = targeted && /^open$/i.test(body);
  return { mentions, body, command, open };
}
