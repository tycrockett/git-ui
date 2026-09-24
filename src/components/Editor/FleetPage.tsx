import React, { useEffect, useMemo, useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  hubTargetsAtom,
  hubThreadAtom,
  ME,
  parsePost,
  revealMemberAtom,
  type HubEntry,
  type HubTarget,
} from "../../stores/fleetStore";
import { terminalStatusAtom, termBg } from "../../stores/editorStore";
import { boltCommandsAtom, continueApprovalAtom, submitBoltAtom } from "../../stores/boltCommandStore";
import { matchCommand } from "../../services/boltCommands/types";
import { KIND_MARK, MentionMenu, useMentionPicker } from "./useMentionPicker";

interface FleetPageProps {
  visible: boolean;
}

const TargetRow: React.FC<{ target: HubTarget }> = ({ target }) => {
  const member = target.members[0];
  const info = useAtomValue(terminalStatusAtom)[member?.sessionId ?? ""];
  const reveal = useSetAtom(revealMemberAtom);
  const openable = target.kind !== "group" && !!member;
  return (
    <div
      className={`flex items-center gap-1.5 min-w-0 py-0.5 rounded-[3px] ${target.kind === "terminal" ? "pl-4 pr-1" : "px-1"} ${openable ? "cursor-pointer hover:bg-[var(--theme-bg-hover)]" : ""}`}
      title={openable ? `Open ${target.label} — ${target.detail}` : `${target.label} — ${target.detail}`}
      onClick={() => openable && reveal({ cwd: member.cwd, sessionId: member.sessionId })}
    >
      {target.kind === "group" ? (
        <span className="flex-shrink-0 text-[9px]" style={{ color: "var(--theme-fg-faint)" }}>
          {KIND_MARK.group}
        </span>
      ) : (
        <span
          className={`flex-shrink-0 rounded-full ${info?.needsInput ? "terminal-needs-input" : ""}`}
          style={{
            width: 6,
            height: 6,
            background: member?.sessionId ? termBg(info?.status ?? "idle") : "transparent",
            border: member?.sessionId ? undefined : "1px dashed var(--theme-fg-faint)",
          }}
        />
      )}
      <span className="text-[11px] truncate" style={{ color: "var(--theme-accent)" }}>
        @{target.handle}
      </span>
      <span className="text-[10px] truncate min-w-0" style={{ color: "var(--theme-fg-faint)" }}>
        {target.detail}
      </span>
    </div>
  );
};

const JobCard: React.FC<{ entry: Extract<HubEntry, { kind: "job" }> }> = ({ entry }) => {
  const resume = useSetAtom(continueApprovalAtom);
  return (
  <div
    className="rounded-md text-xs overflow-hidden"
    style={{ border: "1px solid var(--theme-border)" }}
  >
    <div
      className="px-2.5 py-1.5 flex items-center gap-1.5"
      style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)" }}
    >
      <span className="text-[10px] uppercase tracking-wide">
        {entry.status === "running" ? (entry.run ? "running" : "orchestrating") : entry.status === "failed" ? "failed" : "done"}
      </span>
      <span className="truncate min-w-0" style={{ color: "var(--theme-fg-faint)" }}>
        {entry.run ? entry.ask : `→ @${entry.to}`}
      </span>
    </div>
    {entry.steps.map((s, i) => (
      <div key={i} className="px-2.5 py-1.5 flex flex-col gap-1" style={{ borderTop: "1px solid var(--theme-border)" }}>
        <div className="flex items-center gap-1.5">
          <span
            className="flex-shrink-0 rounded-full"
            style={{
              width: 6,
              height: 6,
              background:
                s.status === "done" ? "#22c55e" : s.status === "failed" ? "#fb7185" : s.status === "running" ? "var(--theme-accent)" : s.status === "waiting" ? "#fbbf24" : "var(--theme-fg-faint)",
            }}
          />
          <span className="truncate min-w-0" style={{ color: "var(--theme-accent)" }}>{s.label ?? `@${s.handle}`}</span>
          {s.status === "waiting" && (
            <button
              onClick={() => resume({ jobId: entry.id, at: i })}
              className="ml-auto px-2 py-0.5 rounded text-[10px] cursor-pointer"
              style={{ background: "var(--theme-accent)", color: "var(--theme-bg)" }}
            >
              Continue
            </button>
          )}
        </div>
        {s.reply && (
          <div className="whitespace-pre-wrap break-words pl-3" style={{ color: "var(--theme-fg-muted)" }}>
            {s.reply}
          </div>
        )}
      </div>
    ))}
    {entry.error && (
      <div className="px-2.5 py-1.5 text-[11px]" style={{ borderTop: "1px solid var(--theme-border)", color: "#fb7185" }}>
        {entry.error}
      </div>
    )}
  </div>
  );
};

export const FleetPage: React.FC<FleetPageProps> = ({ visible }) => {
  const thread = useAtomValue(hubThreadAtom);
  const targets = useAtomValue(hubTargetsAtom);
  const submit = useSetAtom(submitBoltAtom);
  const commands = useAtomValue(boltCommandsAtom);
  const reveal = useSetAtom(revealMemberAtom);
  const { text, reset, matches, sel, setSel, accept, onPickerKey, inputProps } = useMentionPicker(targets);
  const logRef = useRef<HTMLDivElement>(null);

  const handles = useMemo(() => targets.map((t) => t.handle), [targets]);
  const handleOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of targets) for (const mem of t.members) if (mem.sessionId) m.set(mem.sessionId, t.handle);
    return m;
  }, [targets]);
  const byHandle = useMemo(() => new Map(targets.map((t) => [t.handle, t])), [targets]);

  const plan = parsePost(text, handles);
  const run = matchCommand(text, commands, handles);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread.length]);

  const post = () => {
    const body = text.trim();
    if (!body) return;
    reset("");
    void submit(body);
  };

  return (
    <div
      className="absolute inset-0 flex"
      style={{ display: visible ? "flex" : "none", background: "var(--theme-bg)" }}
    >
      <div className="flex-1 flex flex-col min-w-0 items-center">
        <div ref={logRef} className="flex-1 min-h-0 w-full overflow-y-auto">
          <div className="mx-auto w-full max-w-[720px] px-4 py-4 flex flex-col gap-3">
            {thread.length === 0 && (
              <div className="text-xs" style={{ color: "var(--theme-fg-faint)" }}>
                Address a group, a workspace or one terminal with @handle. Name a second one in
                the same post and the hub asks it for you. Start with a Bolt command&apos;s keyword
                to run it.
              </div>
            )}
            {thread.map((e) =>
              e.kind === "job" ? (
                <JobCard key={e.id} entry={e} />
              ) : e.kind === "spawn" ? (
                <button
                  key={e.id}
                  onClick={() => reveal({ cwd: e.cwd, sessionId: e.sessionId })}
                  className="self-start rounded-md px-2.5 py-1 text-[11px] cursor-pointer text-left"
                  style={{ border: "1px dashed var(--theme-border)", color: "var(--theme-fg-faint)" }}
                >
                  started a terminal in <span style={{ color: "var(--theme-accent)" }}>@{e.handle}</span> — open it
                </button>
              ) : (
                <div key={e.id} className="flex flex-col gap-0.5">
                  {e.from !== ME && (
                    <span className="text-[10px]" style={{ color: e.kind === "ask" ? "#fbbf24" : "var(--theme-accent)" }}>
                      @{handleOf.get(e.from) ?? "terminal"}
                      {e.kind === "ask" && " · needs direction"}
                    </span>
                  )}
                  <div
                    className="rounded-md px-3 py-2 text-xs whitespace-pre-wrap break-words"
                    style={{
                      background: e.from === ME ? "var(--theme-bg-surface)" : "transparent",
                      border: e.from === ME ? undefined : "1px solid var(--theme-border)",
                      color: e.from === ME ? "var(--theme-fg)" : "var(--theme-fg-muted)",
                    }}
                  >
                    {e.text}
                  </div>
                </div>
              ),
            )}
          </div>
        </div>

        <div className="w-full flex-shrink-0" style={{ borderTop: "1px solid var(--theme-border)" }}>
          <div className="relative mx-auto w-full max-w-[720px] px-4 py-3">
            <MentionMenu matches={matches} sel={sel} setSel={setSel} accept={accept} />
            <textarea
              {...inputProps}
              onKeyDown={(e) => {
                if (onPickerKey(e)) return;
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); post(); }
              }}
              rows={2}
              placeholder="@handle …"
              className="w-full resize-none rounded-md px-3 py-2 text-xs outline-none"
              style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
            />
            {run ? (
              <div className="pt-1 text-[10px]" style={{ color: "var(--theme-fg-faint)" }}>
                runs {run.command.keyword}
                {run.command.targets.map((t) => ` · @${t}=${run.bound[t] ? `@${run.bound[t]}` : "?"}`).join("")}
              </div>
            ) : plan.to && (
              <div className="pt-1 text-[10px]" style={{ color: "var(--theme-fg-faint)" }}>
                to @{plan.to}
                {plan.refs.length > 0 && ` · hub asks ${plan.refs.map((r) => `@${r}`).join(", ")}`}
                {!byHandle.get(plan.to)?.members[0]?.sessionId && " · starts a terminal"}
              </div>
            )}
          </div>
        </div>
      </div>

      <div
        className="flex-shrink-0 flex flex-col gap-0.5 overflow-y-auto py-3 px-2"
        style={{ width: 200, borderLeft: "1px solid var(--theme-border)" }}
      >
        <span className="px-1 pb-1 text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
          {targets.length} addressable
        </span>
        {targets.map((t) => (
          <TargetRow key={t.handle} target={t} />
        ))}
      </div>
    </div>
  );
};
