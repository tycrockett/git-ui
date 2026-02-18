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
} from "@phosphor-icons/react";
import { useMemo, useCallback } from "react";
import { getDefaultStore } from "jotai";
import { openFileAtom, openDiffAtom } from "../stores/editorStore";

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
};
import { Help } from "./Help";
import { InteractiveTerminal } from "./InteractiveTerminal";

const DiffView = ({ data }: { data: string }) => {
  const lines = data.split("\n");
  return (
    <pre className="text-sm font-mono whitespace-pre-wrap">
      {lines.map((line, i) => {
        let className = "text-neutral-300";
        if (line.startsWith("+++") || line.startsWith("---")) {
          className = "text-neutral-500 font-bold";
        } else if (line.startsWith("+")) {
          className = "text-green-400";
        } else if (line.startsWith("-")) {
          className = "text-red-400";
        } else if (line.startsWith("@@")) {
          className = "text-cyan-400";
        } else if (line.startsWith("diff --git")) {
          className = "text-yellow-300 font-bold";
        } else if (line.startsWith("index ")) {
          className = "text-neutral-500";
        } else if (line.startsWith("━━━")) {
          className = "text-purple-400 font-bold";
        }
        return (
          <div key={i} className={className}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
};

const DirectoryList = ({ data, query }: any) => (
  <div className="text-white flex items-center gap-2 flex-wrap">
    {data.map((item: string) => (
      <div
        key={item}
        className="mb-1 flex items-center justify-between gap-2 hover:bg-neutral-700 cursor-pointer rounded-md p-1"
      >
        <p className="text-sm text-neutral-200">
          {highlightMatches(item, query)}
        </p>
      </div>
    ))}
  </div>
);

const statusMap: Record<string, { color: string; icon: React.ElementType }> = {
  modified: { color: "text-cyan-300", icon: PencilSimpleIcon },
  added: { color: "text-green-300", icon: PlusIcon },
  deleted: { color: "text-red-300", icon: TrashIcon },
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
    <div className="text-white grid gap-1">
      {data?.branchStats ? (
        <p className="text-sm text-neutral-300 mb-2">{data.branchStats}</p>
      ) : null}
      {check ? (
        list.map((key: any) => {
          const status = statusMap[key as keyof typeof statusMap];
          const IconComponent = status?.icon;
          return (
            <div key={key} className="flex items-center gap-2">
              {data[key].length ? (
                <>
                  <span
                    className={clsx(
                      "w-32 flex items-center justify-center gap-2 bg-neutral-900 rounded-md px-2 font-bold",
                      status?.color
                    )}
                  >
                    {IconComponent && <IconComponent size={24} className="min-w-4 max-w-4" />}
                    {key}
                  </span>
                  <div className="min-w-0 flex-1 border-l border-neutral-400 pl-2">
                    {data[key]?.map((item: any) => (
                      <p
                        key={item.file}
                        className="text-sm text-neutral-200 break-all cursor-pointer hover:text-cyan-300 transition-colors"
                        onClick={() => handleFileClick(item.file)}
                      >
                        {item.file}
                      </p>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          );
        })
      ) : !data?.branchStats ? (
        <p className="text-neutral-400">
          Nothing to commit, working tree clean
        </p>
      ) : null}
    </div>
  );
};

const Branches = ({ data, query }: any) => (
  <div className="text-white">
    {data?.list?.map((item: { hasRemote: boolean; name: string; isWorktree: boolean }) => (
      <div key={item.name} className="flex items-center justify-between gap-2 hover:bg-neutral-900 cursor-pointer rounded-md px-1">
        <p className={item.name === data?.current ? "text-cyan-500" : ""}>
          {highlightMatches(item.name, query)}
        </p>
        <div className="flex items-center gap-1.5">
          {item.isWorktree && (
            <TreeStructureIcon size={10} className="text-amber-400" />
          )}
          {item.hasRemote ? (
            <CloudCheckIcon size={16} className="text-cyan-500" />
          ) : (
            <CloudSlashIcon size={16} className="text-pink-500" />
          )}
        </div>
      </div>
    ))}
  </div>
);

const OutputCommands = ({ data }: { data: any }) => {
  const grouped = data.result.main.reduce((acc: any, item: any) => {
    const type = item.type || "built-in";
    if (!acc[type]) {
      acc[type] = [];
    }
    acc[type].push(item);
    return acc;
  }, {});

  const typeLabels: Record<string, string> = {
    git: "Git Commands",
    "built-in": "Built-in Commands",
    terminal: "Terminal Commands",
  };

  const typeColors: Record<string, string> = {
    git: "text-cyan-300",
    "built-in": "text-neutral-200",
    terminal: "text-neutral-200",
  };

  return (
    <>
      <p className="text-sm font-bold text-neutral-200">Commands</p>
      {Object.keys(grouped).map((type) => (
        <div key={type} className="my-2">
          <p className="text-xs text-neutral-400 mb-1">
            {typeLabels[type] || type}
          </p>
          <div className="text-white flex items-center flex-wrap">
            {grouped[type].map((item: any) => (
              <div
                key={item.name}
                className="flex items-center justify-between hover:bg-neutral-700 cursor-pointer rounded-md px-2 py-1"
              >
                <p className={clsx("text-sm", typeColors[type])}>{item.name}</p>
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="mb-3 text-white flex items-center flex-wrap border-t border-neutral-700 pt-2">
        <p className="text-xs text-neutral-400 mb-1 w-full">Custom Commands</p>
        {data.result.custom.map((item: any) => (
          <div
            key={item.name}
            className="flex items-center justify-between hover:bg-neutral-700 cursor-pointer rounded-md px-2 py-1"
          >
            <p className="text-sm text-neutral-200">{item.name}</p>
          </div>
        ))}
      </div>
      <p className="text-white">
        <span className="rounded-md border border-neutral-700 p-2 py-1 bg-neutral-700">
          help [command]
        </span>{" "}
        for more information
      </p>
    </>
  );
};

const BookmarkList = ({ data }: { data: any }) => {
  console.log("data", data);
  return (
    <div className="text-white">
      {data.result.map((item: any) => (
        <div key={item.key} className="flex items-center justify-between gap-2">
          <p className="text-sm text-neutral-200">{item.value}</p>
          <p className="text-sm text-cyan-200">{item.key}</p>
        </div>
      ))}
    </div>
  );
};

const TodoList = ({ data }: { data: any }) => {
  return (
    <div className="text-white">
      {data.result && data.result.length > 0 ? (
        data.result.map((item: any) => (
          <div
            key={item.id}
            className="mb-1 flex items-start justify-between gap-2 hover:bg-neutral-700 cursor-pointer rounded-md p-1"
          >
            <p className="text-sm text-neutral-200">{item.description}</p>
            <p className="text-xs text-neutral-400">{item.id}</p>
          </div>
        ))
      ) : (
        <p className="text-neutral-400">No todos found</p>
      )}
    </div>
  );
};

const SettingsDisplay = ({ data }: { data: any }) => {
  return (
    <div className="text-white">
      {Object.entries(data.result || {}).map(([key, value]) => (
        <div key={key} className="flex items-center justify-between gap-2">
          <pre className="text-sm text-neutral-200 whitespace-pre-wrap font-mono">
            {typeof value === "object" ? JSON.stringify(value) : String(value)}
          </pre>
          <p className="text-sm text-cyan-200">{key}</p>
        </div>
      ))}
    </div>
  );
};

const CommitLogs = ({ data }: any) => (
  <div className="text-white">
    {Object.keys(data || {}).map((item) => {
      const split = item.split(" ");
      const hash = split[0];
      const message = split.slice(1).join(" ");
      return (
        <div
          key={item}
          className="mb-1 flex items-start justify-between gap-2 hover:bg-neutral-700 cursor-pointer rounded-md p-1"
        >
          <p>{message}</p>
          <p
            className="text-sm text-neutral-200 hover:bg-neutral-800 cursor-pointer rounded-md px-1"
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
        <div className="text-white">
          <p className="text-sm text-neutral-200">{ports?.at(0)?.path}</p>
          {ports?.map((port: any) => (
            <div
              key={port.port}
              className="flex items-center justify-between gap-2"
            >
              <p className="text-sm text-cyan-200">{port.port}</p>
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
        className="flex items-center gap-2 text-sm text-cyan-400 hover:text-cyan-300 transition-colors cursor-pointer"
      >
        <PencilSimpleIcon size={14} />
        Open diff in editor: {data.filePath || "changes"}
      </button>
      {message && (
        <pre className="text-sm font-mono whitespace-pre-wrap text-neutral-500 mt-1 max-h-24 overflow-hidden">
          {message.slice(0, 200)}{message.length > 200 ? "..." : ""}
        </pre>
      )}
    </div>
  );
};

export const Results = ({
  status,
  results,
  query,
  settings,
  metadata,
}: any) => {
  console.log("results", status);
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
      return <p className="text-neutral-400 text-sm">No matching files found</p>;
    }

    return (
      <div>
        <p className="text-neutral-400 text-xs mb-1">{data.message}</p>
        <div className="grid gap-0.5">
          {data.result.map((file: string) => (
            <p
              key={file}
              className="text-sm text-neutral-200 hover:text-cyan-300 cursor-pointer hover:bg-neutral-700 rounded px-1 py-0.5 transition-colors truncate"
              onMouseDown={(e) => { e.preventDefault(); handleClick(file); }}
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
        return <OutputCommands data={value} />;
      case "bookmarkList":
        return <BookmarkList data={value} />;
      case "settings":
        return <SettingsDisplay data={value} />;
      case "todoList":
        return <TodoList data={value} />;
      case "fileSearch":
        return <FileSearchResults data={value} />;
    }
  };

  const HelpSwitch = ({ value }: { value: any }) => {
    const Component: any = Help[value.key as keyof typeof Help];
    return <Component />;
  };

  return results.map((result: any, index: number) => (
    <div
      key={result.id + "-" + result.key}
      className="p-2 rounded-md mb-2"
      style={{ background: "var(--theme-bg-surface)", border: "1px solid var(--theme-border)" }}
    >
      {result.type === "metadata" ? (
        <Metadata value={result} settings={settings} metadata={metadata} />
      ) : null}
      {result.type === "help" ? <HelpSwitch value={result} /> : null}
      {result.type === "output" ? <OutputSwitch value={result} /> : null}
      {result.type === "status" ? <StatusSwitch value={result.key} /> : null}
      {result.type === "error" ? (
        <pre className="text-red-500 text-sm whitespace-pre-wrap font-mono flex-1">
          {result.message}
        </pre>
      ) : null}
      {result.type === "message" ? (
        <div className="flex items-start gap-2">
          <p className="text-sm text-neutral-200 flex-1">{result.message}</p>
          {result.isCopiable ? (
            <CopyIcon
              size={16}
              className="text-neutral-400 hover:text-neutral-200 cursor-pointer flex-shrink-0"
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
          <p className="text-neutral-200 text-sm">{result.message}</p>
        </div>
      ) : null}
      {result.type === "direct" ? (
        <div className="flex items-start gap-2">
          <pre className="text-white text-sm whitespace-pre-wrap font-mono flex-1">
            {result.message}
          </pre>
          {result.isCopiable ? (
            <CopyIcon
              size={16}
              className="text-neutral-400 hover:text-neutral-200 cursor-pointer flex-shrink-0"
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
