import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { getDefaultStore, useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  ArrowUpIcon,
  CircleNotchIcon,
  RobotIcon,
  TerminalWindowIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import {
  agentsViewActiveAtom,
  cardsAtom,
  closeAgentsViewAtom,
  draftAtom,
  loadCardsAtom,
  parseSubmission,
  runDirectAtom,
  saveCardsAtom,
  selectedCardAtom,
  updateCardAtom,
  type Card,
  type CardEntry,
  type Target,
} from "../stores/agentsStore";
import { settingsAtom } from "../stores/directoryStore";
import { terminalsByWorkspaceAtom } from "../stores/editorStore";
import { bookmarkViewActiveAtom } from "../stores/bookmarkViewStore";
import { hintModeActiveAtom } from "../stores/hintStore";
import { darken } from "../stores/themeStore";
import { DecisionCards } from "./DecisionCards";
import { TerminalSubCard } from "./TerminalSubCard";
import { CommentBody } from "./PrStatus/CommentBody";

const store = getDefaultStore();

// Same four lines as WorkspacesPanel's: themeStore's own withAlpha returns the hex
// without its `#`, and changing that would touch every caller of it.
const withAlpha = (hex: string, alpha: number): string =>
  `${hex}${Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, "0")}`;

const newId = () => Math.random().toString(36).slice(2, 10);

// What the hub needs to know before it can act, since every card starts cold.
function preamble(settings: any): string {
  const rows = [...(settings.pinned || []), ...(settings.tabs || [])]
    .map((t: any) => (typeof t === "string" ? { name: t.split("/").pop(), path: t } : t))
    .map((t: any) => `- ${t.name} — ${t.path}${t.group ? ` (group: ${t.group})` : ""}`)
    .join("\n");
  return (
    "You are Bolt's agents hub. You direct the Claude sessions running in the user's " +
    "workspace terminals, using the Bolt MCP tools (getWorkspaceTabs, startAgents, runCommand). " +
    "Never answer a terminal's own permission or choice dialog — that is the user's.\n\n" +
    "Bolt already draws a live card per terminal beside your answer, with its status and what " +
    "it last said. Do not repeat that: no markdown tables, no per-terminal rundowns, no status " +
    "lists. Answer the question that was asked, in a couple of short plain sentences.\n\n" +
    `Workspace tabs open right now:\n${rows || "- none"}\n\n`
  );
}

// --- Entry rows ------------------------------------------------------

const Tool: React.FC<{ entry: Extract<CardEntry, { kind: "tool" }> }> = ({ entry }) => (
  <div className="flex gap-2 py-0.5 text-xs">
    <span className="flex-shrink-0 font-mono" style={{ color: "var(--theme-accent)" }}>
      {entry.name}
    </span>
    <span className="truncate font-mono" style={{ color: "var(--theme-fg-faint)" }}>
      {entry.input}
    </span>
    {entry.result !== undefined && (
      <span
        className="ml-auto flex-shrink-0"
        style={{ color: entry.failed ? "var(--theme-error, #e06c75)" : "var(--theme-success, #98c379)" }}
      >
        {entry.failed ? "failed" : "done"}
      </span>
    )}
  </div>
);

const Entry: React.FC<{ entry: CardEntry }> = ({ entry }) => {
  if (entry.kind === "tool") return <Tool entry={entry} />;
  if (entry.kind === "dispatch")
    return (
      <div className="flex items-center gap-2 py-0.5 text-xs">
        <TerminalWindowIcon size={12} style={{ color: "var(--theme-fg-faint)" }} />
        <span style={{ color: "var(--theme-fg-muted)" }}>{entry.name}</span>
        <span className="ml-auto" style={{ color: entry.error ? "var(--theme-error, #e06c75)" : "var(--theme-fg-faint)" }}>
          {entry.error || "sent"}
        </span>
      </div>
    );
  return (
    <div className="py-1 text-sm" style={{ color: "var(--theme-fg)" }}>
      <CommentBody text={entry.text} />
    </div>
  );
};

// --- Card ------------------------------------------------------------

const ActionCard: React.FC<{
  card: Card;
  selected: boolean;
  onSelect: () => void;
  onOpenTerminal: (workspacePath: string, tabId: string) => void;
}> = ({ card, selected, onSelect, onOpenTerminal }) => {
  const tint = card.targets.find((t) => t.color)?.color;
  return (
    <div
      onClick={onSelect}
      className="mb-3 max-w-[400px] cursor-pointer rounded-lg p-3"
      style={{
        background: tint ? withAlpha(tint, 0.07) : "var(--theme-bg-surface)",
        border: `1px solid ${selected ? tint || "var(--theme-accent)" : tint ? darken(tint, 0.4) : "var(--theme-border)"}`,
      }}
    >
      <div className="flex items-start gap-2">
        {card.status === "running" ? (
          <CircleNotchIcon size={14} className="mt-0.5 flex-shrink-0 animate-spin" style={{ color: "var(--theme-accent)" }} />
        ) : card.status === "error" ? (
          <WarningCircleIcon size={14} className="mt-0.5 flex-shrink-0" style={{ color: "var(--theme-error, #e06c75)" }} />
        ) : (
          <RobotIcon size={14} className="mt-0.5 flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }} />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm" style={{ color: "var(--theme-fg)" }}>
            {card.prompt}
          </p>
        </div>
        {card.direct && (
          <span className="flex-shrink-0 text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
            direct
          </span>
        )}
      </div>

      {card.entries.length > 0 && (
        <div className="mt-2 border-t pt-2" style={{ borderColor: "var(--theme-border)" }}>
          {card.entries.map((e, i) => (
            <Entry key={i} entry={e} />
          ))}
        </div>
      )}

      {/* Bolt's own reading of each target, live -- not parsed out of the answer. */}
      {card.targets.length > 0 && (
        <div
          className="mt-2 flex flex-col gap-1.5 border-t pt-2"
          style={{ borderColor: "var(--theme-border)" }}
          onClick={(e) => e.stopPropagation()}
        >
          {card.targets.map((t) => (
            <TerminalSubCard key={t.path} target={t} onOpenTerminal={onOpenTerminal} />
          ))}
        </div>
      )}

      {card.error && (
        <p className="mt-2 text-xs" style={{ color: "var(--theme-error, #e06c75)" }}>
          {card.error}
        </p>
      )}
    </div>
  );
};

// --- Page ------------------------------------------------------------

interface AgentsViewProps {
  // Same shape as the workspaces panel's terminal chip click: focus the tab, then cd.
  onOpenTerminal: (workspacePath: string, tabId: string) => void;
}

export const AgentsView: React.FC<AgentsViewProps> = ({ onOpenTerminal }) => {
  const active = useAtomValue(agentsViewActiveAtom);
  const close = useSetAtom(closeAgentsViewAtom);
  const settings = useAtomValue(settingsAtom);
  const cards = useAtomValue(cardsAtom);
  const selected = useAtomValue(selectedCardAtom);
  const setSelected = useSetAtom(selectedCardAtom);
  const update = useSetAtom(updateCardAtom);
  const runDirect = useSetAtom(runDirectAtom);
  const loadCards = useSetAtom(loadCardsAtom);
  const terminalsByWorkspace = useAtomValue(terminalsByWorkspaceAtom);
  const saveCards = useSetAtom(saveCardsAtom);
  const [input, setInput] = useAtom(draftAtom);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const directory = settings.directory;

  useEffect(() => {
    if (directory) void loadCards(directory);
  }, [directory, loadCards]);

  useEffect(() => {
    if (directory) saveCards(directory);
  }, [cards, directory, saveCards]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (getDefaultStore().get(hintModeActiveAtom)) return;
      // Escape drops the reply target first; a second one leaves the page.
      if (getDefaultStore().get(selectedCardAtom)) {
        e.preventDefault();
        e.stopPropagation();
        setSelected(null);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [active, close, setSelected]);

  useEffect(() => {
    if (active) inputRef.current?.focus();
  }, [active]);

  // Both pages stand where the editor does; the bm view opening is this one leaving.
  const bookmarksUp = useAtomValue(bookmarkViewActiveAtom);
  useEffect(() => {
    if (bookmarksUp) close();
  }, [bookmarksUp, close]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [cards.length]);

  // stream-json arrives as raw records; fold each into the card it belongs to.
  useEffect(() => {
    return window.agents.onEvent(({ cardId, event }) => {
      if (event?.type === "system" && event.subtype === "init" && event.session_id) {
        update({ id: cardId, change: (c) => ({ ...c, sessionId: event.session_id }) });
        return;
      }
      if (event?.type === "assistant") {
        for (const block of event.message?.content || []) {
          if (block.type === "text" && block.text?.trim()) {
            const text = block.text.trim();
            update({ id: cardId, change: (c) => ({ ...c, entries: [...c.entries, { kind: "text", text }] }) });
          }
          if (block.type === "tool_use") {
            const entry: CardEntry = {
              kind: "tool",
              id: block.id,
              name: String(block.name || "").replace(/^mcp__bolt__/, ""),
              input: summarize(block.input),
            };
            update({ id: cardId, change: (c) => ({ ...c, entries: [...c.entries, entry] }) });
          }
        }
        return;
      }
      if (event?.type === "user") {
        for (const block of event.message?.content || []) {
          if (block.type !== "tool_result") continue;
          update({
            id: cardId,
            change: (c) => ({
              ...c,
              entries: c.entries.map((e) =>
                e.kind === "tool" && e.id === block.tool_use_id
                  ? { ...e, result: textOf(block.content), failed: !!block.is_error }
                  : e,
              ),
            }),
          });
        }
        return;
      }
      if (event?.type === "done") {
        update({
          id: cardId,
          change: (c) => ({ ...c, status: event.error ? "error" : "done", error: event.error ?? null }),
        });
      }
    });
  }, [update]);

  // This page is rendered instead of the editor, so pointing at a terminal means
  // getting out of the way as well.
  const jumpToTerminal = useCallback(
    (workspacePath: string, tabId: string) => {
      onOpenTerminal(workspacePath, tabId);
      close();
    },
    [close, onOpenTerminal],
  );

  const parsed = useMemo(() => parseSubmission(input, settings), [input, settings]);

  // Every workspace some card already draws, so a stranded dialog is not shown twice.
  const covered = useMemo(
    () => new Set(cards.flatMap((c) => c.targets.map((t) => t.path))),
    [cards],
  );

  const submit = useCallback(async () => {
    const text = input.trim();
    if (!text) return;
    setInput("");

    // Replying to a card continues its session rather than opening another.
    const replyTo = selected ? cards.find((c) => c.id === selected) : null;
    const targets: Target[] = parsed.mentions.flatMap((m) => m.targets);

    // `@target open` leaves the page rather than leaving a card behind -- there is
    // nothing to track, the user is just going to look at the terminal.
    if (parsed.open && targets.length) {
      const target = targets[0];
      const terminal = (terminalsByWorkspace[target.path] || [])[0];
      jumpToTerminal(target.path, terminal?.id ?? "");
      return;
    }

    if (parsed.command && targets.length) {
      const card: Card = {
        id: newId(),
        directory,
        prompt: text,
        targets,
        direct: true,
        sessionId: null,
        entries: [],
        status: "running",
        error: null,
        at: Date.now(),
      };
      store.set(cardsAtom, [...store.get(cardsAtom), card]);
      await runDirect({ cardId: card.id, targets, command: parsed.command });
      return;
    }

    const card: Card = replyTo
      ? { ...replyTo, prompt: text, entries: [], status: "running", error: null, at: Date.now() }
      : {
          id: newId(),
          directory,
          prompt: text,
          targets,
          direct: false,
          sessionId: null,
          entries: [],
          status: "running",
          error: null,
          at: Date.now(),
        };

    if (replyTo) update({ id: card.id, change: () => card });
    else store.set(cardsAtom, [...store.get(cardsAtom), card]);

    const named = targets.length
      ? `The user is pointing at these workspaces:\n${targets.map((t) => `- ${t.name} — ${t.path}`).join("\n")}\n\n`
      : "";
    const prompt = card.sessionId ? text : preamble(settings) + named + text;
    const res = await window.agents.run(card.id, directory, prompt, card.sessionId);
    if (res?.error)
      update({ id: card.id, change: (c) => ({ ...c, status: "error", error: res.error ?? null }) });
  }, [
    cards,
    directory,
    input,
    jumpToTerminal,
    parsed,
    runDirect,
    selected,
    settings,
    terminalsByWorkspace,
    update,
  ]);

  if (!active) return null;

  const replying = selected ? cards.find((c) => c.id === selected) : null;

  return (
    <div className="flex h-full flex-col" style={{ background: "var(--theme-bg)" }}>
      <div className="flex-1 overflow-y-auto px-6 pt-6">
        <div className="mx-auto max-w-3xl">
          <DecisionCards covered={covered} onOpenTerminal={jumpToTerminal} />
          {cards.length === 0 && (
            <p className="py-8 text-center text-sm" style={{ color: "var(--theme-fg-faint)" }}>
              Nothing yet — try “@{"<workspace>"} /cut pull”, or just say what you want done.
            </p>
          )}
          {cards.map((card) => (
            <ActionCard
              key={card.id}
              card={card}
              selected={card.id === selected}
              onSelect={() => setSelected(card.id === selected ? null : card.id)}
              onOpenTerminal={jumpToTerminal}
            />
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      <div className="px-6 pb-6">
        <div className="mx-auto max-w-3xl">
          {parsed.mentions.length > 0 && (
            <div className="mb-1.5 flex flex-wrap items-center gap-1 text-[11px]">
              {parsed.mentions.map((m) => (
                <span
                  key={m.raw}
                  className="rounded px-1.5 py-0.5 font-mono"
                  style={{
                    background: m.targets.length ? "var(--theme-bg-hover)" : "transparent",
                    color: m.targets.length ? "var(--theme-fg-muted)" : "var(--theme-error, #e06c75)",
                    border: m.targets.length ? "none" : "1px solid var(--theme-error, #e06c75)",
                  }}
                  title={m.targets.map((t) => t.path).join("\n") || "No workspace matches"}
                >
                  @{m.raw}
                  {m.targets.length > 1 && ` ×${m.targets.length}`}
                </span>
              ))}
              <span style={{ color: "var(--theme-fg-faint)" }}>
                {parsed.open
                  ? "→ open that terminal"
                  : parsed.command
                    ? "→ straight to the terminals"
                    : "→ agent"}
              </span>
            </div>
          )}

          <div
            className="flex items-end gap-2 rounded-xl px-3 py-2"
            style={{ background: "var(--theme-bg-surface)" }}
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              placeholder={replying ? `Reply to “${replying.prompt.slice(0, 40)}”…` : "Ask the agent, or @workspace /command"}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submit();
                }
              }}
              className="max-h-[200px] flex-1 resize-none bg-transparent text-sm outline-none"
              style={{ color: "var(--theme-fg)" }}
            />
            <button
              onClick={() => void submit()}
              disabled={!input.trim()}
              className="flex-shrink-0 rounded-lg p-1.5 transition-colors"
              style={{
                background: input.trim() ? "var(--theme-accent)" : "var(--theme-bg-hover)",
                color: input.trim() ? "var(--theme-bg)" : "var(--theme-fg-faint)",
                cursor: input.trim() ? "pointer" : "default",
              }}
              title="Send (Enter)"
            >
              <ArrowUpIcon size={14} weight="bold" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

function textOf(content: any): string {
  if (typeof content === "string") return content.slice(0, 400);
  if (Array.isArray(content))
    return content
      .map((c) => (typeof c === "string" ? c : c?.text || ""))
      .join(" ")
      .slice(0, 400);
  return "";
}

function summarize(input: any): string {
  if (!input || typeof input !== "object") return "";
  const parts = Object.entries(input)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(",") : String(v)}`);
  return parts.join(" ").slice(0, 160);
}
