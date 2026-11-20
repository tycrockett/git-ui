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
  ME,
  openHopAtom,
  pickChoiceAtom,
  type HubEntry,
  type HubStep,
} from "../../stores/fleetStore";
import { settingsAtom } from "../../stores/directoryStore";
import { Results } from "../SwitchResults";
import { cancelJobAtom, continueApprovalAtom, isScript, replyBoltAtom } from "../../stores/boltCommandStore";
import { paint, PREFIX_COLORS } from "../Editor/ScriptEditor";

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
