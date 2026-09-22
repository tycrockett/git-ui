import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { fleetPagesAtom, mentionHandles, parseMentions, sendToPageAtom } from "../../stores/fleetStore";
import {
  terminalsByWorkspaceAtom,
  terminalStatusAtom,
  termBg,
  type WorkspaceTerminal,
} from "../../stores/editorStore";
import { getRepoName } from "../../services/git/gitRepositoryOperations";
import { TerminalChip } from "../App/TerminalChip";
import { TerminalTab } from "./TerminalTab";

interface FleetPageProps {
  pageId: string;
  visible: boolean;
  groupActive: boolean;
}

// Shared across pages and remounts: the repo of a directory does not change while the app runs.
const repoCache = new Map<string, string>();

function useRepoNames(cwds: string[]) {
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(repoCache));
  const key = cwds.join("|");
  useEffect(() => {
    const missing = [...new Set(key.split("|"))].filter((c) => c && !repoCache.has(c));
    if (!missing.length) return;
    let cancelled = false;
    void Promise.all(
      missing.map(async (c) => {
        const name = await getRepoName(c).catch(() => null);
        if (name) repoCache.set(c, name);
      }),
    ).then(() => {
      if (!cancelled) setNames(Object.fromEntries(repoCache));
    });
    return () => { cancelled = true; };
  }, [key]);
  return names;
}

const TerminalHeader: React.FC<{ term: WorkspaceTerminal; repo?: string; handle: string }> = ({
  term,
  repo,
  handle,
}) => {
  const info = useAtomValue(terminalStatusAtom)[term.sessionId];
  const live = info?.label?.trim();
  // Same two-part label the editor tab shows, so a terminal reads the same in both places.
  const name = [term.name, live].filter(Boolean).join(" · ");
  return (
    <div
      className="flex-shrink-0 flex items-center gap-1.5 px-2 py-1 min-w-0"
      style={{ borderBottom: "1px solid var(--theme-border)" }}
    >
      <span
        className="flex-shrink-0 rounded-full"
        style={{ width: 6, height: 6, background: termBg(info?.status ?? "idle") }}
      />
      <span className="text-[11px] font-medium truncate" style={{ color: "var(--theme-fg)" }}>
        {repo || term.cwd.split("/").filter(Boolean).pop()}
      </span>
      {name && (
        <span className="text-[11px] truncate min-w-0" style={{ color: "var(--theme-fg-muted)" }}>
          · {name}
        </span>
      )}
      <span className="ml-auto flex-shrink-0 text-[10px] tabular-nums" style={{ color: "var(--theme-fg-faint)" }}>
        @{handle}
      </span>
    </div>
  );
};

export const FleetPage: React.FC<FleetPageProps> = ({ pageId, visible, groupActive }) => {
  const page = useAtomValue(fleetPagesAtom)[pageId];
  const byWs = useAtomValue(terminalsByWorkspaceAtom);
  const send = useSetAtom(sendToPageAtom);
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [sel, setSel] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const all: WorkspaceTerminal[] = useMemo(() => Object.values(byWs).flat(), [byWs]);
  const terms = useMemo(
    () =>
      (page?.sessionIds ?? [])
        .map((id) => all.find((t) => t.sessionId === id))
        .filter((t): t is WorkspaceTerminal => !!t),
    [page?.sessionIds, all],
  );

  const repoNames = useRepoNames(terms.map((t) => t.cwd));
  const handles = useMemo(() => mentionHandles(terms, repoNames), [terms, repoNames]);

  // The @word the caret sits in, which is what the picker completes.
  const fragment = /@([a-z0-9-]*)$/i.exec(text.slice(0, caret))?.[1];
  const matches =
    fragment === undefined || dismissed
      ? []
      : terms.filter((t) => handles[t.sessionId]?.startsWith(fragment.toLowerCase()));

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [page?.messages.length]);

  // Typing past a dismissal is a new mention, so Escape holds only for this fragment.
  useEffect(() => { setSel(0); setDismissed(false); }, [fragment]);

  // No record means the tab was closed and this render is on its way out.
  if (!page) return null;

  const accept = (term: WorkspaceTerminal) => {
    const handle = handles[term.sessionId];
    const before = text.slice(0, caret).replace(/@([a-z0-9-]*)$/i, `@${handle} `);
    const next = before + text.slice(caret);
    setText(next);
    setCaret(before.length);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(before.length, before.length);
    });
  };

  const submit = () => {
    const { sessionIds, body } = parseMentions(text, handles);
    if (!body) return;
    send({ pageId, text: body, sessionIds });
    setText("");
    setCaret(0);
  };

  return (
    <div
      className="absolute inset-0 flex"
      style={{ display: visible ? "flex" : "none", background: "var(--theme-bg)" }}
    >
      <div
        className="flex flex-col flex-shrink-0 h-full"
        style={{ width: 300, maxWidth: 300, borderRight: "1px solid var(--theme-border)" }}
      >
        <div ref={logRef} className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-2">
          {page.messages.map((m, i) => (
            <div
              key={i}
              className="rounded-md px-2.5 py-2 text-xs whitespace-pre-wrap break-words"
              style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
            >
              {m}
            </div>
          ))}
        </div>

        <div className="flex-shrink-0 px-3 py-2 flex flex-col gap-1.5" style={{ borderTop: "1px solid var(--theme-border)" }}>
          <span className="text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
            {terms.length} of {page.sessionIds.length}
          </span>
          {terms.map((t, i) => (
            <TerminalChip key={t.sessionId} term={t} index={i} />
          ))}
        </div>

        <div className="relative flex-shrink-0 p-2">
          {matches.length > 0 && (
            <div
              className="absolute left-2 right-2 bottom-full mb-1 rounded-md overflow-hidden z-10"
              style={{ background: "var(--theme-bg-surface)", border: "1px solid var(--theme-border)" }}
            >
              {matches.map((t, i) => (
                <div
                  key={t.sessionId}
                  onMouseDown={(e) => { e.preventDefault(); accept(t); }}
                  onMouseEnter={() => setSel(i)}
                  className="flex items-center gap-1.5 px-2 py-1 text-xs cursor-pointer"
                  style={{ background: i === sel ? "var(--theme-bg-hover)" : undefined }}
                >
                  <span style={{ color: "var(--theme-accent)" }}>@{handles[t.sessionId]}</span>
                  <span className="truncate" style={{ color: "var(--theme-fg-faint)" }}>
                    {repoNames[t.cwd] || t.cwd.split("/").filter(Boolean).pop()}
                  </span>
                </div>
              ))}
            </div>
          )}
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setCaret(e.target.selectionStart);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={(e) => {
              if (matches.length > 0) {
                if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => (s + 1) % matches.length); return; }
                if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => (s - 1 + matches.length) % matches.length); return; }
                if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); accept(matches[sel]); return; }
                if (e.key === "Escape") { e.preventDefault(); setDismissed(true); return; }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={2}
            placeholder="Send to these terminals… @ to pick one"
            className="w-full resize-none rounded-md px-2.5 py-2 text-xs outline-none"
            style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
          />
        </div>
      </div>

      {/* One xterm per session, re-parented on mount, so only the active group may draw them. */}
      <div className="flex-1 flex min-w-0">
        {groupActive ? (
          terms.map((t) => (
            <div
              key={t.sessionId}
              className="flex-1 min-w-0 h-full flex flex-col"
              style={{ borderLeft: "1px solid var(--theme-border)" }}
            >
              <TerminalHeader term={t} repo={repoNames[t.cwd]} handle={handles[t.sessionId]} />
              <div className="relative flex-1 min-h-0">
                <TerminalTab sessionId={t.sessionId} visible={visible} groupActive={groupActive} cwd={t.cwd} />
              </div>
            </div>
          ))
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs" style={{ color: "var(--theme-fg-faint)" }}>
            Focus this page to show its terminals
          </div>
        )}
      </div>
    </div>
  );
};
