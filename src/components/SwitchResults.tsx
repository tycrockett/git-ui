import clsx from "clsx";
import { highlightMatches } from "./utils";
import { formatAge } from "../utils/timeUtils";
import {
  CloudCheckIcon,
  CloudSlashIcon,
  GitBranchIcon,
  CopyIcon,
  CloudArrowDownIcon,
  CloudArrowUpIcon,
  ArrowFatDownIcon,
  ArrowFatUpIcon,
  GitMergeIcon,
  ArrowCounterClockwiseIcon,
  FilePlusIcon,
  GitCommitIcon,
  TerminalIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  ArrowsLeftRightIcon,
  CopySimpleIcon,
  QuestionIcon,
  ArchiveIcon,
  XIcon,
  WarningIcon,
  ArrowRightIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { useMemo, useCallback, useState, useEffect } from "react";
import { getDefaultStore } from "jotai";
import { openFileAtom, openDiffAtom, attachExistingTerminalAtom } from "../stores/editorStore";


const gitMessageIconMap: Record<string, { icon: React.ElementType; color: string; weight?: "fill" }> = {
  fetch: { icon: CloudArrowDownIcon, color: "text-blue-400", weight: "fill" },
  fetching: { icon: CloudArrowDownIcon, color: "text-blue-400" },
  pull: { icon: ArrowFatDownIcon, color: "text-blue-400", weight: "fill" },
  pulling: { icon: ArrowFatDownIcon, color: "text-blue-400" },
  push: { icon: ArrowFatUpIcon, color: "text-green-400", weight: "fill" },
  pushing: { icon: ArrowFatUpIcon, color: "text-green-400" },
  checkout: { icon: GitBranchIcon, color: "text-cyan-500", weight: "fill" },
  merge: { icon: GitMergeIcon, color: "text-purple-400", weight: "fill" },
  merging: { icon: GitMergeIcon, color: "text-purple-400" },
  undo: { icon: ArrowCounterClockwiseIcon, color: "text-orange-400" },
  add: { icon: FilePlusIcon, color: "text-green-400" },
  commit: { icon: GitCommitIcon, color: "text-emerald-400" },
  upstream: { icon: CloudArrowUpIcon, color: "text-sky-400" },
  terminal: { icon: TerminalIcon, color: "text-neutral-400" },
  stash: { icon: ArchiveIcon, color: "text-amber-400" },
  warning: { icon: WarningIcon, color: "text-amber-400", weight: "fill" },
};
import { Help } from "./Help";
import { InteractiveTerminal } from "./InteractiveTerminal";

const DiffView = ({ data }: { data: string }) => {
  const lines = data.split("\n");
  return (
    <pre className="text-sm font-mono whitespace-pre-wrap">
      {lines.map((line, i) => {
        let className = "";
        let color = "var(--theme-fg)";
        let fontWeight: string | undefined;
        if (line.startsWith("+++") || line.startsWith("---")) {
          color = "var(--theme-fg-faint)";
          fontWeight = "bold";
        } else if (line.startsWith("+")) {
          color = "var(--theme-gutter-added)";
        } else if (line.startsWith("-")) {
          color = "var(--theme-gutter-deleted)";
        } else if (line.startsWith("@@")) {
          color = "var(--theme-accent)";
        } else if (line.startsWith("diff --git")) {
          color = "var(--theme-accent-muted)";
          fontWeight = "bold";
        } else if (line.startsWith("index ")) {
          color = "var(--theme-fg-faint)";
        } else if (line.startsWith("━━━")) {
          color = "var(--theme-accent-muted)";
          fontWeight = "bold";
        }
        return (
          <div key={i} className={className} style={{ color, fontWeight }}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
};

const DirectoryList = ({ data, query }: any) => (
  <div className="flex items-center gap-2 flex-wrap">
    {data.map((item: string) => (
      <div
        key={item}
        className="mb-1 flex items-center justify-between gap-2 cursor-pointer rounded-md p-1"
        style={{ color: "var(--theme-fg)" }}
        onMouseEnter={(e) => e.currentTarget.style.background = "var(--theme-bg-hover)"}
        onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
      >
        <p className="text-sm">
          {highlightMatches(item, query)}
        </p>
      </div>
    ))}
  </div>
);

const statusMap: Record<string, { color: string; icon: React.ElementType }> = {
  modified: { color: "var(--theme-gutter-modified)", icon: PencilSimpleIcon },
  added: { color: "var(--theme-gutter-added)", icon: PlusIcon },
  deleted: { color: "var(--theme-gutter-deleted)", icon: TrashIcon },
  renamed: { color: "text-purple-300", icon: ArrowsLeftRightIcon },
  copied: { color: "text-yellow-300", icon: CopySimpleIcon },
  untracked: { color: "text-blue-300", icon: QuestionIcon },
};

const statusListKeys = [
  "modified",
  "added",
  "deleted",
  "renamed",
  "copied",
  "untracked",
];

const GitStatus = ({ data, locStats, directory }: { data: any; locStats?: any; directory?: string }) => {
  const list = statusListKeys.filter((key) => Array.isArray(data?.[key]));
  const check = useMemo(() => {
    return list.some((item: string) => data[item].length);
  }, [list, data]);

  const handleFileClick = useCallback(
    (file: string) => {
      if (!directory) return;
      const absolutePath = `${directory}/${file}`;
      const store = getDefaultStore();
      store.set(openFileAtom, absolutePath);
    },
    [directory]
  );

  const showLoc = locStats && (locStats.all.add > 0 || locStats.all.del > 0);
  const hasCommitted =
    showLoc && (locStats.committed.add > 0 || locStats.committed.del > 0);
  const hasUncommitted =
    showLoc && (locStats.uncommitted.add > 0 || locStats.uncommitted.del > 0);
  const main = showLoc ? (hasCommitted ? locStats.committed : locStats.uncommitted) : null;
  const showParen = hasCommitted && hasUncommitted;

  return (
    <div className="grid gap-1">
      {showLoc && (
        <div
          className="flex items-center gap-1 text-xs font-mono tabular-nums mb-1"
          title={
            showParen
              ? `Since default: +${locStats.committed.add} / -${locStats.committed.del} · Uncommitted: +${locStats.uncommitted.add} / -${locStats.uncommitted.del}`
              : hasCommitted
                ? `+${locStats.committed.add} / -${locStats.committed.del} since default branch`
                : `Uncommitted: +${locStats.uncommitted.add} / -${locStats.uncommitted.del}`
          }
        >
          <span style={{ color: "var(--theme-success, #98c379)" }}>
            +{main.add}
            {showParen && (
              <span style={{ color: "var(--theme-fg-faint)" }}>
                {" "}(+{locStats.uncommitted.add})
              </span>
            )}
          </span>
          <span style={{ color: "var(--theme-fg-faint)" }}>/</span>
          <span style={{ color: "var(--theme-error, #e06c75)" }}>
            -{main.del}
            {showParen && (
              <span style={{ color: "var(--theme-fg-faint)" }}>
                {" "}(-{locStats.uncommitted.del})
              </span>
            )}
          </span>
        </div>
      )}
      {data?.branchStats ? (
        <p className="text-sm mb-2" style={{ color: "var(--theme-fg-muted)" }}>{data.branchStats}</p>
      ) : null}
      {data?.unpushed?.length ? (
        <div className="mb-2">
          <div className="flex items-center gap-1.5 text-base font-bold mb-0.5" style={{ color: "var(--theme-fg)" }}>
            <CloudArrowUpIcon size={18} />
            unpushed
          </div>
          <div className="grid ml-6">
            {data.unpushed.map((c: { hash: string; subject: string }) => (
              <p key={c.hash} data-selectable className="text-base break-all px-2 py-1" style={{ color: "var(--theme-fg)" }}>
                <span className="font-mono" style={{ color: "var(--theme-fg-faint)" }}>{c.hash}</span> {c.subject}
              </p>
            ))}
          </div>
        </div>
      ) : null}
      {check ? (
        list.map((key: any) => {
          const status = statusMap[key as keyof typeof statusMap];
          const IconComponent = status?.icon;
          const isThemeColor = status?.color.startsWith("var(");
          if (!data[key].length) return null;
          return (
            <div key={key} className="mb-2">
              <div
                className={clsx(
                  "flex items-center gap-1.5 text-base font-bold mb-0.5",
                  !isThemeColor && status?.color
                )}
                style={isThemeColor ? { color: status?.color } : undefined}
              >
                {IconComponent && <IconComponent size={18} />}
                {key}
              </div>
              <div className="grid ml-6">
                {data[key]?.map((item: any) => (
                  <p
                    key={item.file}
                    data-selectable
                    className="text-base break-all cursor-pointer transition-colors rounded-md px-2 py-1"
                    style={{ color: "var(--theme-fg)" }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "rgba(0,0,0,0.3)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "transparent";
                    }}
                    onClick={() => handleFileClick(item.file)}
                  >
                    {item.file}
                  </p>
                ))}
              </div>
            </div>
          );
        })
      ) : !data?.branchStats ? (
        <p style={{ color: "var(--theme-fg-faint)" }}>
          Nothing to commit, working tree clean
        </p>
      ) : null}
    </div>
  );
};

const Branches = ({ data, query, onRunCommand }: { data: any; query: string; onRunCommand?: (cmd: string) => void }) => {
  const [optimistic, setOptimistic] = useState<string | null>(null);

  // Reset optimistic state when the real current branch catches up
  useEffect(() => {
    if (optimistic && data?.current === optimistic) {
      setOptimistic(null);
    }
  }, [data?.current, optimistic]);

  const current = optimistic ?? data?.current;

  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <GitBranchIcon size={16} style={{ color: "var(--theme-fg-muted)" }} />
        <p className="text-sm font-bold" style={{ color: "var(--theme-fg)" }}>Branches</p>
      </div>
      <div className="grid gap-0.5">
        {data?.list?.map((item: { hasRemote: boolean; name: string; isWorktree: boolean; lastCommit: string }) => {
          const isCurrent = item.name === current;
          const isDefault = item.name === data?.defaultBranch;
          return (
            <div
              key={item.name}
              data-selectable
              className="flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors"
              style={{
                border: isCurrent ? "1px solid var(--theme-accent)" : "1px solid transparent",
              }}
              onMouseEnter={(e) => { if (!isCurrent) e.currentTarget.style.background = "var(--theme-bg-hover)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
              onClick={() => {
                if (!isCurrent) {
                  setOptimistic(item.name);
                  onRunCommand?.(`go ${item.name}`);
                }
              }}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium truncate" style={{ color: isCurrent ? "var(--theme-accent)" : "var(--theme-fg)" }}>
                    {highlightMatches(item.name, query)}
                  </span>
                  {isDefault && (
                    <span
                      className="text-xs px-1.5 py-0.5 rounded"
                      style={{ background: "color-mix(in srgb, var(--theme-fg) 20%, var(--theme-bg))", color: "var(--theme-fg-muted)" }}
                    >
                      default
                    </span>
                  )}
                  {item.isWorktree && (
                    <span
                      className="text-xs px-1.5 py-0.5 rounded"
                      style={{ background: "color-mix(in srgb, var(--theme-accent) 25%, var(--theme-bg))", color: "var(--theme-accent)" }}
                    >
                      worktree
                    </span>
                  )}
                </div>
                {item.lastCommit && (
                  <p className="text-xs truncate mt-0.5" style={{ color: "var(--theme-fg-faint)", maxWidth: "30ch" }}>
                    {item.lastCommit}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {item.hasRemote ? (
                  <CloudCheckIcon size={14} style={{ color: "var(--theme-accent)" }} />
                ) : (
                  <CloudSlashIcon size={14} className="text-pink-500" />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const OutputCommands = ({ data, onRunCommand }: { data: any; onRunCommand?: (cmd: string) => void }) => {
  const groups = data.result.groups;
  const custom = data.result.custom;
  const categories = data.result.view === "categories";

  return (
    <>
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-bold" style={{ color: "var(--theme-fg)" }}>Commands</p>
        <p className="text-xs font-mono" style={{ color: "var(--theme-fg-faint)" }}>
          {categories ? "help <category> to browse" : "help <category> <command> for details"}
        </p>
      </div>
      {categories ? (
        <div className="grid grid-cols-3 gap-1 mb-3">
          {groups.map((group: any) => (
            <div
              key={group.label}
              data-selectable
              className="sc-plate relative aspect-square flex items-center justify-center px-2 cursor-pointer transition-colors"
              style={{ background: "var(--theme-bg-input)" }}
              onMouseEnter={(e) => e.currentTarget.style.background = "rgba(0,0,0,0.3)"}
              onMouseLeave={(e) => e.currentTarget.style.background = "var(--theme-bg-input)"}
              onClick={() => onRunCommand?.(`help ${group.label.toLowerCase()}`)}
            >
              <code
                className="font-mono text-sm text-center"
                style={{ color: "var(--theme-accent)", textShadow: "1px 1px 0 rgba(0,0,0,0.8)" }}
              >
                {group.label.toLowerCase()}
              </code>
              <span
                className="absolute bottom-1 right-1.5 text-xs font-mono"
                style={{ color: "var(--theme-fg-faint)" }}
              >
                {group.entries.length}
              </span>
            </div>
          ))}
        </div>
      ) : groups.map((group: any) => (
        <div key={group.label} className="mb-3">
          <p className="text-xs uppercase tracking-wider pb-1 mb-1" style={{ color: "var(--theme-fg-faint)", borderBottom: "1px solid var(--theme-border-subtle)" }}>{group.label}</p>
          <div className="grid">
            {group.entries.map((entry: any) => {
              const Icon = entry.icon;
              return (
                <div
                  key={entry.name}
                  data-selectable
                  className="rounded-md px-2 py-2.5 cursor-pointer transition-colors"
                  onMouseEnter={(e) => e.currentTarget.style.background = "rgba(0,0,0,0.3)"}
                  onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
                  onClick={() => onRunCommand?.(`help ${group.label.toLowerCase()} ${entry.name}`)}
                >
                  <div className="flex items-center gap-2">
                    <Icon size={16} className="flex-shrink-0" style={{ color: "var(--theme-fg-muted)" }} />
                    <code className="font-mono text-sm" style={{ color: "var(--theme-accent)" }}>{entry.name}</code>
                    {entry.flags.length > 0 && (
                      <div className="flex items-center gap-1 ml-auto">
                        {entry.flags.map((f: any) => (
                          <span
                            key={f.flag}
                            className="text-xs font-mono rounded px-1.5 py-0.5"
                            style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)" }}
                          >
                            {f.flag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <p className="text-sm ml-7 mt-0.5" style={{ color: "var(--theme-fg-muted)" }}>{entry.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {custom.length > 0 && (
        <div className="pt-2 mb-2" style={{ borderTop: "1px solid var(--theme-border)" }}>
          <p className="text-xs uppercase tracking-wider mb-1" style={{ color: "var(--theme-fg-faint)" }}>Custom</p>
          <div className="flex items-center flex-wrap gap-1">
            {custom.map((item: any) => (
              <span
                key={item.name}
                data-selectable
                className="text-sm font-mono rounded px-2 py-0.5 cursor-pointer transition-colors"
                style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
                onMouseEnter={(e) => e.currentTarget.style.background = "var(--theme-bg-hover)"}
                onMouseLeave={(e) => e.currentTarget.style.background = "var(--theme-bg-surface)"}
                onClick={() => onRunCommand?.(`help ${item.name}`)}
              >
                {item.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
};

const BookmarkList = ({ data }: { data: any }) => {
  return (
    <div>
      {data.result.map((item: any) => (
        <div key={item.key} className="flex items-center justify-between gap-2">
          <p className="text-sm" style={{ color: "var(--theme-fg)" }}>{item.value}</p>
          <p className="text-sm" style={{ color: "var(--theme-accent)" }}>{item.key}</p>
        </div>
      ))}
    </div>
  );
};

const NotesList = ({ data }: { data: any }) => {
  const [items, setItems] = useState<any[]>(data.result || []);

  const handleClick = useCallback((path: string) => {
    const store = getDefaultStore();
    store.set(openFileAtom, path);
  }, []);

  const handleDelete = useCallback((e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    window.file.delete(path);
    setItems((prev) => prev.filter((item) => item.path !== path));
  }, []);

  return (
    <div>
      {items.length > 0 ? (
        items.map((item: any) => (
          <div
            key={item.path}
            data-selectable
            className="mb-1 flex items-center justify-between gap-2 cursor-pointer rounded-md p-1"
            onMouseEnter={(e) => e.currentTarget.style.background = "var(--theme-bg-hover)"}
            onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
            onClick={() => handleClick(item.path)}
          >
            <p className="text-sm truncate" style={{ color: "var(--theme-fg)" }}>{item.name}</p>
            <XIcon
              size={14}
              className="flex-shrink-0 cursor-pointer"
              style={{ color: "var(--theme-fg-faint)" }}
              onMouseEnter={(e) => (e.currentTarget.style.color = "var(--theme-gutter-deleted)")}
              onMouseLeave={(e) => (e.currentTarget.style.color = "var(--theme-fg-faint)")}
              onClick={(e) => handleDelete(e, item.path)}
            />
          </div>
        ))
      ) : (
        <p style={{ color: "var(--theme-fg-faint)" }}>No notes found</p>
      )}
    </div>
  );
};

const TodoList = ({ data }: { data: any }) => {
  return (
    <div>
      {data.result && data.result.length > 0 ? (
        data.result.map((item: any) => (
          <div
            key={item.id}
            className="mb-1 flex items-start justify-between gap-2 cursor-pointer rounded-md p-1"
            onMouseEnter={(e) => e.currentTarget.style.background = "var(--theme-bg-hover)"}
            onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
          >
            <p className="text-sm" style={{ color: "var(--theme-fg)" }}>{item.description}</p>
            <p className="text-xs" style={{ color: "var(--theme-fg-faint)" }}>{item.id}</p>
          </div>
        ))
      ) : (
        <p style={{ color: "var(--theme-fg-faint)" }}>No todos found</p>
      )}
    </div>
  );
};

const SettingsDisplay = ({ data }: { data: any }) => {
  return (
    <div>
      {Object.entries(data.result || {}).map(([key, value]) => (
        <div key={key} className="flex items-center justify-between gap-2">
          <pre className="text-sm whitespace-pre-wrap font-mono" style={{ color: "var(--theme-fg)" }}>
            {typeof value === "object" ? JSON.stringify(value) : String(value)}
          </pre>
          <p className="text-sm" style={{ color: "var(--theme-accent)" }}>{key}</p>
        </div>
      ))}
    </div>
  );
};

const CommitLogs = ({ data }: any) => (
  <div>
    {Object.keys(data || {}).map((item) => {
      const split = item.split(" ");
      const hash = split[0];
      const message = split.slice(1).join(" ");
      return (
        <div
          key={item}
          data-selectable
          className="mb-1 flex items-start justify-between gap-2 cursor-pointer rounded-md p-1"
          style={{ color: "var(--theme-fg)" }}
          onMouseEnter={(e) => e.currentTarget.style.background = "var(--theme-bg-hover)"}
          onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
        >
          <p>{message}</p>
          <p
            className="text-sm cursor-pointer rounded-md px-1"
            style={{ color: "var(--theme-fg-muted)" }}
            onMouseEnter={(e) => e.currentTarget.style.background = "var(--theme-bg-surface)"}
            onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
            onClick={(e) => {
              e.stopPropagation();
              navigator.clipboard.writeText(hash);
            }}
            title="Copy hash"
          >
            {hash}
          </p>
        </div>
      );
    })}
  </div>
);

const Metadata = ({ value, settings, metadata }: any) => {
  switch (value.key) {
    case "ports":
      const portsByPath: Record<string, any[]> = metadata?.ports || {};
      const entries = Object.entries(portsByPath);
      if (entries.length === 0) {
        return (
          <p className="text-sm" style={{ color: "var(--theme-fg-faint)" }}>
            No ports in use
          </p>
        );
      }
      return (
        <div className="flex flex-col gap-2">
          {entries.map(([path, ports]) => (
            <div key={path}>
              <p className="text-sm" style={{ color: "var(--theme-fg)" }}>{path}</p>
              {ports.map((port: any) => (
                <div
                  key={`${path}-${port.port}-${port.pid}`}
                  className="flex items-center gap-2 pl-2"
                >
                  <p className="text-sm" style={{ color: "var(--theme-accent)" }}>{port.port}</p>
                </div>
              ))}
            </div>
          ))}
        </div>
      );
  }
};

const DiffOpenButton = ({ data, message }: { data: any; message?: string }) => {
  const handleOpen = useCallback(() => {
    const store = getDefaultStore();
    store.set(openDiffAtom, {
      original: data.original,
      modified: data.modified,
      filePath: data.filePath || "diff",
    });
  }, [data]);

  return (
    <div>
      <button
        onClick={handleOpen}
        className="flex items-center gap-2 text-sm transition-colors cursor-pointer"
        style={{ color: "var(--theme-accent)" }}
      >
        <PencilSimpleIcon size={14} />
        Open diff in editor: {data.filePath || "changes"}
      </button>
      {message && (
        <pre
          className="text-sm font-mono whitespace-pre-wrap mt-1 max-h-24 overflow-hidden"
          style={{ color: "var(--theme-fg-faint)" }}
        >
          {message.slice(0, 200)}{message.length > 200 ? "..." : ""}
        </pre>
      )}
    </div>
  );
};


type OrphanRow = {
  sessionId: string;
  pid: number;
  cwd: string;
  reasons: ("cwd-missing" | "no-tab")[];
  attached: boolean;
  startedAt: number | null;
};

const reasonLabel: Record<string, string> = {
  "no-tab": "no tab",
  "cwd-missing": "cwd missing",
};

const OrphanTerminals = ({ data }: { data: any }) => {
  const initial: OrphanRow[] = Array.isArray(data.result) ? data.result : [];
  const [rows, setRows] = useState<OrphanRow[]>(initial);
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    setRows(Array.isArray(data.result) ? data.result : []);
  }, [data.result]);

  useEffect(() => {
    if (rows.length === 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [rows.length]);

  const handleKill = useCallback(async (sessionId: string) => {
    try {
      await window.pty.kill(sessionId);
    } catch {
      // ignore — session may already be gone
    }
    setRows((prev) => prev.filter((r) => r.sessionId !== sessionId));
  }, []);

  const handleReattach = useCallback(async (row: OrphanRow) => {
    const store = getDefaultStore();
    const result = await store.set(attachExistingTerminalAtom, {
      sessionId: row.sessionId,
      cwd: row.cwd,
    });
    if (result) {
      setRows((prev) => prev.filter((r) => r.sessionId !== row.sessionId));
    }
  }, []);

  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <TerminalIcon size={16} style={{ color: "var(--theme-fg-muted)" }} />
        <p className="text-sm font-bold" style={{ color: "var(--theme-fg)" }}>
          Orphan terminals
        </p>
        <p className="text-xs ml-auto" style={{ color: "var(--theme-fg-faint)" }}>
          {rows.length} {rows.length === 1 ? "session" : "sessions"}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--theme-fg-faint)" }}>
          No orphan terminals
        </p>
      ) : (
        <div className="grid gap-1">
          {rows.map((row) => (
            <div
              key={row.sessionId}
              className="rounded-md px-2 py-1.5"
              style={{ background: "var(--theme-bg)" }}
            >
              <div className="flex items-center gap-2">
                <p
                  className="text-sm truncate flex-1"
                  style={{ color: "var(--theme-fg)" }}
                  title={row.cwd}
                >
                  {row.cwd || "(no cwd)"}
                </p>
                {!row.attached ? (
                  <button
                    type="button"
                    className="text-xs font-mono rounded px-1.5 py-0.5 cursor-pointer"
                    style={{ background: "var(--theme-bg-surface)", color: "var(--theme-accent)" }}
                    onClick={() => handleReattach(row)}
                    title="Reattach as tab"
                  >
                    reattach
                  </button>
                ) : null}
                <button
                  type="button"
                  className="flex items-center justify-center rounded p-0.5 cursor-pointer"
                  style={{ color: "var(--theme-fg-faint)" }}
                  onMouseEnter={(e) =>
                    (e.currentTarget.style.color = "var(--theme-gutter-deleted)")
                  }
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.color = "var(--theme-fg-faint)")
                  }
                  onClick={() => handleKill(row.sessionId)}
                  title="Kill PTY"
                >
                  <XIcon size={14} />
                </button>
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <p className="text-xs font-mono" style={{ color: "var(--theme-fg-faint)" }}>
                  pid {row.pid}
                </p>
                {row.startedAt ? (
                  <p
                    className="text-xs font-mono"
                    style={{ color: "var(--theme-fg-faint)" }}
                    title={new Date(row.startedAt).toLocaleString()}
                  >
                    {formatAge(now - row.startedAt)} old
                  </p>
                ) : null}
                {row.reasons.map((r) => (
                  <span
                    key={r}
                    className="text-xs font-mono rounded px-1.5 py-0.5"
                    style={{
                      background: "var(--theme-bg-surface)",
                      color:
                        r === "cwd-missing"
                          ? "var(--theme-gutter-deleted)"
                          : "var(--theme-fg-muted)",
                    }}
                  >
                    {reasonLabel[r] ?? r}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const FileSearchResults = ({ data }: { data: any }) => {
  const handleClick = useCallback(
    (file: string) => {
      const absolutePath = `${data.directory}/${file}`;
      const store = getDefaultStore();
      store.set(openFileAtom, absolutePath);
    },
    [data.directory]
  );

  if (!data.result || data.result.length === 0) {
    return <p className="text-sm" style={{ color: "var(--theme-fg-faint)" }}>No matching files found</p>;
  }

  // Detect grouped vs flat format
  const isGrouped = Array.isArray(data.result) && data.result.length > 0 && typeof data.result[0] === "object" && "label" in data.result[0];

  const renderFileItem = (file: string) => (
    <p
      key={file}
      data-selectable
      className="text-sm cursor-pointer rounded px-1 py-0.5 transition-colors truncate"
      style={{ color: "var(--theme-fg)" }}
      onMouseEnter={(e) => {
        e.currentTarget.style.color = "var(--theme-accent)";
        e.currentTarget.style.background = "var(--theme-bg-hover)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.color = "var(--theme-fg)";
        e.currentTarget.style.background = "transparent";
      }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => handleClick(file)}
    >
      {file}
    </p>
  );

  if (isGrouped) {
    return (
      <div>
        <p className="text-xs mb-1" style={{ color: "var(--theme-fg-faint)" }}>{data.message}</p>
        {data.result.map((group: { label: string; files: string[] }) => (
          <div key={group.label} className="mb-2">
            <p
              className="text-xs uppercase tracking-wider mb-0.5 px-1"
              style={{ color: "var(--theme-fg-faint)" }}
            >
              {group.label}
            </p>
            <div className="grid gap-0.5">
              {group.files.map(renderFileItem)}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div>
      <p className="text-xs mb-1" style={{ color: "var(--theme-fg-faint)" }}>{data.message}</p>
      <div className="grid gap-0.5">
        {data.result.map(renderFileItem)}
      </div>
    </div>
  );
};

export const Results = ({
  status,
  results,
  query,
  settings,
  metadata,
  onRunCommand,
  since = 0,
}: any) => {
  const renderStatus = (key: string) => {
    switch (key) {
      case "branches":
        return <Branches data={status.branches} query={query} onRunCommand={onRunCommand} />;
      case "directoryList":
        return <DirectoryList data={status.directoryList} query={query} />;
      case "gitStatus":
        return <GitStatus data={status.gitStatus} locStats={status.locStats} directory={settings?.directory} />;
      case "commitLogs":
        return <CommitLogs data={status.commitLogs} query={query} />;
      default:
        return null;
    }
  };

  const renderOutput = (value: any) => {
    switch (value.key) {
      case "cmds":
        return <OutputCommands data={value} onRunCommand={onRunCommand} />;
      case "bookmarkList":
        return <BookmarkList data={value} />;
      case "settings":
        return <SettingsDisplay data={value} />;
      case "notesList":
        return <NotesList data={value} />;
      case "todoList":
        return <TodoList data={value} />;
      case "fileSearch":
        return <FileSearchResults data={value} />;
      case "orphanTerminals":
        return <OrphanTerminals data={value} />;
      default:
        return null;
    }
  };

  const renderHelp = (value: any) => {
    const Component: any = Help[value.key as keyof typeof Help];
    if (!Component) {
      return (
        <div className="text-sm" style={{ color: "var(--theme-fg-muted)" }}>
          No help available for "{value.key}"
        </div>
      );
    }
    return <Component />;
  };

  return results.map((result: any, index: number) => (
    <div
      key={result.id + "-" + result.key}
      className={clsx(
        "px-3 py-2 rounded-2xl overflow-hidden mb-2",
        (result.id ?? 0) > since &&
          (result.type === "error" ? "animate-shake" : "animate-flash-success"),
      )}
      style={{
        background:
          result.type === "error"
            ? "color-mix(in srgb, var(--theme-error, #f87171) 30%, var(--theme-bg-surface))"
            : "var(--theme-bg-surface)",
      }}
    >
      {result.type === "metadata" ? (
        <Metadata value={result} settings={settings} metadata={metadata} />
      ) : null}
      {result.type === "help" ? renderHelp(result) : null}
      {result.type === "output" ? renderOutput(result) : null}
      {result.type === "status" ? renderStatus(result.key) : null}
      {result.type === "error" ? (
        <div className="flex items-start gap-2 text-[11px] leading-5" style={{ color: "#fff" }}>
          <XCircleIcon size={14} weight="fill" className="flex-shrink-0 mt-[3px]" />
          <span className="whitespace-pre-wrap break-words">{result.message}</span>
        </div>
      ) : null}
      {result.type === "message" ? (
        <div className="flex items-start gap-2">
          <p className="text-xs leading-5 flex-1 whitespace-pre-wrap break-words" style={{ color: "#fff" }}>{result.message}</p>
          {result.isCopiable ? (
            <CopyIcon
              size={16}
              className="cursor-pointer flex-shrink-0"
              style={{ color: "rgba(255,255,255,0.5)" }}
              onClick={async () => {
                await navigator.clipboard.writeText(result.message);
              }}
            />
          ) : null}
        </div>
      ) : null}
      {result.type === "git-message" ? (
        <div className="flex items-start gap-2">
          {(() => {
            const iconConfig = result.icon ? gitMessageIconMap[result.icon] : null;
            const IconComponent = iconConfig?.icon || GitBranchIcon;
            const iconColor = iconConfig?.color || "text-cyan-500";
            const iconWeight = iconConfig?.weight;
            return <IconComponent size={14} className={`${iconColor} flex-shrink-0 mt-[3px]`} weight={iconWeight} />;
          })()}
          <p className="text-xs leading-5 whitespace-pre-wrap break-words" style={{ color: "#fff" }}>{result.message}</p>
          {result.detail ? (
            <p className="text-xs leading-5 ml-auto flex-shrink-0" style={{ color: "rgba(255,255,255,0.5)" }}>{result.detail}</p>
          ) : null}
        </div>
      ) : null}
      {result.type === "conflict" ? (
        <div>
          <div className="flex items-center gap-2 mb-2">
            <WarningIcon size={14} className="text-amber-400" weight="fill" />
            <p className="text-xs font-semibold" style={{ color: "#fff" }}>{result.message}</p>
          </div>
          <div className="grid ml-6">
            {result.data?.files?.map((file: string) => (
              <p
                key={file}
                data-selectable
                className="text-base break-all cursor-pointer transition-colors rounded-md px-2 py-1"
                style={{ color: "var(--theme-fg)" }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = "rgba(0,0,0,0.3)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "transparent";
                }}
                onClick={() => {
                  const absolutePath = `${result.data.directory}/${file}`;
                  const store = getDefaultStore();
                  store.set(openFileAtom, absolutePath);
                }}
              >
                {file}
              </p>
            ))}
          </div>
          {result.data?.hint ? (
            <div className="flex items-start gap-2 mt-2 pt-2 border-t border-white/10">
              <ArrowRightIcon size={14} className="flex-shrink-0 mt-[3px] text-cyan-400" weight="bold" />
              <p className="text-xs leading-5 break-words" style={{ color: "#fff" }}>{result.data.hint}</p>
            </div>
          ) : null}
        </div>
      ) : null}
      {result.type === "direct" ? (
        <div className="flex items-start gap-2">
          <pre
            className="text-xs leading-5 whitespace-pre-wrap break-words font-mono flex-1"
            style={{ color: "#fff" }}
          >
            {result.message}
          </pre>
          {result.isCopiable ? (
            <CopyIcon
              size={16}
              className="cursor-pointer flex-shrink-0"
              style={{ color: "rgba(255,255,255,0.5)" }}
              onClick={async () => {
                await navigator.clipboard.writeText(result.message);
              }}
            />
          ) : null}
        </div>
      ) : null}
      {result.type === "interactive" && result.sessionId ? (
        <InteractiveTerminal sessionId={result.sessionId} />
      ) : null}
      {result.type === "diff" ? (
        result.data?.original !== undefined && result.data?.modified !== undefined ? (
          <DiffOpenButton data={result.data} message={result.message} />
        ) : (
          <DiffView data={result.message} />
        )
      ) : null}
    </div>
  ));
};
