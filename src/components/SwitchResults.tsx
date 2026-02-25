import clsx from "clsx";
import { highlightMatches } from "./utils";
import {
  CloudCheckIcon,
  CloudSlashIcon,
  GitBranchIcon,
  TreeStructureIcon,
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
} from "@phosphor-icons/react";
import { useMemo, useCallback, useState } from "react";
import { getDefaultStore } from "jotai";
import { openFileAtom, openDiffAtom } from "../stores/editorStore";
import type { WorktreeEntry } from "../services/commands/commandHandlers/worktreesCommand";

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

const GitStatus = ({ data, directory }: { data: any; directory?: string }) => {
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

  return (
    <div className="grid gap-1">
      {data?.branchStats ? (
        <p className="text-sm mb-2" style={{ color: "var(--theme-fg-muted)" }}>{data.branchStats}</p>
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

const Branches = ({ data, query }: any) => (
  <div>
    <div className="flex items-center gap-2 mb-2">
      <GitBranchIcon size={16} style={{ color: "var(--theme-fg-muted)" }} />
      <p className="text-sm font-bold" style={{ color: "var(--theme-fg)" }}>Branches</p>
    </div>
    <div className="grid gap-0.5">
      {data?.list?.map((item: { hasRemote: boolean; name: string; isWorktree: boolean; lastCommit: string }) => {
        const isCurrent = item.name === data?.current;
        const isDefault = item.name === data?.defaultBranch;
        return (
          <div
            key={item.name}
            data-selectable
            className="flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors"
            style={{
              border: isCurrent ? "1px solid var(--theme-accent)" : "1px solid transparent",
              background: isCurrent ? "color-mix(in srgb, var(--theme-accent) 8%, transparent)" : undefined,
            }}
            onMouseEnter={(e) => { if (!isCurrent) e.currentTarget.style.background = "var(--theme-bg-hover)"; }}
            onMouseLeave={(e) => { if (!isCurrent) e.currentTarget.style.background = "transparent"; }}
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <GitBranchIcon size={14} style={{ color: isCurrent ? "var(--theme-accent)" : "var(--theme-fg-muted)" }} />
                <span className="text-sm font-medium truncate" style={{ color: isCurrent ? "var(--theme-accent)" : "var(--theme-fg)" }}>
                  {highlightMatches(item.name, query)}
                </span>
                {isDefault && (
                  <span
                    className="text-xs px-1.5 py-0.5 rounded"
                    style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)" }}
                  >
                    default
                  </span>
                )}
                {item.isWorktree && (
                  <span
                    className="text-xs px-1.5 py-0.5 rounded"
                    style={{ background: "color-mix(in srgb, var(--theme-accent) 15%, var(--theme-bg))", color: "var(--theme-accent)" }}
                  >
                    worktree
                  </span>
                )}
              </div>
              {item.lastCommit && (
                <p className="text-xs truncate ml-5 mt-0.5" style={{ color: "var(--theme-fg-faint)" }}>
                  {item.lastCommit}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {item.hasRemote ? (
                <CloudCheckIcon size={14} style={{ color: "var(--theme-fg-faint)" }} />
              ) : (
                <CloudSlashIcon size={14} style={{ color: "var(--theme-fg-faint)" }} />
              )}
            </div>
          </div>
        );
      })}
    </div>
  </div>
);

const OutputCommands = ({ data, onRunCommand }: { data: any; onRunCommand?: (cmd: string) => void }) => {
  const groups = data.result.groups;
  const custom = data.result.custom;

  return (
    <>
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-bold" style={{ color: "var(--theme-fg)" }}>Commands</p>
        <p className="text-xs font-mono" style={{ color: "var(--theme-fg-faint)" }}>help [command] for details</p>
      </div>
      {groups.map((group: any) => (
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
                  onClick={() => onRunCommand?.(`help ${entry.name}`)}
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
      const ports = metadata?.ports?.[settings.directory] || [];
      return (
        <div>
          <p className="text-sm" style={{ color: "var(--theme-fg)" }}>{ports?.at(0)?.path}</p>
          {ports?.map((port: any) => (
            <div
              key={port.port}
              className="flex items-center justify-between gap-2"
            >
              <p className="text-sm" style={{ color: "var(--theme-accent)" }}>{port.port}</p>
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

const WorktreeList = ({ data, onRunCommand }: { data: any; onRunCommand?: (cmd: string) => void }) => {
  const { worktrees, currentDir } = data.result as { worktrees: WorktreeEntry[]; currentDir: string };
  const [removingPath, setRemovingPath] = useState<string | null>(null);

  const handleRemove = useCallback(async (e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    setRemovingPath(path);
    try {
      await window.cli.run("git", ["worktree", "remove", path], currentDir);
      // Re-run the command to refresh the list
      onRunCommand?.("worktrees");
    } catch {
      // ignore removal errors
    } finally {
      setRemovingPath(null);
    }
  }, [currentDir, onRunCommand]);

  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <TreeStructureIcon size={16} style={{ color: "var(--theme-fg-muted)" }} />
        <p className="text-sm font-bold" style={{ color: "var(--theme-fg)" }}>Worktrees</p>
      </div>
      <div className="grid gap-0.5">
        {worktrees.map((wt) => {
          const isCurrent = wt.isCurrent;
          return (
            <div
              key={wt.path}
              data-selectable
              className="flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors"
              style={{
                border: isCurrent ? "1px solid var(--theme-accent)" : "1px solid transparent",
                background: isCurrent ? "color-mix(in srgb, var(--theme-accent) 8%, transparent)" : undefined,
              }}
              onMouseEnter={(e) => { if (!isCurrent) e.currentTarget.style.background = "var(--theme-bg-hover)"; }}
              onMouseLeave={(e) => { if (!isCurrent) e.currentTarget.style.background = "transparent"; }}
              onClick={() => onRunCommand?.(`cd ${wt.path} --absolute`)}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <GitBranchIcon size={14} style={{ color: isCurrent ? "var(--theme-accent)" : "var(--theme-fg-muted)" }} />
                  <span className="text-sm font-medium truncate" style={{ color: isCurrent ? "var(--theme-accent)" : "var(--theme-fg)" }}>
                    {wt.branch || "(detached)"}
                  </span>
                  {wt.isMain && (
                    <span
                      className="text-xs px-1.5 py-0.5 rounded"
                      style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)" }}
                    >
                      main
                    </span>
                  )}
                  {!wt.isMain && (
                    <span
                      className="text-xs px-1.5 py-0.5 rounded"
                      style={{ background: "color-mix(in srgb, var(--theme-accent) 15%, var(--theme-bg))", color: "var(--theme-accent)" }}
                    >
                      worktree
                    </span>
                  )}
                  {wt.dirtyCount > 0 && (
                    <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: "#f59e0b" }} title={`${wt.dirtyCount} changed file${wt.dirtyCount > 1 ? "s" : ""}`} />
                  )}
                </div>
                {wt.lastCommit && (
                  <p className="text-xs truncate ml-5 mt-0.5" style={{ color: "var(--theme-fg-faint)" }}>
                    {wt.lastCommit}
                  </p>
                )}
              </div>
              {!wt.isMain && !wt.isCurrent && (
                <TrashIcon
                  size={14}
                  className="flex-shrink-0 cursor-pointer"
                  style={{ color: removingPath === wt.path ? "var(--theme-fg-faint)" : "var(--theme-fg-faint)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = "var(--theme-gutter-deleted)")}
                  onMouseLeave={(e) => (e.currentTarget.style.color = "var(--theme-fg-faint)")}
                  onClick={(e) => handleRemove(e, wt.path)}
                />
              )}
            </div>
          );
        })}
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
}: any) => {
  const StatusSwitch = ({ value }: { value: string }) => {
    switch (value) {
      case "branches":
        return <Branches data={status.branches} query={query} />;
      case "directoryList":
        return <DirectoryList data={status.directoryList} query={query} />;
      case "gitStatus":
        return <GitStatus data={status.gitStatus} directory={settings?.directory} />;
      case "commitLogs":
        return <CommitLogs data={status.commitLogs} query={query} />;
    }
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

    return (
      <div>
        <p className="text-xs mb-1" style={{ color: "var(--theme-fg-faint)" }}>{data.message}</p>
        <div className="grid gap-0.5">
          {data.result.map((file: string) => (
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
          ))}
        </div>
      </div>
    );
  };

  const OutputSwitch = ({ value }: { value: any }) => {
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
      case "worktreeList":
        return <WorktreeList data={value} onRunCommand={onRunCommand} />;
    }
  };

  const HelpSwitch = ({ value }: { value: any }) => {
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
      className="p-2 rounded-md mb-2"
      style={{ background: "var(--theme-bg-surface)", border: "1px solid var(--theme-border-subtle)" }}
    >
      {result.type === "metadata" ? (
        <Metadata value={result} settings={settings} metadata={metadata} />
      ) : null}
      {result.type === "help" ? <HelpSwitch value={result} /> : null}
      {result.type === "output" ? <OutputSwitch value={result} /> : null}
      {result.type === "status" ? <StatusSwitch value={result.key} /> : null}
      {result.type === "error" ? (
        <pre
          className="text-sm whitespace-pre-wrap font-mono flex-1"
          style={{ color: "var(--theme-gutter-deleted)" }}
        >
          {result.message}
        </pre>
      ) : null}
      {result.type === "message" ? (
        <div className="flex items-start gap-2">
          <p className="text-sm flex-1" style={{ color: "var(--theme-fg)" }}>{result.message}</p>
          {result.isCopiable ? (
            <CopyIcon
              size={16}
              className="cursor-pointer flex-shrink-0"
              style={{ color: "var(--theme-fg-faint)" }}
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
            return <IconComponent size={16} className={iconColor} weight={iconWeight} />;
          })()}
          <p className="text-sm" style={{ color: "var(--theme-fg)" }}>{result.message}</p>
        </div>
      ) : null}
      {result.type === "conflict" ? (
        <div>
          <div className="flex items-center gap-2 mb-2">
            <WarningIcon size={16} className="text-amber-400" weight="fill" />
            <p className="text-sm font-bold" style={{ color: "var(--theme-fg)" }}>{result.message}</p>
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
        </div>
      ) : null}
      {result.type === "direct" ? (
        <div className="flex items-start gap-2">
          <pre
            className="text-sm whitespace-pre-wrap font-mono flex-1"
            style={{ color: "var(--theme-fg)" }}
          >
            {result.message}
          </pre>
          {result.isCopiable ? (
            <CopyIcon
              size={16}
              className="cursor-pointer flex-shrink-0"
              style={{ color: "var(--theme-fg-faint)" }}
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
