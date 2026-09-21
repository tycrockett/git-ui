import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { PlayIcon, PauseIcon, StopIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { settingsAtom } from "../../stores/directoryStore";
import { terminalStatusAtom } from "../../stores/editorStore";
import {
  agentsGroupAtom,
  liveRunAtom,
  resumeLaneAtom,
  runsAtom,
  setRunStatusAtom,
  startRunAtom,
  workflowsAtom,
} from "../../stores/workflowStore";
import type { Lane, Step, Workflow } from "../../services/workflow/runner";
import { WorkflowCanvas } from "./WorkflowCanvas";

const BRIEF_POLL_MS = 4000;

const newStep = (kind: Step["kind"], n: number): Step => {
  const id = `${kind}${n}`;
  if (kind === "send") return { id, kind, target: "lane", text: "" };
  if (kind === "judge") return { id, kind, prompt: "", reads: ["lane"], returns: ["verdict"] };
  if (kind === "fanout") return { id, kind, from: "ready", body: "" };
  return { id, kind, say: "" };
};

export function AgentsTab({ visible }: { visible: boolean }) {
  return (
    <div className="absolute inset-0" style={{ display: visible ? "block" : "none" }}>
      <AgentsTabInner />
    </div>
  );
}

function AgentsTabInner() {
  const [settings, setSettings] = useAtom(settingsAtom);
  const [workflows, setWorkflows] = useAtom(workflowsAtom);
  const runs = useAtomValue(runsAtom);
  const live = useAtomValue(liveRunAtom);
  const status = useAtomValue(terminalStatusAtom);
  const startRun = useSetAtom(startRunAtom);
  const setRunStatus = useSetAtom(setRunStatusAtom);
  const resumeLane = useSetAtom(resumeLaneAtom);

  const [mode, setMode] = useState<"run" | "build">("run");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [selectedStep, setSelectedStep] = useState<string | null>(null);
  const [repo, setRepo] = useState(settings.directory);
  const [group, setGroup] = useAtom(agentsGroupAtom);

  const run = live ?? runs[runs.length - 1] ?? null;
  const workflowId = pickedId ?? run?.workflowId ?? workflows[0]?.id ?? null;
  const workflow = workflows.find((w) => w.id === workflowId) ?? null;
  const shown = mode === "run" && run ? workflows.find((w) => w.id === run.workflowId) ?? workflow : workflow;

  const tabs = useMemo(
    () => [...(settings.pinned || []), ...(settings.tabs || [])].filter((t) => t?.path),
    [settings.pinned, settings.tabs],
  );

  const patch = useCallback(
    (wf: Workflow) => setWorkflows(workflows.map((w) => (w.id === wf.id ? wf : w))),
    [setWorkflows, workflows],
  );

  const blocked = useMemo(
    () => Object.values(run?.lanes ?? {}).filter((l) => l.state === "blocked"),
    [run],
  );

  // Only the blocked lanes are asked what they are blocked on, and only while the panel
  // is open -- the run itself never needs this, the reader does.
  const [questions, setQuestions] = useState<Record<string, string>>({});
  const blockedKey = blocked.map((l) => l.branch).join(",");
  useEffect(() => {
    if (!blocked.length) {
      setQuestions({});
      return;
    }
    let cancelled = false;
    const read = async () => {
      const next: Record<string, string> = {};
      for (const lane of blocked) {
        const pid = lane.sessionId ? status[lane.sessionId]?.claudePid : null;
        if (!pid) continue;
        const brief = await window.claude.sessionBrief(pid);
        const q = brief?.pendingQuestion?.question;
        if (q) next[lane.branch] = q;
      }
      if (!cancelled) setQuestions(next);
    };
    void read();
    const id = setInterval(read, BRIEF_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [blockedKey, status]);

  const openLaneTerminal = (lane: Lane) => setSettings({ ...settings, directory: lane.path });

  return (
    <div className="w-full h-full flex flex-col" style={{ background: "var(--theme-bg)" }}>
      <div
        className="flex items-center gap-2 px-3 py-2 text-[11px] flex-shrink-0"
        style={{ borderBottom: "1px solid var(--theme-border)", color: "var(--theme-fg-muted)" }}
      >
        <Segmented value={mode} onChange={setMode} />
        <select
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          className="px-1.5 py-0.5 rounded"
          style={{ background: "var(--theme-bg-hover)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
        >
          {tabs.map((t) => (
            <option key={t.path} value={t.path}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          className="px-1.5 py-0.5 rounded"
          style={{ background: "var(--theme-bg-hover)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
        >
          <option value="">no group</option>
          {(settings.groups || []).map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <select
          value={workflowId ?? ""}
          onChange={(e) => setPickedId(e.target.value || null)}
          className="px-1.5 py-0.5 rounded"
          style={{ background: "var(--theme-bg-hover)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
        >
          <option value="">no workflow</option>
          {workflows.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>

        <div className="ml-auto flex items-center gap-1.5">
          {run && run.status !== "done" ? (
            <>
              <span style={{ color: "var(--theme-fg-faint)" }}>{run.status}</span>
              <Icon
                title={run.status === "running" ? "Pause" : "Resume"}
                onClick={() => setRunStatus({ runId: run.id, status: run.status === "running" ? "paused" : "running" })}
              >
                {run.status === "running" ? <PauseIcon size={13} /> : <PlayIcon size={13} />}
              </Icon>
              <Icon title="Stop" onClick={() => setRunStatus({ runId: run.id, status: "done" })}>
                <StopIcon size={13} />
              </Icon>
            </>
          ) : (
            <Icon
              title="Run"
              onClick={() => workflowId && repo && startRun({ workflowId, repoPath: repo, group: group || repo })}
            >
              <PlayIcon size={13} />
            </Icon>
          )}
        </div>
      </div>

      {blocked.length > 0 && (
        <div className="px-3 py-2 flex-shrink-0" style={{ borderBottom: "1px solid var(--theme-border)" }}>
          <div className="text-[10px] mb-1" style={{ color: "var(--theme-warning, #e5c07b)" }}>
            Needs you
          </div>
          {blocked.map((lane) => (
            <div key={lane.branch} className="flex items-center gap-2 text-[11px] py-0.5">
              <span style={{ color: "var(--theme-fg)" }}>{lane.branch}</span>
              <span className="truncate" style={{ color: "var(--theme-fg-muted)" }}>
                {questions[lane.branch] || run?.alerts.find((a) => a.branch === lane.branch)?.text || lane.cursor}
              </span>
              <div className="ml-auto flex gap-1.5 flex-shrink-0">
                <Btn onClick={() => openLaneTerminal(lane)}>Open</Btn>
                {run && <Btn onClick={() => resumeLane({ runId: run.id, branch: lane.branch })}>Retry</Btn>}
                {run && <Btn onClick={() => resumeLane({ runId: run.id, branch: lane.branch, skip: true })}>Skip</Btn>}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        <div className="w-44 flex-shrink-0 overflow-auto py-2" style={{ borderRight: "1px solid var(--theme-border)" }}>
          <div className="flex items-center px-2 pb-1 text-[10px]" style={{ color: "var(--theme-fg-faint)" }}>
            Library
            <button
              className="ml-auto"
              title="New workflow"
              onClick={() => {
                const wf: Workflow = { id: `wf-${Date.now()}`, name: "Untitled", steps: [], edges: [] };
                setWorkflows([...workflows, wf]);
                setPickedId(wf.id);
                setMode("build");
              }}
            >
              <PlusIcon size={12} />
            </button>
          </div>
          {workflows.map((w) => (
            <button
              key={w.id}
              onClick={() => setPickedId(w.id)}
              className="w-full text-left px-2 py-1 text-[11px] truncate"
              style={{
                background: w.id === workflowId ? "var(--theme-bg-hover)" : "transparent",
                color: w.id === workflowId ? "var(--theme-fg)" : "var(--theme-fg-muted)",
              }}
            >
              {w.name}
            </button>
          ))}
        </div>

        <div className="flex-1 min-w-0 relative">
          {shown ? (
            <WorkflowCanvas
              workflow={shown}
              run={mode === "run" ? run : null}
              editable={mode === "build"}
              selectedId={selectedStep}
              onSelect={setSelectedStep}
              onChange={patch}
            />
          ) : (
            <div className="h-full flex items-center justify-center text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
              No workflow. Make one in Build.
            </div>
          )}
        </div>

        {mode === "build" && shown && (
          <Inspector
            workflow={shown}
            stepId={selectedStep}
            onChange={patch}
            onAdd={(kind) => patch({ ...shown, steps: [...shown.steps, newStep(kind, shown.steps.length + 1)] })}
            onDelete={(id) =>
              patch({
                ...shown,
                steps: shown.steps.filter((s) => s.id !== id),
                edges: shown.edges.filter((e) => e.from !== id && e.to !== id),
              })
            }
          />
        )}
      </div>

      <HubPane cwd={repo} runId={run?.id ?? null} />
    </div>
  );
}

function Segmented({ value, onChange }: { value: "run" | "build"; onChange: (v: "run" | "build") => void }) {
  return (
    <div className="flex rounded overflow-hidden" style={{ border: "1px solid var(--theme-border)" }}>
      {(["run", "build"] as const).map((m) => (
        <button
          key={m}
          onClick={() => onChange(m)}
          className="px-2 py-0.5"
          style={{
            background: value === m ? "var(--theme-bg-hover)" : "transparent",
            color: value === m ? "var(--theme-fg)" : "var(--theme-fg-faint)",
          }}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

const Icon = ({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) => (
  <button title={title} onClick={onClick} className="p-1 rounded" style={{ color: "var(--theme-fg-muted)" }}>
    {children}
  </button>
);

const Btn = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <button
    onClick={onClick}
    className="px-1.5 rounded text-[10px]"
    style={{ background: "var(--theme-bg-hover)", color: "var(--theme-fg-muted)" }}
  >
    {children}
  </button>
);

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block mb-2">
      <div className="text-[10px] mb-0.5" style={{ color: "var(--theme-fg-faint)" }}>
        {label}
      </div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={label === "prompt" ? 5 : 2}
        className="w-full px-1.5 py-1 rounded text-[11px] resize-none"
        style={{ background: "var(--theme-bg-hover)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
      />
    </label>
  );
}

function Inspector({
  workflow,
  stepId,
  onChange,
  onAdd,
  onDelete,
}: {
  workflow: Workflow;
  stepId: string | null;
  onChange: (wf: Workflow) => void;
  onAdd: (kind: Step["kind"]) => void;
  onDelete: (id: string) => void;
}) {
  const step = workflow.steps.find((s) => s.id === stepId) ?? null;
  const put = (next: Step) =>
    onChange({ ...workflow, steps: workflow.steps.map((s) => (s.id === next.id ? next : s)) });

  return (
    <div className="w-60 flex-shrink-0 overflow-auto p-2" style={{ borderLeft: "1px solid var(--theme-border)" }}>
      <div className="flex gap-1 mb-3">
        {(["send", "judge", "fanout", "pause"] as const).map((k) => (
          <Btn key={k} onClick={() => onAdd(k)}>
            + {k}
          </Btn>
        ))}
      </div>
      <Field label="workflow name" value={workflow.name} onChange={(name) => onChange({ ...workflow, name })} />
      {!step ? (
        <div className="text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
          Pick a step to edit it. Drag between handles to connect two.
        </div>
      ) : (
        <>
          <div className="flex items-center mb-2 text-[11px]" style={{ color: "var(--theme-fg)" }}>
            {step.id}
            <span className="ml-1" style={{ color: "var(--theme-fg-faint)" }}>
              {step.kind}
            </span>
            <button className="ml-auto" title="Delete step" onClick={() => onDelete(step.id)}>
              <TrashIcon size={12} />
            </button>
          </div>
          {step.kind === "send" && (
            <>
              <Field label="text" value={step.text} onChange={(text) => put({ ...step, text })} />
              <Field
                label="target (hub | lane)"
                value={step.target}
                onChange={(v) => put({ ...step, target: v.trim() === "hub" ? "hub" : "lane" })}
              />
            </>
          )}
          {step.kind === "judge" && (
            <>
              <Field label="prompt" value={step.prompt} onChange={(prompt) => put({ ...step, prompt })} />
              <Field
                label="reads (hub, lane)"
                value={step.reads.join(", ")}
                onChange={(v) =>
                  put({
                    ...step,
                    reads: v.split(",").map((x) => (x.trim() === "hub" ? "hub" : "lane")),
                  })
                }
              />
              <Field
                label="returns"
                value={step.returns.join(", ")}
                onChange={(v) => put({ ...step, returns: v.split(",").map((x) => x.trim()).filter(Boolean) })}
              />
            </>
          )}
          {step.kind === "fanout" && (
            <>
              <Field label="from (a list var)" value={step.from} onChange={(from) => put({ ...step, from })} />
              <Field label="body (step id)" value={step.body} onChange={(body) => put({ ...step, body })} />
            </>
          )}
          {step.kind === "pause" && <Field label="say" value={step.say} onChange={(say) => put({ ...step, say })} />}
          <div className="text-[10px] mt-3 mb-1" style={{ color: "var(--theme-fg-faint)" }}>
            edges out
          </div>
          {workflow.edges
            .filter((e) => e.from === step.id)
            .map((e, i) => (
              <div key={i} className="flex items-center gap-1 text-[11px] py-0.5">
                <span style={{ color: "var(--theme-fg-muted)" }}>→ {e.to}</span>
                <input
                  value={e.when ?? ""}
                  placeholder="when"
                  onChange={(ev) =>
                    onChange({
                      ...workflow,
                      edges: workflow.edges.map((x) =>
                        x === e ? { ...x, when: ev.target.value || undefined } : x,
                      ),
                    })
                  }
                  className="w-16 px-1 rounded text-[10px]"
                  style={{ background: "var(--theme-bg-hover)", color: "var(--theme-fg)" }}
                />
                <button
                  className="ml-auto"
                  onClick={() => onChange({ ...workflow, edges: workflow.edges.filter((x) => x !== e) })}
                >
                  <TrashIcon size={11} />
                </button>
              </div>
            ))}
        </>
      )}
    </div>
  );
}

// The hub's own session: a headless claude in the repo, with Bolt's tools, for the
// questions and interventions the runner has no opinion about.
function HubPane({ cwd, runId }: { cwd: string; runId: string | null }) {
  const [log, setLog] = useState<Array<{ role: string; text: string }>>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const session = useRef<string | null>(null);
  const job = useRef<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return window.agents.onEvent(({ jobId, event }) => {
      if (jobId !== job.current) return;
      if (event?.type === "system" && event?.session_id) session.current = event.session_id;
      else if (event?.type === "assistant") {
        const text = (event.message?.content || [])
          .filter((b: any) => b?.type === "text")
          .map((b: any) => b.text)
          .join("\n")
          .trim();
        if (text) setLog((l) => [...l, { role: "assistant", text }]);
      } else if (event?.type === "done") {
        job.current = null;
        setBusy(false);
        if (event.error) setLog((l) => [...l, { role: "error", text: String(event.error) }]);
      }
    });
  }, []);

  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [log.length]);

  const send = async () => {
    const prompt = draft.trim();
    if (!prompt || busy || !cwd) return;
    setDraft("");
    setLog((l) => [...l, { role: "user", text: prompt }]);
    setBusy(true);
    const id = `hub:${runId ?? "none"}:${Date.now()}`;
    job.current = id;
    const res = await window.agents.run(id, cwd, prompt, session.current);
    if (res?.error) {
      job.current = null;
      setBusy(false);
      setLog((l) => [...l, { role: "error", text: res.error as string }]);
    }
  };

  return (
    <div className="flex-shrink-0 flex flex-col" style={{ borderTop: "1px solid var(--theme-border)", maxHeight: 220 }}>
      <div className="flex-1 overflow-auto px-3 py-2 text-[11px] min-h-0">
        {log.length === 0 && (
          <div style={{ color: "var(--theme-fg-faint)" }}>
            Ask the hub about the run, or tell it what to do about a lane.
          </div>
        )}
        {log.map((m, i) => (
          <div key={i} className="mb-1.5 whitespace-pre-wrap" style={{ color: m.role === "user" ? "var(--theme-fg)" : m.role === "error" ? "#fb7185" : "var(--theme-fg-muted)" }}>
            {m.text}
          </div>
        ))}
        <div ref={end} />
      </div>
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void send();
          }
        }}
        rows={2}
        placeholder={busy ? "thinking…" : "Message the hub"}
        className="w-full px-3 py-2 text-[11px] resize-none"
        style={{ background: "var(--theme-bg)", color: "var(--theme-fg)", borderTop: "1px solid var(--theme-border)" }}
      />
    </div>
  );
}
