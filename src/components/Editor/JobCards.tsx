import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAtomValue } from "jotai";
import { termInfoAtom } from "../../stores/editorStore";
import { CodeIcon, RobotIcon, TerminalWindowIcon, XIcon } from "@phosphor-icons/react";

const POLL_MS = 1500;

function elapsed(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

// One 300×180 card per subagent or async bash/eval job of the omp session in this terminal,
// stacked in a column right of the terminal frame: running ones, and settled ones for two
// minutes after (main.js agents:omp-jobs decides which). A subagent card is its transcript
// tail; a bash/eval card is its intent and command, then its output once omp delivers it.
// Polled only while the terminal shows.
// The × on a card hides it for as long as this terminal shows this session; the job keeps running.
export function JobCards({ termId, visible }: { termId: string; visible: boolean }) {
  const info = useAtomValue(termInfoAtom(termId));
  const session = info?.agent === "omp" ? info.agentResume : null;
  const [jobs, setJobs] = useState<OmpJob[]>([]);
  // Keyed with the start time too: bash job ids (bg_1, …) restart with each omp process.
  const [hidden, setHidden] = useState<{ session: string | null; keys: Set<string> }>({ session, keys: new Set() });
  const hiddenKeys = hidden.session === session ? hidden.keys : null;

  useEffect(() => {
    if (!session || !visible) return;
    let live = true;
    const poll = async () => {
      const next = await window.agents.ompJobs(session);
      if (live) setJobs(next);
    };
    void poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [session, visible]);

  const shown = jobs.filter((j) => !hiddenKeys?.has(`${j.kind}:${j.id}:${j.startedAt}`));
  if (!session || shown.length === 0) return null;
  return (
    <div className="shrink-0 w-[300px] min-h-0 flex flex-col gap-1.5 overflow-y-auto overflow-x-hidden">
      {shown.map((j) => {
        const key = `${j.kind}:${j.id}:${j.startedAt}`;
        return (
          <JobCard
            key={key}
            job={j}
            onRemove={() => setHidden({ session, keys: new Set(hiddenKeys).add(key) })}
          />
        );
      })}
    </div>
  );
}

function JobCard({ job, onRemove }: { job: OmpJob; onRemove: () => void }) {
  const body = useRef<HTMLDivElement>(null);
  // Follows the tail unless the reader scrolled up.
  const pinned = useRef(true);
  const size = job.events?.length ?? 0;
  useLayoutEffect(() => {
    const el = body.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [size, job.output]);

  const Icon = job.kind === "agent" ? RobotIcon : job.kind === "bash" ? TerminalWindowIcon : CodeIcon;
  const running = job.status === "running";
  const time = elapsed((job.endedAt ?? Date.now()) - job.startedAt);

  return (
    <div
      className="shrink-0 w-[300px] h-[180px] rounded-md flex flex-col overflow-hidden text-[11px]"
      style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)", opacity: running ? 1 : 0.7 }}
    >
      <div className="shrink-0 h-6 px-2 flex items-center gap-1.5" style={{ borderBottom: "1px solid var(--theme-border)" }}>
        <Icon size={12} weight="bold" className="shrink-0" style={{ color: "var(--theme-fg-muted)" }} />
        <span className="truncate font-medium" title={job.label}>
          {job.label}
        </span>
        <span className="ml-auto shrink-0 flex items-center gap-1" style={{ color: "var(--theme-fg-muted)" }} title={job.status}>
          <span
            className={`w-1.5 h-1.5 rounded-full ${running ? "animate-pulse" : ""}`}
            style={{
              background: running
                ? "var(--theme-accent)"
                : job.status === "completed"
                  ? "var(--theme-success, #98c379)"
                  : "var(--theme-error, #e06c75)",
            }}
          />
          {running ? time : `${job.status} · ${time}`}
        </span>
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={onRemove}
          title="Remove card (the job keeps running)"
          className="shrink-0 -mr-1 w-4 h-4 rounded flex items-center justify-center cursor-pointer hover:bg-[var(--theme-bg-hover)]"
          style={{ color: "var(--theme-fg-muted)" }}
        >
          <XIcon size={10} weight="bold" />
        </button>
      </div>
      <div
        ref={body}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
        }}
        className="flex-1 min-h-0 overflow-y-auto px-2 py-1 leading-[1.4]"
      >
        {job.kind === "agent" ? (
          (job.events ?? []).map((e, i) =>
            e.kind === "tool" ? (
              <div key={i} className="truncate" style={{ color: "var(--theme-fg-muted)" }} title={e.text}>
                <span className="font-mono">{e.tool}</span>
                {e.text && ` · ${e.text}`}
              </div>
            ) : (
              <div
                key={i}
                className="my-0.5 whitespace-pre-wrap break-words line-clamp-4"
                style={{ color: e.kind === "text" ? "var(--theme-fg)" : "var(--theme-fg-muted)", fontStyle: e.kind === "text" ? undefined : "italic" }}
              >
                {e.text}
              </div>
            ),
          )
        ) : (
          <>
            {job.intent && <div className="text-[12px] font-medium whitespace-pre-wrap break-words">{job.intent}</div>}
            {job.why && (
              <div className="mt-0.5 whitespace-pre-wrap break-words line-clamp-4" style={{ color: "var(--theme-fg-muted)" }}>
                {job.why}
              </div>
            )}
            <pre
              className="font-mono whitespace-pre-wrap break-all line-clamp-2 mt-1 m-0 text-[10px]"
              style={{ color: "var(--theme-fg-muted)" }}
              title={job.command}
            >
              {job.command}
            </pre>
            {job.output ? (
              <pre className="font-mono whitespace-pre-wrap break-words mt-1 m-0">{job.output}</pre>
            ) : (
              running && <div className="mt-1 italic" style={{ color: "var(--theme-fg-muted)" }}>Output shows when it finishes.</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
