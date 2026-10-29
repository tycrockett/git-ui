import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  BookmarkSimpleIcon,
  ChatCircleTextIcon,
  FolderIcon,
  FolderOpenIcon,
  CheckCircleIcon,
  CircleIcon,
  CodeIcon,
  GitForkIcon,
  HandPalmIcon,
  LightningIcon,
  PauseCircleIcon,
  SpinnerIcon,
  TerminalIcon,
  XCircleIcon,
  type Icon,
} from "@phosphor-icons/react";
import {
  finderFoldersAtom,
  finderMatches,
  finderQueryAtom,
  hubTargetsAtom,
  hubThreadAtom,
  ME,
  openHopAtom,
  parsePost,
  pickChoiceAtom,
  revealMemberAtom,
  type HubEntry,
  type HubStep,
  type HubTarget,
} from "../../stores/fleetStore";
import { terminalStatusAtom, termBg } from "../../stores/editorStore";
import { settingsAtom } from "../../stores/directoryStore";
import { Results } from "../SwitchResults";
import { boltCommandsAtom, cancelJobAtom, continueApprovalAtom, isScript, replyBoltAtom, submitBoltAtom } from "../../stores/boltCommandStore";
import { matchCommand, parseScript } from "../../services/boltCommands/types";
import { paint, ScriptEditor, PREFIX_COLORS } from "./ScriptEditor";
import { KIND_MARK } from "./useMentionPicker";

type Job = Extract<HubEntry, { kind: "job" }>;
type Status = HubStep["status"] | Job["status"];

const FG = "#fff";
const MUTED = "rgba(255,255,255,0.72)";
const FAINT = "rgba(255,255,255,0.5)";
const PANEL = "var(--theme-bg-surface)";
const LINE = "rgba(255,255,255,0.1)";
const REPLY_LINES = 6;

const STATUS: Record<Status, { Icon: Icon; color: string; spin?: boolean }> = {
  pending: { Icon: CircleIcon, color: FAINT },
  running: { Icon: SpinnerIcon, color: FG, spin: true },
  waiting: { Icon: PauseCircleIcon, color: "var(--theme-warning, #e5c07b)" },
  done: { Icon: CheckCircleIcon, color: "var(--theme-success, #98c379)" },
  failed: { Icon: XCircleIcon, color: "var(--theme-error, #f87171)" },
};

const StatusIcon: React.FC<{ status: Status; size?: number }> = ({ status, size = 14 }) => {
  const { Icon, color, spin } = STATUS[status];
  return <Icon size={size} weight={spin ? "bold" : "fill"} className={`flex-shrink-0 ${spin ? "animate-spin" : ""}`} style={{ color }} />;
};

// One clock for every running card, so ten cards re-render once a second, not ten times.
export function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

const span = (from?: number, to?: number, now = Date.now()) => {
  if (!from) return "";
  const s = Math.max(0, Math.round(((to ?? now) - from) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

const Chip: React.FC<{ Icon: Icon; children: React.ReactNode; tone?: string }> = ({ Icon, children, tone = FG }) => (
  <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ background: "rgba(255,255,255,0.14)", color: tone }}>
    <Icon size={11} weight="bold" />
    {children}
  </span>
);

const Painted: React.FC<{ text: string }> = ({ text }) => (
  <div className="whitespace-pre-wrap break-words text-xs leading-5" style={{ color: FG, fontFamily: isScript(text) ? "var(--font-mono, ui-monospace, Menlo, monospace)" : undefined }}>
    {paint(text, null, FG, false, 0, undefined, { color: "#fff", fontWeight: 700, background: "rgba(0,0,0,0.35)", borderRadius: 30, padding: "4px 6px" })}
  </div>
);

const Reply: React.FC<{ text: string }> = ({ text }) => {
  const [open, setOpen] = useState(false);
  const lines = text.split("\n");
  const long = lines.length > REPLY_LINES;
  return (
    <div className="pl-6 text-[11px] leading-5" style={{ color: MUTED }}>
      <div className="whitespace-pre-wrap break-words">{long && !open ? lines.slice(0, REPLY_LINES).join("\n") : text}</div>
      {long && (
        <button onClick={() => setOpen(!open)} className="cursor-pointer underline underline-offset-2" style={{ color: FAINT }}>
          {open ? "show less" : "show all"}
        </button>
      )}
    </div>
  );
};

const Card: React.FC<{ running?: boolean; children: React.ReactNode }> = ({ running, children }) => (
  <div className="relative w-full max-w-[450px] rounded-2xl overflow-hidden" style={{ background: PANEL }}>
    {running && <div className="bolt-bar absolute top-0 left-0 h-[2px] w-1/3" style={{ background: FG }} />}
    {children}
  </div>
);

function jobKind(e: Job): { Icon: Icon; label: string } {
  if (!e.run) return { Icon: GitForkIcon, label: `fork → @${e.to}` };
  if (e.run === "board") return { Icon: CodeIcon, label: "script" };
  if (e.run.startsWith("@")) return { Icon: CodeIcon, label: `script · ${e.run}` };
  return { Icon: LightningIcon, label: `command · ${e.run}` };
}

export const JobCard: React.FC<{ entry: Job; now: number }> = ({ entry, now }) => {
  const resume = useSetAtom(continueApprovalAtom);
  const cancel = useSetAtom(cancelJobAtom);
  const openHop = useSetAtom(openHopAtom);
  const replyBolt = useSetAtom(replyBoltAtom);
  const waiting = entry.steps.some((s) => s.status === "waiting");
  const status: Status = entry.status === "running" && waiting ? "waiting" : entry.status;
  const kind = jobKind(entry);
  return (
    <Card running={entry.status === "running" && !waiting}>
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-2">
        {status !== "running" && <StatusIcon status={status} size={16} />}
        <Chip Icon={kind.Icon}>{kind.label}</Chip>
        <span className="ml-auto text-[10px] tabular-nums" style={{ color: FAINT }}>
          {waiting ? "waiting on you" : span(entry.startedAt, entry.endedAt, now)}
        </span>
        {entry.status === "running" && (
          <button
            onClick={() => cancel(entry.id)}
            className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer hover:bg-white/20"
            style={{ background: "rgba(255,255,255,0.14)", color: FG }}
          >
            Cancel
          </button>
        )}
        {entry.status !== "running" && entry.hop && (
          <button
            onClick={() => void openHop(entry.id)}
            className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer hover:bg-white/20"
            style={{ background: "rgba(255,255,255,0.14)", color: FG }}
          >
            Open in terminal
          </button>
        )}
      </div>
      {entry.run && (
        <div className="px-3 pb-2">
          <Painted text={entry.ask} />
        </div>
      )}
      {entry.steps.map((s, i) => (
        <div key={i} className="px-3 py-1.5 flex flex-col gap-1" style={{ borderTop: `1px solid ${LINE}` }}>
          <div className="flex items-center gap-2 min-w-0">
            <StatusIcon status={s.status} />
            <span className="truncate min-w-0 text-xs" style={{ color: FG }}>
              {s.label ?? `@${s.handle}`}
            </span>
            {s.status === "waiting" ? (
              <button
                onClick={() => resume({ jobId: entry.id, at: i })}
                className="ml-auto px-2.5 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer"
                style={{ background: FG, color: "var(--theme-accent)" }}
              >
                Continue
              </button>
            ) : (
              <span className="ml-auto text-[10px] tabular-nums flex-shrink-0" style={{ color: FAINT }}>
                {span(s.startedAt, s.endedAt, now)}
              </span>
            )}
          </div>
          {s.reply && <Reply text={s.reply} />}
        </div>
      ))}
      {entry.run === "bolt" && entry.hop && entry.status !== "running" && (
        <input
          placeholder="Reply…"
          onKeyDown={(ev) => {
            if (ev.key !== "Enter" || !ev.currentTarget.value.trim()) return;
            void replyBolt({ jobId: entry.id, text: ev.currentTarget.value });
            ev.currentTarget.value = "";
          }}
          className="w-full px-3 py-1.5 bg-transparent text-xs outline-none"
          style={{ borderTop: `1px solid ${LINE}`, color: FG }}
        />
      )}
      {entry.error && (
        <div
          className="px-3 py-2 text-[11px] flex items-start gap-2"
          style={{ borderTop: `1px solid ${LINE}`, color: FG, background: "color-mix(in srgb, var(--theme-error, #f87171) 30%, transparent)" }}
        >
          <XCircleIcon size={14} weight="fill" className="flex-shrink-0 mt-0.5" />
          <span className="whitespace-pre-wrap break-words">{entry.error}</span>
        </div>
      )}
    </Card>
  );
};

export const ResultCard: React.FC<{ entry: Extract<HubEntry, { kind: "result" }>; onRunCommand?: (cmd: string) => void; metadata?: any }> = ({
  entry,
  onRunCommand,
  metadata = {},
}) => {
  const settings = useAtomValue(settingsAtom);
  const since = useRef(Date.now());
  // A card keeps the status it printed, not whatever the repo shows now.
  const status = useMemo(() => Object.fromEntries(entry.items.filter((i) => i.type === "status").map((i) => [i.key, i.result])), [entry.items]);
  if (!entry.done)
    return (
      <span className="self-start text-[10px]" style={{ color: FAINT }}>
        running {entry.cmd}…
      </span>
    );
  if (!entry.items.length)
    return entry.note ? (
      <span className="self-start">
        <Chip Icon={TerminalIcon} tone={MUTED}>{entry.note}</Chip>
      </span>
    ) : null;
  return (
    <div className="self-start w-full max-w-[450px]">
      <Results since={since.current} query="" settings={settings} status={status} results={entry.items} metadata={metadata} onRunCommand={onRunCommand} />
    </div>
  );
};

export const ChoiceCard: React.FC<{ entry: Extract<HubEntry, { kind: "choice" }> }> = ({ entry }) => {
  const pick = useSetAtom(pickChoiceAtom);
  const accent = "var(--theme-accent)";
  return (
    <Card>
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-2 min-w-0">
        <Chip Icon={HandPalmIcon} tone={entry.done ? FG : "var(--theme-warning, #e5c07b)"}>
          {entry.done ? (entry.picked ? "answered" : "cancelled") : `${entry.title} · needs you`}
        </Chip>
        {entry.detail && (
          <span className="min-w-0 truncate text-[11px]" style={{ color: MUTED }} title={entry.detail}>
            {entry.detail}
          </span>
        )}
      </div>
      {entry.options.map((o) => {
        const chosen = entry.picked === o.key;
        const tone = o.tone ?? accent;
        return (
          <button
            key={o.key}
            disabled={entry.done}
            onClick={() => pick({ id: entry.id, key: o.key })}
            title={o.hint}
            className={`w-full px-3 py-1.5 flex items-center gap-2 min-w-0 text-left ${entry.done ? "" : "cursor-pointer hover:bg-white/10"}`}
            style={{
              borderTop: `1px solid ${LINE}`,
              opacity: entry.done && !chosen ? 0.4 : 1,
              background: chosen ? `color-mix(in srgb, ${tone} 24%, transparent)` : undefined,
            }}
          >
            {o.image && (
              <img
                src={o.image}
                alt=""
                className="animate-hint-pop flex-shrink-0 rounded"
                style={{ width: 96, height: 60, objectFit: "cover", objectPosition: "top left", border: `1px solid ${LINE}` }}
              />
            )}
            <kbd
              className="flex h-5 min-w-5 flex-shrink-0 items-center justify-center rounded-md border border-b-[3px] px-1 text-[10px] font-bold uppercase"
              style={{ background: PANEL, borderColor: `color-mix(in srgb, ${tone} 50%, ${LINE})`, color: tone }}
            >
              {o.key}
            </kbd>
            <span className="flex-shrink-0 text-xs font-semibold" style={{ color: FG }}>
              {o.label}
            </span>
            {o.hint && (
              <span className="min-w-0 truncate text-[11px]" style={{ color: FAINT }}>
                {o.hint}
              </span>
            )}
          </button>
        );
      })}
    </Card>
  );
};

export const FinderCard: React.FC<{ entry: Extract<HubEntry, { kind: "finder" }>; onRunCommand?: (...cmds: string[]) => void }> = ({ entry, onRunCommand }) => {
  const settings = useAtomValue(settingsAtom);
  const dir: string = settings?.directory ?? "";
  const bookmarks: Record<string, string> = settings?.bookmarks ?? {};
  const [folders, setFolders] = useAtom(finderFoldersAtom);
  const query = useAtomValue(finderQueryAtom);
  const shown = entry.done ? [] : finderMatches(folders, query);
  useEffect(() => {
    if (!dir || entry.done) return;
    let live = true;
    window.file
      .readdir(dir)
      .then((xs: { name: string; isDirectory: boolean }[]) => {
        if (live) setFolders(xs.filter((x) => x.isDirectory && !x.name.startsWith(".")).map((x) => x.name).sort((a, b) => a.localeCompare(b)));
      })
      .catch(() => live && setFolders([]));
    return () => {
      live = false;
    };
  }, [dir, entry.n, entry.done]);
  const row = (key: string, Icon: Icon, label: string, cd: string, hint?: string) => (
    <div key={key} className="group flex items-center min-w-0 hover:bg-white/10">
      <button
        onClick={() => onRunCommand?.(cd)}
        title={hint}
        className="flex-1 min-w-0 px-3 py-1 flex items-center gap-2 text-left text-xs cursor-pointer"
        style={{ color: FG }}
      >
        <Icon size={12} className="flex-shrink-0" style={{ color: MUTED }} />
        <span className="truncate">{label}</span>
        {hint && (
          <span className="min-w-0 truncate text-[11px]" style={{ color: FAINT }}>
            {hint}
          </span>
        )}
      </button>
      <button
        onClick={() => onRunCommand?.(cd, "tab")}
        className="flex-shrink-0 mr-2 px-1.5 rounded text-[10px] cursor-pointer opacity-0 group-hover:opacity-100 hover:bg-white/20"
        style={{ color: MUTED }}
      >
        + tab
      </button>
    </div>
  );
  const marks = Object.entries(bookmarks).sort(([a], [b]) => a.localeCompare(b));
  return (
    <Card>
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-2 min-w-0">
        <Chip Icon={FolderOpenIcon} tone={entry.done ? FG : "var(--theme-accent)"}>
          {entry.done ? "finder closed" : "finder"}
        </Chip>
        <span className="min-w-0 truncate text-[11px]" style={{ color: MUTED }} title={dir}>
          {dir}
        </span>
      </div>
      {!entry.done && (
        <>
          <div className="px-3 pb-2 text-[11px] leading-5" style={{ color: FAINT }}>
            folder name or cd &lt;path&gt; · .. · ~ · mkdir &lt;name&gt; · tab [&lt;folder&gt;] · bm &lt;name&gt; · bm add|rm &lt;name&gt; · exit
          </div>
          <div className="max-h-[280px] overflow-y-auto grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))]" style={{ borderTop: `1px solid ${LINE}` }}>
            {shown.length === 0 && (
              <div className="px-3 py-1.5 text-[11px]" style={{ color: FAINT }}>
                {query ? `no folders match ${query}` : "no folders"}
              </div>
            )}
            {shown.map((name) => row(name, FolderIcon, name, `cd ${JSON.stringify(name)}`))}
          </div>
          {marks.length > 0 && (
            <div className="max-h-[200px] overflow-y-auto" style={{ borderTop: `1px solid ${LINE}` }}>
              {marks.map(([name, path]) => row(`bm:${name}`, BookmarkSimpleIcon, name, `cd ${JSON.stringify(path)} --absolute`, path))}
            </div>
          )}
        </>
      )}
    </Card>
  );
};

const bubbleOf = (entry: Extract<HubEntry, { kind: "say" | "ask" }>) => {
  const text = entry.text.trimStart();
  if (entry.kind === "say" && entry.error) return "color-mix(in srgb, var(--theme-error, #e06c75) 84%, white)";
  const color = PREFIX_COLORS[text[0]];
  return color ? `color-mix(in srgb, ${color} 84%, black)` : "#3a3d42";
};

export const PostCard: React.FC<{ entry: Extract<HubEntry, { kind: "say" | "ask" }>; handle: string | undefined }> = ({ entry, handle }) => {
  const mine = entry.from === ME;
  const ask = entry.kind === "ask";
  return (
    <div className={`flex flex-col gap-1 ${mine ? "items-end" : "items-start"}`}>
      {!mine && (
        <Chip Icon={ask ? HandPalmIcon : ChatCircleTextIcon} tone={ask ? "var(--theme-warning, #e5c07b)" : FG}>
          {`@${handle ?? "terminal"}${ask ? " · needs you" : ""}`}
        </Chip>
      )}
      <div
        className="max-w-[450px] rounded-2xl px-3.5 py-2"
        style={{ background: mine ? bubbleOf(entry) : PANEL, boxShadow: ask ? "inset 0 0 0 1px var(--theme-warning, #e5c07b)" : undefined }}
      >
        {mine ? (
          <div className="font-bold"><Painted text={entry.kind === "say" && entry.to ? `@${entry.to} ${entry.text}` : entry.text} /></div>
        ) : (
          <div className="whitespace-pre-wrap break-words text-xs leading-5" style={{ color: MUTED }}>
            {entry.text}
          </div>
        )}
      </div>
    </div>
  );
};

const TargetRow: React.FC<{ target: HubTarget }> = ({ target }) => {
  const member = target.members[0];
  const info = useAtomValue(terminalStatusAtom)[member?.sessionId ?? ""];
  const reveal = useSetAtom(revealMemberAtom);
  const openable = target.kind !== "group" && !!member;
  return (
    <div
      className={`flex items-center gap-1.5 min-w-0 py-1 rounded-lg ${target.kind === "terminal" ? "pl-4 pr-1" : "px-1.5"} ${openable ? "cursor-pointer hover:bg-white/10" : ""}`}
      title={openable ? `Open ${target.label} — ${target.detail}` : `${target.label} — ${target.detail}`}
      onClick={() => openable && reveal({ cwd: member.cwd, sessionId: member.sessionId })}
    >
      {target.kind === "group" ? (
        <span className="flex-shrink-0 text-[9px]" style={{ color: FAINT }}>
          {KIND_MARK.group}
        </span>
      ) : (
        <span
          className={`flex-shrink-0 rounded-full ${info?.needsInput ? "terminal-needs-input" : ""}`}
          style={{
            width: 6,
            height: 6,
            background: member?.sessionId ? termBg(info?.status ?? "idle") : "transparent",
            border: member?.sessionId ? "1px solid rgba(255,255,255,0.6)" : `1px dashed ${FAINT}`,
          }}
        />
      )}
      <span className="text-[11px] truncate font-medium" style={{ color: FG }}>
        @{target.handle}
      </span>
      <span className="text-[10px] truncate min-w-0" style={{ color: FAINT }}>
        {target.detail}
      </span>
    </div>
  );
};

export const FleetPage: React.FC<{ visible: boolean }> = ({ visible }) => {
  const thread = useAtomValue(hubThreadAtom);
  const targets = useAtomValue(hubTargetsAtom);
  const commands = useAtomValue(boltCommandsAtom);
  const submit = useSetAtom(submitBoltAtom);
  const reveal = useSetAtom(revealMemberAtom);
  const [text, setText] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const now = useNow(visible && thread.some((e) => e.kind === "job" && e.status === "running"));

  const handles = useMemo(() => targets.map((t) => t.handle), [targets]);
  const handleOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of targets) for (const mem of t.members) if (mem.sessionId) m.set(mem.sessionId, t.handle);
    return m;
  }, [targets]);
  const byHandle = useMemo(() => new Map(targets.map((t) => [t.handle, t])), [targets]);
  const keywords = commands
    .filter((c) => c.keyword)
    .map((c) => ({ keyword: c.keyword, hint: [c.name, c.targets.map((s) => `@${s}`).join(" ")].filter(Boolean).join(" · ") }));

  const hint = (() => {
    const t = text.trim();
    if (!t) return { say: "@handle to post · a keyword to run a command · # for a script", ok: false };
    if (isScript(t)) {
      const { nodes, errors } = parseScript(t);
      if (errors[0]) return { say: `line ${errors[0].line}: ${errors[0].message}`, ok: false };
      return { say: `script · ${nodes.length} node${nodes.length === 1 ? "" : "s"}`, ok: true };
    }
    const run = matchCommand(t, commands, handles);
    if (run) return { say: `runs ${run.command.keyword} · ${run.command.targets.map((s) => `${s}=${run.bound[s] ? `@${run.bound[s]}` : "?"}`).join(" ")}`, ok: true };
    const plan = parsePost(t, handles);
    if (!plan.to) return { say: "address it with @handle", ok: false };
    const refs = plan.refs.length ? ` · hub asks ${plan.refs.map((r) => `@${r}`).join(", ")}` : "";
    const starts = plan.tos.some((h) => !byHandle.get(h)?.members[0]?.sessionId) ? " · starts a terminal" : "";
    return { say: `to ${plan.tos.map((h) => `@${h}`).join(", ")}${refs}${starts}`, ok: true };
  })();

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread.length]);

  const post = () => {
    const body = text.trim();
    if (!body || !hint.ok) return;
    setText("");
    void submit(body);
  };

  return (
    <div className="absolute inset-0 flex" style={{ display: visible ? "flex" : "none", background: "var(--theme-bg)", color: FG }}>
      <div className="flex-1 flex flex-col min-w-0 items-center">
        <div ref={logRef} className="flex-1 min-h-0 w-full overflow-y-auto">
          <div className="mx-auto w-full max-w-[720px] px-4 py-5 flex flex-col gap-3">
            {thread.length === 0 && (
              <div className="rounded-2xl px-4 py-3 text-xs leading-5" style={{ background: PANEL, color: MUTED }}>
                Address a group, a workspace or one terminal with @handle. Name a second one in the same post and the hub asks it for you. Start with a
                Bolt command&apos;s keyword to run it, or with # to run a script.
              </div>
            )}
            {thread.map((e) =>
              e.kind === "job" ? (
                <JobCard key={e.id} entry={e} now={now} />
              ) : e.kind === "result" ? (
                <ResultCard key={e.id} entry={e} />
              ) : e.kind === "choice" ? (
                <ChoiceCard key={e.id} entry={e} />
              ) : e.kind === "finder" ? (
                <FinderCard key={e.id} entry={e} />
              ) : e.kind === "spawn" ? (
                <button
                  key={e.id}
                  onClick={() => reveal({ cwd: e.cwd, sessionId: e.sessionId })}
                  className="self-start flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] cursor-pointer hover:bg-white/20"
                  style={{ background: "rgba(255,255,255,0.12)", color: MUTED }}
                >
                  <TerminalIcon size={12} weight="bold" />
                  started a terminal in <span className="font-medium" style={{ color: FG }}>@{e.handle}</span> — open it
                </button>
              ) : (
                <PostCard key={e.id} entry={e} handle={handleOf.get(e.from)} />
              ),
            )}
          </div>
        </div>

        <div className="w-full flex-shrink-0 px-4 pb-4">
          <div className="mx-auto w-full max-w-[720px] rounded-2xl p-2" style={{ background: PANEL }}>
            <ScriptEditor
              value={text}
              onChange={setText}
              targets={[]}
              keywords={keywords}
              onEnter={post}
              showErrors={false}
              minHeight={44}
              placeholder="@handle …, a command keyword, or #script"
              boxStyle={{ background: "transparent" }}
              fg={FG}
              nodeColor={PREFIX_COLORS["#"]}
              menuUp
            />
            <div className="px-2 pt-1 text-[10px]" style={{ color: hint.ok || !text.trim() ? FAINT : "var(--theme-error, #f87171)" }}>
              {hint.say}
            </div>
          </div>
        </div>
      </div>

      <div className="flex-shrink-0 overflow-y-auto py-4 pr-3" style={{ width: 220 }}>
        <div className="rounded-2xl p-2 flex flex-col gap-0.5" style={{ background: PANEL }}>
          <span className="px-1.5 pb-1 text-[10px] uppercase tracking-wide font-semibold" style={{ color: FAINT }}>
            {targets.length} addressable
          </span>
          {targets.map((t) => (
            <TargetRow key={t.handle} target={t} />
          ))}
        </div>
      </div>
    </div>
  );
};
