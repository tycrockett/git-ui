import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { ArrowUpIcon, TerminalIcon, XIcon } from "@phosphor-icons/react";
import { ME, boltPaletteAtom, finderFoldersAtom, finderMatches, finderQueryAtom, navigateInPalette, pickChoiceAtom, hubTargetsAtom, hubThreadAtom, nextId, parsePost, postAtom, revealMemberAtom, settleResultAtom } from "../../stores/fleetStore";
import { boltCommandsAtom, chatBoltAtom, composeSendAtom, isScript, submitBoltAtom, type ComposeSelf } from "../../stores/boltCommandStore";
import { matchCommand, parseScript } from "../../services/boltCommands/types";
import { createCommandRegistry, isNonResultCommand } from "../../services/commands";
import { normalizeTab } from "../../stores/directoryStore";
import { helpGroups } from "../../services/commands/helpMetadata";
import { ScriptEditor, PREFIX_COLORS } from "../Editor/ScriptEditor";
import { ChoiceCard, FinderCard, JobCard, PostCard, ResultCard, useNow } from "../Editor/FleetPage";

const SHOWN = 60;
const WELL = { background: "rgba(0,0,0,0.35)" };
const HELP = new Map(helpGroups.flatMap((g) => g.entries).map((e) => [e.name, e.description]));
const NAV = new Set(["cd", "..", "mkdir"]);
const FINDER_HELP = "finder · folder name or cd <path> · .. · ~ · mkdir <name> · tab [<folder>] · bm <name> · bm add|rm <name> · exit";

type Props = {
  results: any[];
  status: any;
  settings: any;
  metadata: any;
  loading: boolean;
  run: (cmd: string) => void | Promise<void>;
};

const Palette: React.FC<Props & { self: ComposeSelf | null; close: () => void }> = ({ self, close, results, settings, metadata, loading, run }) => {
  const thread = useAtomValue(hubThreadAtom);
  const targets = useAtomValue(hubTargetsAtom);
  const commands = useAtomValue(boltCommandsAtom);
  const compose = useSetAtom(composeSendAtom);
  const board = useSetAtom(submitBoltAtom);
  const chatBolt = useSetAtom(chatBoltAtom);
  const reveal = useSetAtom(revealMemberAtom);
  const post = useSetAtom(postAtom);
  const settleResult = useSetAtom(settleResultAtom);
  const pickChoice = useSetAtom(pickChoiceAtom);
  const setThread = useSetAtom(hubThreadAtom);
  const [text, setText] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const inputWrapRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const refocus = () => requestAnimationFrame(() => inputWrapRef.current?.querySelector("textarea")?.focus());
  const now = useNow(thread.some((e) => e.kind === "job" && e.status === "running"));

  const registry = useMemo(() => new Set([...Object.keys(createCommandRegistry()), "git"]), []);
  const custom: Record<string, string> = settings?.commands ?? {};
  // targets rebuild on every terminal status change; key on what these read so the thread memo holds.
  const runRef = useRef(run);
  runRef.current = run;
  const handleKey = targets.map((t) => [t.handle, ...t.members.map((m) => m.sessionId ?? "")].join(",")).join("|");
  const handles = useMemo(() => targets.map((t) => t.handle), [handleKey]);
  const handleOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of targets) for (const mem of t.members) if (mem.sessionId) m.set(mem.sessionId, t.handle);
    return m;
  }, [handleKey]);

  const selfPath = useMemo(() => {
    if (!self) return null;
    const t = targets.find((x) => x.handle === self.handle);
    const cwd = t?.members.find((m) => m.sessionId && m.sessionId === self.sessionId)?.cwd ?? t?.path ?? t?.members[0]?.cwd;
    if (!cwd) return null;
    const home: string | undefined = settings?.home;
    return home && cwd.startsWith(home) ? `~${cwd.slice(home.length)}` : cwd;
  }, [self, targets, settings?.home]);
  const thisTag = self ? `{this}=@${self.handle}${selfPath ? ` ${selfPath}` : ""}` : "";

  // Registry first, then custom commands: the same order `/` resolves in.
  const menu = useMemo(() => {
    const seen = new Set<string>();
    const out: { keyword: string; hint: string }[] = [];
    const add = (keyword: string, hint: string) => {
      if (!keyword || seen.has(keyword)) return;
      seen.add(keyword);
      out.push({ keyword, hint });
    };
    for (const name of registry) add(name, HELP.get(name) ?? "");
    add("finder", "Browse folders, change directory, add tabs · /finder <bookmark> opens there");
    for (const [k, v] of Object.entries(custom)) add(k.replace(/^\//, ""), v);
    return out;
  }, [registry, custom]);
  const scriptMenu = useMemo(
    () => commands.map((c) => ({ keyword: c.keyword, hint: [c.name, c.targets.slice(1).map((s) => `@${s}`).join(" ")].filter(Boolean).join(" · ") })),
    [commands],
  );

  // Closing unmounts the effect that settles the card, so a closing command settles its own.
  const runOrClose = (cmd: string) => {
    const nav = NAV.has(cmd.trim().split(/\s+/)[0].toLowerCase());
    const done = nav ? navigateInPalette(() => run(cmd)) : Promise.resolve(run(cmd));
    if (!isNonResultCommand(cmd)) return;
    const id = pending.current?.id;
    pending.current = null;
    if (!nav) close();
    if (id) void done.finally(() => settleResult({ id, items: [] }));
  };

  const closeFinders = () => setThread((xs) => xs.map((e) => (e.kind === "finder" && !e.done ? { ...e, done: true } : e)));

  const openFinder = thread.filter((e): e is Extract<typeof e, { kind: "finder" }> => e.kind === "finder" && !e.done).pop();
  const folders = useAtomValue(finderFoldersAtom);
  const setFinderQuery = useSetAtom(finderQueryAtom);
  const finderQuery =
    openFinder && !/^[/@#:]/.test(text) && !/^\s*(mkdir|bm)(\s|$)/.test(text) ? (/^\s*(?:(?:cd|tab)\s+)?([^/~]*)$/.exec(text)?.[1] ?? "") : "";
  useEffect(() => {
    setFinderQuery(finderQuery === ".." ? "" : finderQuery);
  }, [finderQuery]);
  useEffect(() => () => setFinderQuery(""), []);

  const completeFolder = () => {
    if (!openFinder) return false;
    if (!finderQuery) return true;
    const q = finderQuery.toLowerCase();
    const starts = folders.filter((f) => f.toLowerCase().startsWith(q));
    const pool = starts.length ? starts : finderMatches(folders, finderQuery);
    if (!pool.length) return true;
    let done = pool[0];
    if (pool.length > 1) {
      if (!starts.length) return true;
      let n = 0;
      while (n < done.length && pool.every((f) => f[n]?.toLowerCase() === done[n].toLowerCase())) n++;
      done = done.slice(0, n);
    }
    if (done === finderQuery || done.length < finderQuery.length) return true;
    setText(text.slice(0, text.length - finderQuery.length) + done);
    return true;
  };

  const plan = ((): { say: string; send?: () => void; echo?: boolean; keyword?: string; note?: string } => {
    const t = text.trim();
    const open = thread.filter((e): e is Extract<typeof e, { kind: "choice" }> => e.kind === "choice" && !e.done);
    const choice = open[open.length - 1];
    if (choice) {
      const option = choice.options.find((o) => o.key.toLowerCase() === t.toLowerCase());
      if (option) return { say: `picks ${option.label}`, send: () => pickChoice({ id: choice.id, key: option.key }) };
      if (!t) return { say: `${choice.title} · type ${choice.options.map((o) => o.key).join(" / ")}` };
    }
    const finder = openFinder;
    if (finder && !/^[/@#:]/.test(t)) {
      const bump = () => setThread((xs) => xs.map((e) => (e.id === finder.id && e.kind === "finder" ? { ...e, n: e.n + 1 } : e)));
      const nav =
        (...cmds: string[]) =>
        () =>
          void navigateInPalette(async () => {
            for (const c of cmds) await run(c);
          }).finally(bump);
      const home: string | undefined = settings?.home;
      const q = JSON.stringify;
      if (!t) return { say: FINDER_HELP };
      if (t === "exit" || t === "q")
        return { say: "closes the finder", send: closeFinders };
      if (t === "..") return { say: "goes up a folder", send: nav("..") };
      if (t === "~") return { say: "goes home", send: nav("cd") };
      const mk = t.match(/^mkdir\s+(.+)$/);
      if (mk) return { say: `makes ${mk[1]}`, send: nav(`mkdir ${q(mk[1])}`) };
      const tab = t.match(/^tab\s+(?!-|(?:add|rm|group|ungroup)(?:\s|$))(.+)$/);
      if (tab) return { say: `adds ${tab[1]} as a tab`, send: nav(`cd ${q(tab[1])}`, "tab") };
      if (/^tab(\s|$)/.test(t)) return { say: "adds this folder as a tab", send: nav(t) };
      const bm = t.match(/^bm(?:\s+(add|rm|go))?(?:\s+(.+))?$/);
      if (bm) {
        const [, sub, name] = bm;
        if (!name) return { say: "bm <name> · bm add <name> · bm rm <name>" };
        if (sub === "add" || sub === "rm") return { say: `${sub === "add" ? "bookmarks this folder as" : "removes bookmark"} ${name}`, send: nav(`bm ${sub} ${q(name)}`) };
        const path = settings?.bookmarks?.[name];
        if (!path) return { say: `no bookmark ${name}` };
        return { say: `goes to ${path}`, send: nav(`cd ${q(path)} --absolute`) };
      }
      const to = t.replace(/^cd\s+/, "");
      if (to === "cd") return { say: "goes home", send: nav("cd") };
      if (to.startsWith("~/") && home) return { say: `goes to ${to}`, send: nav(`cd ${q(home + to.slice(1))} --absolute`) };
      if (to.startsWith("/")) return { say: `goes to ${to}`, send: nav(`cd ${q(to)} --absolute`) };
      return { say: `goes to ${to}`, send: nav(`cd ${q(to)}`) };
    }
    if (!t) return { say: "/command · @handle message · #script · :keyword · shell" };
    if (t.startsWith(":")) {
      const rest = t.slice(1);
      const m = matchCommand(self ? `@${self.handle} ${rest}` : rest, commands, handles);
      if (!m) return { say: `no Bolt command :${rest.split(/\s/)[0]}` };
      return {
        say: `runs ${m.command.keyword} · ${m.command.targets.map((s) => `${s}=${m.bound[s] ? `@${m.bound[s]}` : "?"}`).join(" ")}`,
        send: () => void (self ? compose({ text: rest, self }) : board(rest)),
        keyword: m.command.keyword,
        echo: true,
      };
    }
    if (isScript(t)) {
      const { nodes, errors } = parseScript(t);
      if (errors[0]) return { say: `line ${errors[0].line}: ${errors[0].message}` };
      return {
        say: `script · ${nodes.length} node${nodes.length === 1 ? "" : "s"}${thisTag ? ` · ${thisTag}` : ""}`,
        send: () => void (self ? compose({ text: t, self }) : board(t)),
      };
    }
    const bolt = t.match(/^@bolt(?:\s+|$)([\s\S]*)/);
    if (bolt) {
      const ask = bolt[1].trim();
      if (!ask) return { say: "say what @bolt should do" };
      const { to } = parsePost(ask, handles);
      const forks = targets.find((t) => t.handle === to)?.members[0]?.sessionId;
      return { say: forks ? `forks @${to}'s claude to do it` : to ? `asks a new claude in @${to} to do it` : "asks a new claude to do it", send: () => void chatBolt(ask), echo: true };
    }
    if (t.startsWith("@")) {
      const post = parsePost(t, handles);
      if (!post.to) return { say: "address it with @handle" };
      return { say: `to ${post.tos.map((h) => `@${h}`).join(", ")}`, send: () => void board(t) };
    }
    if (t.startsWith("/")) {
      const rest = t.slice(1);
      const word = rest.split(/\s/)[0];
      if (!word) return { say: "name a command" };
      // Running jobs stay: their Cancel and Continue live on the card.
      if (rest === "clear")
        return {
          say: "clears the thread",
          send: () => {
            setThread((xs) => xs.filter((e) => e.kind === "job" && e.status === "running"));
            run("clear");
          },
        };
      const fnd = rest.match(/^finder(?:\s+(.+))?$/);
      if (fnd) {
        const open = () => {
          closeFinders();
          post({ id: nextId(), kind: "finder", n: 0, done: false });
        };
        const want = fnd[1]?.trim();
        if (!want) return { say: "opens the finder", send: open };
        const marks: Record<string, string> = settings?.bookmarks ?? {};
        const names = Object.keys(marks).sort((a, b) => a.localeCompare(b));
        const name = names.includes(want) ? want : finderMatches(names, want)[0];
        if (!name) return { say: `no bookmark ${want}` };
        const path = marks[name];
        return {
          say: `opens the finder at ${name} · ${path}`,
          send: () => {
            open();
            void navigateInPalette(() => run(`cd ${JSON.stringify(path)} --absolute`));
          },
        };
      }
      if (registry.has(word)) return { say: `runs ${word}`, send: () => runOrClose(rest), echo: true };
      if (`/${word}` in custom) return { say: `runs /${word}`, send: () => runOrClose(t), echo: true };
      return { say: `no command /${word}` };
    }
    return { say: "types into a terminal", send: () => runOrClose(`:${t}`), echo: true, note: "sent to the terminal" };
  })();

  const say = thisTag && text.includes("{this}") && !plan.say.includes("{this}") ? `${plan.say} · ${thisTag}` : plan.say;
  const lead = plan.keyword ? (new RegExp(`^\\s*:?${plan.keyword}(?=\\s|$)`).exec(text)?.[0].length ?? 0) : 0;
  const pending = useRef<{ id: string; startedAt: number; ran: boolean } | null>(null);

  const send = () => {
    if (!plan.send) return;
    if (plan.echo) {
      const id = nextId();
      post({ id: nextId(), kind: "say", from: ME, text: text.trim(), to: self && !text.trim().startsWith("@") ? self.handle : undefined });
      post({ id, kind: "result", cmd: text.trim(), items: [], done: false, note: plan.note });
      pending.current = { id, startedAt: Date.now(), ran: false };
    }
    plan.send();
    setText("");
    refocus();
  };

  // Palette results are one shared record, so a run keeps only the items stamped after it started.
  useEffect(() => {
    const p = pending.current;
    if (!p) return;
    if (loading) {
      p.ran = true;
      return;
    }
    if (!p.ran) return;
    pending.current = null;
    settleResult({ id: p.id, items: results.filter((r) => (r.id ?? 0) >= p.startedAt) });
  }, [results, loading]);

  // A command that opens a tab or a terminal takes focus when it lands, after the send.
  useEffect(() => {
    if (!loading) refocus();
  }, [loading]);

  const pinned = useRef<string | null>(null);

  useEffect(() => {
    const mine = thread.findLast((e) => (e.kind === "say" && e.from === ME) || e.kind === "finder");
    if (!mine || mine.id === pinned.current) return;
    const opening = pinned.current === null;
    pinned.current = mine.id;
    const log = logRef.current;
    const el = log?.querySelector<HTMLElement>(`[data-entry="${mine.id}"]`);
    if (!log || !el) return;
    log.scrollBy({ top: el.getBoundingClientRect().top - log.getBoundingClientRect().top - 16, behavior: opening ? "instant" : "smooth" });
  }, [thread]);

  // Typing re-renders this component, so the thread is memoized and capped or every keystroke redraws it.
  const log = useMemo(
    () =>
      thread.slice(-SHOWN).map((e) => (
            <div key={e.id} data-entry={e.id} className="flex flex-col">
            {e.kind === "job" ? (
              <JobCard entry={e} now={now} />
            ) : e.kind === "result" ? (
              <ResultCard entry={e} onRunCommand={(c: string) => runRef.current(c)} metadata={metadata} />
            ) : e.kind === "choice" ? (
              <ChoiceCard entry={e} />
            ) : e.kind === "finder" ? (
              <FinderCard
                entry={e}
                onRunCommand={(...cmds: string[]) =>
                  void navigateInPalette(async () => {
                    for (const c of cmds) await runRef.current(c);
                  })
                }
              />
            ) : e.kind === "spawn" ? (
              <button
                onClick={() => reveal({ cwd: e.cwd, sessionId: e.sessionId })}
                className="self-start flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] cursor-pointer hover:bg-white/20"
                style={{ background: "rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.72)" }}
              >
                <TerminalIcon size={12} weight="bold" />
                started a terminal in <span className="font-medium text-white">@{e.handle}</span> — open it
              </button>
            ) : (
              <PostCard entry={e} handle={handleOf.get(e.from)} />
            )}
            </div>
          )),
    [thread, now, metadata?.ports, handleOf, reveal],
  );

  const frame =
    [...(settings?.tabs || []), ...(settings?.pinned || [])].map(normalizeTab).find((t) => t.path === settings?.directory)?.color ||
    "#3f3f46";

  const empty = thread.length === 0;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !settings?.directory || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const card = document.querySelector<HTMLElement>(`[data-tab-path="${CSS.escape(settings.directory)}"]`);
    if (!card?.offsetHeight) return;
    const c = card.getBoundingClientRect();
    const r = root.getBoundingClientRect();
    if (c.bottom <= r.top || c.top >= r.bottom) return;
    const from = `inset(${c.top - r.top}px ${r.right - c.right}px ${r.bottom - c.bottom}px ${c.left - r.left}px round 10px)`;
    const easing = getComputedStyle(root).getPropertyValue("--ease-snap").trim() || "ease-out";
    root.animate([{ clipPath: from }, { clipPath: "inset(0 round 24px)" }], { duration: 120, easing });
  }, []);

  return (
    <div
      ref={rootRef}
      className="absolute inset-2 z-40 flex flex-col p-3 rounded-3xl shadow-2xl"
      style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${frame} 45%, black), color-mix(in srgb, ${frame} 80%, black))`, color: "#fff" }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          close();
        }
      }}
    >
      {loading && <span aria-hidden className="charge-sweep" />}
      <div className="flex items-center px-2 pb-2">
        <span className="text-[10px] uppercase tracking-wide font-semibold text-white/70 flex-shrink-0">{self ? `@${self.handle}` : "Bolt"}</span>
        {selfPath && (
          <span className="ml-2 min-w-0 truncate text-[10px] text-white/50" title={selfPath}>
            {selfPath}
          </span>
        )}
        <button onClick={close} aria-label="Close" className="ml-auto p-1 rounded-full cursor-pointer hover:bg-white/20">
          <XIcon size={14} weight="bold" />
        </button>
      </div>
      <div
        ref={logRef}
        className="flex-1 min-h-0 overflow-y-auto rounded-2xl" style={{ background: "var(--theme-bg)" }}>
        <div className="mx-auto w-full max-w-[720px] px-4 pt-4 pb-[100vh] flex flex-col gap-3">
          {empty && <div className="text-xs leading-5 text-white/70">/ runs a command or a Bolt command, @handle posts to a terminal, # runs a script, : types into a terminal.</div>}
          {log}
        </div>
      </div>
      <div ref={inputWrapRef} className="mt-2 flex-shrink-0 flex flex-col gap-2 rounded-2xl px-2 pt-2 pb-2.5" style={WELL}>
        <ScriptEditor
          value={text}
          onChange={setText}
          targets={["this"]}
          commands={menu}
          scripts={scriptMenu}
          lead={lead}
          onEnter={send}
          onTab={completeFolder}
          showErrors={false}
          autoFocus
          minHeight={44}
          placeholder="/command, @handle message, #script, :keyword, or a shell command"
          boxStyle={{ background: "transparent" }}
          fg="#fff"
          nodeColor={PREFIX_COLORS["#"]}
          menuUp
        />
        <div className="flex items-center gap-2 px-2">
          <span className={`flex-1 min-w-0 truncate text-[11px] ${plan.send || !text.trim() ? "text-white/70" : "text-rose-200"}`} title={say}>{say}</span>
          <button
            onClick={send}
            disabled={!plan.send}
            aria-label="Send"
            className="flex-shrink-0 flex items-center justify-center w-8 h-8 rounded-full cursor-pointer disabled:opacity-40 disabled:cursor-default"
            style={{ background: "#fff", color: frame }}
          >
            <ArrowUpIcon size={16} weight="bold" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const BoltPalette: React.FC<Props> = (props) => {
  const [open, setOpen] = useAtom(boltPaletteAtom);
  if (!open) return null;
  return <Palette key={open.n} {...props} self={open.self} close={() => setOpen(null)} />;
};
