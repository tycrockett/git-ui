import { useRef, useCallback, useState } from "react";
import { useAtom } from "jotai";
import {
  flowAtom,
  selectedStepsAtom,
  flowSidebarWidthAtom,
  flowSidebarVisibleAtom,
  collectedAtom,
  toggleCollectedAtom,
  collectManyAtom,
  removeCollectedAtom,
  clearCollectedAtom,
  collectedPromptAtom,
  activeSessionAtom,
  hostTerminalAtom,
  isBrowsingAtom,
  askAboutStepsAtom,
  askModeAtom,
  viewedStepsAtom,
  toggleViewedAtom,
  openStepFileAtom,
  highlightAtom,
  highlightNoteAtom,
  type AskMode,
  type FlowStep,
} from "../../stores/flowStore";
import { splitFact, splitInferred, anchorTarget } from "../../services/flowText";
import { Prose } from "./FlowProse";
import { X, Copy, Trash, Plus, Check, ArrowSquareOut, PaperPlaneRight } from "@phosphor-icons/react";

export function FlowSidebar() {
  const [flow] = useAtom(flowAtom);
  const [selectedSteps] = useAtom(selectedStepsAtom);
  const [sidebarWidth, setSidebarWidth] = useAtom(flowSidebarWidthAtom);
  const [, closeSidebar] = useAtom(flowSidebarVisibleAtom);
  const [collected] = useAtom(collectedAtom);
  const [, toggleCollected] = useAtom(toggleCollectedAtom);
  const [, collectMany] = useAtom(collectManyAtom);
  const [, removeCollected] = useAtom(removeCollectedAtom);
  const [, clearCollected] = useAtom(clearCollectedAtom);
  const [prompt] = useAtom(collectedPromptAtom);
  const [, openStepFile] = useAtom(openStepFileAtom);
  const [active] = useAtom(activeSessionAtom);
  const [hostTerminal] = useAtom(hostTerminalAtom);
  const [browsing] = useAtom(isBrowsingAtom);
  const [, askAboutSteps] = useAtom(askAboutStepsAtom);
  const [askMode, setAskMode] = useAtom(askModeAtom);
  const [viewed] = useAtom(viewedStepsAtom);
  const [, toggleViewed] = useAtom(toggleViewedAtom);
  const [note] = useAtom(highlightNoteAtom);
  const [, setHighlight] = useAtom(highlightAtom);
  const resizeRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const handleResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      resizeRef.current = { startX: e.clientX, startWidth: sidebarWidth };
      const onMove = (ev: MouseEvent) => {
        if (!resizeRef.current) return;
        const delta = resizeRef.current.startX - ev.clientX;
        setSidebarWidth(Math.max(240, Math.min(600, resizeRef.current.startWidth + delta)));
      };
      const onUp = () => {
        resizeRef.current = null;
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [sidebarWidth, setSidebarWidth],
  );

  const stepNumber = useCallback(
    (id: string) => (flow ? flow.steps.findIndex((s) => s.id === id) + 1 : 0),
    [flow],
  );

  return (
    <div
      className="flex flex-shrink-0 h-full"
      style={{
        width: sidebarWidth,
        borderLeft: "1px solid var(--theme-border)",
        background: "var(--theme-bg)",
      }}
    >
      <div
        className="w-1 cursor-col-resize flex-shrink-0 hover:bg-[var(--theme-accent)]"
        style={{ transition: "background 150ms" }}
        onMouseDown={handleResizeStart}
      />
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        <div
          className="flex items-center justify-between px-3 py-2 flex-shrink-0"
          style={{ borderBottom: "1px solid var(--theme-border)" }}
        >
          <span className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>
            Flow
          </span>
          <button
            onClick={() => closeSidebar(false)}
            className="p-0.5 cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-muted)", borderRadius: 4 }}
            title="Hide sidebar"
          >
            <X size={14} />
          </button>
        </div>

        {note && (
          <div
            className="flex items-start gap-2 px-3 py-2 flex-shrink-0"
            style={{
              borderBottom: "1px solid var(--theme-border)",
              borderLeft: "2px solid var(--theme-info)",
              background: "var(--theme-bg-surface)",
            }}
          >
            <span className="text-[11px] leading-snug flex-1" style={{ color: "var(--theme-fg-muted)" }}>
              {note}
            </span>
            <button
              onClick={() => setHighlight(null)}
              className="p-0.5 cursor-pointer flex-shrink-0"
              style={{ color: "var(--theme-fg-faint)" }}
              title="Clear what Claude pointed at"
            >
              <X size={10} />
            </button>
          </div>
        )}

        <CollectedPanel
          tokens={[...collected]}
          prompt={prompt}
          onRemove={removeCollected}
          onClear={clearCollected}
        />

        <div className="flex-shrink-0" style={{ borderTop: "1px solid var(--theme-border)" }} />

        <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 flex flex-col gap-4">
          {selectedSteps.length === 0 ? (
            <div className="text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
              Click a step to see the files behind it. Cmd-click or drag to select several.
            </div>
          ) : (
            selectedSteps.map((step) => (
              <StepDetails
                key={step.id}
                step={step}
                number={stepNumber(step.id)}
                collected={collected}
                onToggle={toggleCollected}
                onCollectAll={() => collectMany(step.files)}
                onOpen={(file) => openStepFile({ file })}
                onOpenAnchor={(target) => openStepFile({ file: target.file, line: target.line })}
                isViewed={viewed.has(step.id)}
                onToggleViewed={() => toggleViewed(step.id)}
              />
            ))
          )}
        </div>

        {selectedSteps.length > 0 && (
          <AskPanel
            stepCount={selectedSteps.length}
            mode={askMode}
            onModeChange={setAskMode}
            blockedReason={
              browsing
                ? "You are viewing another session's flow"
                : !active
                  ? "Focus a Claude session to ask about a step"
                  : !hostTerminal
                    ? "That Claude is running outside Bolt, so there is no terminal to send to"
                    : null
            }
            onSend={(question) =>
              askAboutSteps({ steps: selectedSteps, question, mode: askMode })
            }
          />
        )}
      </div>
    </div>
  );
}

function AskPanel({
  stepCount,
  mode,
  onModeChange,
  blockedReason,
  onSend,
}: {
  stepCount: number;
  mode: AskMode;
  onModeChange: (mode: AskMode) => void;
  blockedReason: string | null;
  onSend: (question: string) => Promise<boolean> | boolean;
}) {
  const [question, setQuestion] = useState("");

  const send = useCallback(async () => {
    const q = question.trim();
    if (!q || blockedReason) return;
    // Clear straight away: the answer arrives in its own terminal, so leaving the
    // text behind just invites sending it twice.
    setQuestion("");
    await onSend(q);
  }, [question, blockedReason, onSend]);

  return (
    <div
      className="flex flex-col gap-1.5 px-3 pt-2 pb-16 flex-shrink-0"
      style={{ borderTop: "1px solid var(--theme-border)" }}
    >
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
          {stepCount === 1 ? "Ask about this step" : `Ask about these ${stepCount} steps`}
        </span>
        <div className="flex items-center gap-1">
          <div className="flex rounded overflow-hidden" style={{ border: "1px solid var(--theme-border)" }}>
            {(["same", "fork"] as AskMode[]).map((m) => (
              <button
                key={m}
                onClick={() => onModeChange(m)}
                className="text-[10px] px-1.5 py-0.5 cursor-pointer"
                style={{
                  background: mode === m ? "var(--theme-accent)" : "transparent",
                  color: mode === m ? "var(--theme-bg)" : "var(--theme-fg-faint)",
                }}
                title={
                  m === "same"
                    ? "Ask in the active session, in its own terminal"
                    : "Ask in a session forked from it, in a new terminal"
                }
              >
                {m === "same" ? "This session" : "Fork"}
              </button>
            ))}
          </div>
          <button
            onClick={send}
            disabled={!question.trim() || !!blockedReason}
            className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded cursor-pointer hover:bg-[var(--theme-bg-hover)] disabled:opacity-40 disabled:cursor-default"
            style={{ color: "var(--theme-fg-muted)" }}
            title={blockedReason ?? "Send (Enter)"}
          >
            <PaperPlaneRight size={11} />
            Ask
          </button>
        </div>
      </div>
      <textarea
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void send();
          }
        }}
        rows={2}
        placeholder={blockedReason ?? "Enter to ask, Shift-Enter for a newline"}
        className="text-[11px] px-2 py-1 rounded resize-none outline-none field-sizing-content max-h-32 overflow-y-auto"
        style={{
          background: "var(--theme-bg-input)",
          color: "var(--theme-fg)",
          border: "1px solid var(--theme-border)",
        }}
      />
    </div>
  );
}

function StepDetails({
  step,
  number,
  collected,
  onToggle,
  onCollectAll,
  onOpen,
  onOpenAnchor,
  isViewed,
  onToggleViewed,
}: {
  step: FlowStep;
  number: number;
  collected: Set<string>;
  onToggle: (token: string) => void;
  onCollectAll: () => void;
  onOpen: (path: string) => void;
  onOpenAnchor: (target: { file: string; line: number }) => void;
  isViewed: boolean;
  onToggleViewed: () => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-1.5">
        <span className="text-[10px] font-bold tabular-nums" style={{ color: "var(--theme-accent)" }}>
          {number}
        </span>
        <span
          className="text-xs font-medium leading-snug flex-1"
          style={{ color: isViewed ? "var(--theme-fg-muted)" : "var(--theme-fg)" }}
        >
          {step.label}
        </span>
        <button
          onClick={onToggleViewed}
          className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded cursor-pointer flex-shrink-0 hover:bg-[var(--theme-bg-hover)]"
          style={{
            color: isViewed ? "var(--theme-accent)" : "var(--theme-fg-faint)",
            border: `1px solid ${isViewed ? "var(--theme-accent)" : "var(--theme-border)"}`,
          }}
          title={isViewed ? "Mark unviewed" : "Mark viewed"}
        >
          <Check size={10} />
          {isViewed ? "Viewed" : "View"}
        </button>
      </div>

      {/* The card caps every one of these; this is the expanded view, so nothing
          here is capped. Same order, so the two read as the same node. */}
      {!!step.tags?.length && (
        <div className="flex flex-wrap gap-1">
          {step.tags.map((tag) => (
            <span
              key={tag}
              className="px-1.5 py-px rounded text-[9px] font-bold uppercase tracking-wide"
              style={{
                background: "var(--theme-bg-hover)",
                color: "var(--theme-fg-muted)",
                border: "1px solid var(--theme-border)",
              }}
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {step.summary && (
        <div className="text-[11px] leading-snug" style={{ color: "var(--theme-fg-muted)" }}>
          <Prose text={step.summary} />
        </div>
      )}

      {!!step.highlights?.length && (
        <div className="flex flex-col gap-1">
          {step.highlights.map((highlight) => {
            const [inferred, rest] = splitInferred(highlight);
            return (
              <div
                key={highlight}
                className="text-[11px] leading-snug flex gap-1.5"
                style={{ color: "var(--theme-fg-muted)" }}
              >
                <span className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
                  ›
                </span>
                <span className={inferred ? "italic" : undefined}>
                  {inferred && <span style={{ color: "var(--theme-fg-faint)" }}>Likely: </span>}
                  <Prose text={rest} />
                </span>
              </div>
            );
          })}
        </div>
      )}

      {!!step.anchors?.length && (
        <div className="flex flex-col gap-0.5">
          <span className="text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
            Anchors
          </span>
          {step.anchors.map((anchor) => {
            const target = anchorTarget(anchor);
            return target ? (
              <button
                key={anchor}
                onClick={() => onOpenAnchor(target)}
                className="font-mono text-[10px] truncate text-left cursor-pointer hover:underline"
                style={{ color: "var(--theme-fg-muted)" }}
                title={`Open at line ${target.line}`}
              >
                {anchor}
              </button>
            ) : (
              <span
                key={anchor}
                className="font-mono text-[10px] truncate"
                style={{ color: "var(--theme-fg-muted)" }}
              >
                {anchor}
              </span>
            );
          })}
        </div>
      )}

      {step.files.length === 0 ? (
        <div className="text-[10px]" style={{ color: "var(--theme-fg-faint)" }}>
          No files attached to this step.
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between mt-1">
            <span className="text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
              Files ({step.files.length})
            </span>
            <button
              onClick={onCollectAll}
              className="text-[10px] px-1.5 py-0.5 rounded cursor-pointer hover:bg-[var(--theme-bg-hover)]"
              style={{ color: "var(--theme-fg-muted)" }}
              title="Collect every file in this step"
            >
              Collect all
            </button>
          </div>
          <div className="flex flex-col">
            {step.files.map((file) => (
              <FileRow
                key={file}
                file={file}
                collected={collected.has(file)}
                onToggle={() => onToggle(file)}
                onOpen={() => onOpen(file)}
              />
            ))}
          </div>
        </>
      )}

      {/* The detail layer. Deliberately last and deliberately absent from the
          card: full reads, writes, guards and events are what someone comes here
          for after the card has told them this is the step they want. */}
      {!!step.facts?.length && (
        <div
          className="flex flex-col gap-1 mt-1 pt-2"
          style={{ borderTop: "1px solid var(--theme-border)" }}
        >
          <span className="text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
            Details
          </span>
          {step.facts.map((fact) => {
            const [lead, rest] = splitFact(fact);
            return (
              <div key={fact} className="text-[11px] leading-snug" style={{ color: "var(--theme-fg-muted)" }}>
                {lead && (
                  <span className="font-semibold" style={{ color: "var(--theme-fg)" }}>
                    {lead}{" "}
                  </span>
                )}
                <Prose text={rest} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FileRow({
  file,
  collected,
  onToggle,
  onOpen,
}: {
  file: string;
  collected: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  const slash = file.lastIndexOf("/");
  const dir = slash === -1 ? "" : file.slice(0, slash + 1);
  const name = slash === -1 ? file : file.slice(slash + 1);

  return (
    <div
      className="flex items-center gap-1.5 text-[11px] py-0.5 px-1 rounded group transition-colors hover:bg-[var(--theme-bg-hover)]"
      style={{ background: collected ? "var(--theme-bg-surface)" : "transparent" }}
    >
      <button
        onClick={onToggle}
        className="flex items-center justify-center flex-shrink-0 rounded cursor-pointer"
        style={{
          width: 14,
          height: 14,
          border: `1px solid ${collected ? "var(--theme-accent)" : "var(--theme-border)"}`,
          background: collected ? "var(--theme-accent)" : "transparent",
          color: "var(--theme-bg)",
        }}
        title={collected ? "Remove from collection" : "Add to collection"}
      >
        {collected ? <Check size={10} /> : <Plus size={10} style={{ color: "var(--theme-fg-faint)" }} />}
      </button>
      <button
        onClick={onOpen}
        className="flex-1 min-w-0 text-left truncate cursor-pointer"
        title={file}
      >
        {dir && <span style={{ color: "var(--theme-fg-faint)" }}>{dir}</span>}
        <span style={{ color: "var(--theme-fg)" }}>{name}</span>
      </button>
      <ArrowSquareOut
        size={11}
        className="opacity-0 group-hover:opacity-100 flex-shrink-0"
        style={{ color: "var(--theme-fg-faint)" }}
      />
    </div>
  );
}

function CollectedPanel({
  tokens,
  prompt,
  onRemove,
  onClear,
}: {
  tokens: string[];
  prompt: string;
  onRemove: (token: string) => void;
  onClear: () => void;
}) {
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(prompt);
  }, [prompt]);

  return (
    <div className="flex flex-col gap-2 px-3 py-2 flex-shrink-0">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium" style={{ color: "var(--theme-fg-muted)" }}>
          Collected ({tokens.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={handleCopy}
            disabled={tokens.length === 0}
            className="flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)] disabled:opacity-40 disabled:cursor-default"
            style={{
              background: "var(--theme-bg-surface)",
              color: "var(--theme-fg-muted)",
              border: "1px solid var(--theme-border)",
            }}
            title="Copy comma-separated list"
          >
            <Copy size={12} />
            Copy
          </button>
          <button
            onClick={onClear}
            disabled={tokens.length === 0}
            className="flex items-center gap-1 text-[11px] px-1.5 py-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)] disabled:opacity-40 disabled:cursor-default"
            style={{ color: "var(--theme-fg-muted)" }}
            title="Clear collection"
          >
            <Trash size={12} />
          </button>
        </div>
      </div>

      {tokens.length === 0 ? (
        <div className="text-[10px]" style={{ color: "var(--theme-fg-faint)" }}>
          Nothing collected yet.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1">
            {tokens.map((token) => (
              <button
                key={token}
                onClick={() => onRemove(token)}
                className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded cursor-pointer group"
                style={{
                  background: "var(--theme-bg-surface)",
                  color: "var(--theme-fg)",
                  border: "1px solid var(--theme-border)",
                }}
                title="Remove"
              >
                <span className="truncate max-w-[160px]">{token}</span>
                <X size={9} style={{ color: "var(--theme-fg-faint)" }} />
              </button>
            ))}
          </div>
          <div
            className="text-[10px] px-2 py-1 rounded break-words"
            style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg-muted)" }}
          >
            {prompt}
          </div>
        </>
      )}
    </div>
  );
}
