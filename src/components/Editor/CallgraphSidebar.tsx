import { useRef, useCallback, useMemo } from "react";
import { useAtom } from "jotai";
import {
  callGraphAtom,
  importGraphAtom,
  selectedNodesDataAtom,
  callgraphSidebarWidthAtom,
  callgraphSidebarVisibleAtom,
  collectedAtom,
  toggleCollectedAtom,
  collectManyAtom,
  removeCollectedAtom,
  clearCollectedAtom,
  collectedPromptAtom,
  searchModeAtom,
  claudeResultsAtom,
  setExclusiveViewAtom,
  clearExclusiveViewAtom,
  exclusiveRootAtom,
  depthFilterAtom,
  type DepthFilter,
} from "../../stores/callgraphStore";
import {
  buildTypeColorMap,
  resolveNodeColor,
  hexAlpha,
  type VizGraph,
  type VizNode,
} from "../../services/vizGraph";
import { isComponentSymbol, type ClaudeResult } from "../../services/callGraph";
import type { ImportGraph } from "../../services/importGraph";
import {
  X,
  Eye,
  Copy,
  Trash,
  Plus,
  Check,
  FunnelSimple,
  ArrowRight,
  ArrowLeft,
} from "@phosphor-icons/react";

export function CallgraphSidebar() {
  const [graph] = useAtom(callGraphAtom);
  const [importGraph] = useAtom(importGraphAtom);
  const [selectedNodes] = useAtom(selectedNodesDataAtom);
  const [sidebarWidth, setSidebarWidth] = useAtom(callgraphSidebarWidthAtom);
  const [, closeSidebar] = useAtom(callgraphSidebarVisibleAtom);
  const [collected] = useAtom(collectedAtom);
  const [, toggleCollected] = useAtom(toggleCollectedAtom);
  const [, collectMany] = useAtom(collectManyAtom);
  const [, removeCollected] = useAtom(removeCollectedAtom);
  const [, clearCollected] = useAtom(clearCollectedAtom);
  const [prompt] = useAtom(collectedPromptAtom);
  const [searchMode] = useAtom(searchModeAtom);
  const [claudeResults] = useAtom(claudeResultsAtom);
  const [, setExclusive] = useAtom(setExclusiveViewAtom);
  const [, clearExclusive] = useAtom(clearExclusiveViewAtom);
  const [exclusiveRoot] = useAtom(exclusiveRootAtom);
  const [depthFilter, setDepthFilter] = useAtom(depthFilterAtom);
  const resizeRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const typeColors = useMemo(
    () => (graph ? buildTypeColorMap(graph) : new Map<string, string>()),
    [graph],
  );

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

  const handleSetExclusive = useCallback(
    (nodeId: string) => {
      if (exclusiveRoot === nodeId) clearExclusive();
      else setExclusive(nodeId);
    },
    [exclusiveRoot, setExclusive, clearExclusive],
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
            Call Graph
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

        <CollectedPanel
          tokens={[...collected]}
          prompt={prompt}
          onRemove={removeCollected}
          onClear={clearCollected}
        />

        <div className="flex-shrink-0" style={{ borderTop: "1px solid var(--theme-border)" }} />

        <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 flex flex-col gap-3">
          {searchMode === "claude" && claudeResults && claudeResults.length > 0 && (
            <ClaudeResultsPanel
              results={claudeResults}
              collected={collected}
              onToggle={toggleCollected}
              onCollectAll={() =>
                collectMany([
                  ...claudeResults.map((r) => r.fileId),
                  ...claudeResults.flatMap((r) => r.symbols),
                ])
              }
            />
          )}
          {selectedNodes.length === 0 ? (
            searchMode === "claude" && claudeResults ? null : (
              <div className="text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
                Click a file to inspect it. Cmd-click or drag to select several. Click a file
                or symbol below to add it to the collection.
              </div>
            )
          ) : selectedNodes.length === 1 && graph && importGraph ? (
            <SingleNodeDetails
              node={selectedNodes[0]}
              graph={graph}
              importGraph={importGraph}
              typeColors={typeColors}
              collected={collected}
              onToggle={toggleCollected}
              onSetExclusive={handleSetExclusive}
              isExclusive={exclusiveRoot === selectedNodes[0].id}
              depthFilter={depthFilter}
              onSetDepth={setDepthFilter}
            />
          ) : (
            <MultiNodeSummary
              nodes={selectedNodes}
              typeColors={typeColors}
              onCollectAll={() => collectMany(selectedNodes.map((n) => n.id))}
            />
          )}
        </div>
      </div>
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

function baseName(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? p : p.slice(i + 1);
}

function ClaudeResultsPanel({
  results,
  collected,
  onToggle,
  onCollectAll,
}: {
  results: ClaudeResult[];
  collected: Set<string>;
  onToggle: (token: string) => void;
  onCollectAll: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium" style={{ color: "var(--theme-fg-muted)" }}>
          Claude results ({results.length})
        </span>
        <button
          onClick={onCollectAll}
          className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
          style={{
            background: "var(--theme-bg-surface)",
            color: "var(--theme-fg-muted)",
            border: "1px solid var(--theme-border)",
          }}
        >
          <Plus size={11} />
          Collect all
        </button>
      </div>
      <div className="flex flex-col gap-1">
        {results.map((r) => (
          <div key={r.fileId} className="flex flex-col">
            <CollectRow
              label={baseName(r.fileId)}
              sub="file"
              collected={collected.has(r.fileId)}
              onToggle={() => onToggle(r.fileId)}
            />
            {r.symbols.length > 0 && (
              <div className="flex flex-col pl-4">
                {r.symbols.map((s) => (
                  <CollectRow
                    key={s}
                    label={s}
                    collected={collected.has(s)}
                    onToggle={() => onToggle(s)}
                  />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function TypeBadge({ type, color }: { type: string; color: string }) {
  const bg = hexAlpha(color, 0.15) ?? "var(--theme-bg-surface)";
  return (
    <span
      className="text-[9px] font-bold px-1 rounded flex-shrink-0 uppercase"
      style={{ background: bg, color }}
    >
      {type}
    </span>
  );
}

function CollectRow({
  label,
  sub,
  collected,
  onToggle,
}: {
  label: string;
  sub?: string;
  collected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      onClick={onToggle}
      className="flex items-center gap-1.5 text-[11px] py-0.5 px-1 rounded cursor-pointer text-left w-full transition-colors hover:bg-[var(--theme-bg-hover)]"
      style={{ background: collected ? "var(--theme-bg-surface)" : "transparent" }}
    >
      <span
        className="flex items-center justify-center flex-shrink-0 rounded"
        style={{
          width: 14,
          height: 14,
          border: `1px solid ${collected ? "var(--theme-accent)" : "var(--theme-border)"}`,
          background: collected ? "var(--theme-accent)" : "transparent",
          color: "var(--theme-bg)",
        }}
      >
        {collected ? <Check size={10} /> : <Plus size={10} style={{ color: "var(--theme-fg-faint)" }} />}
      </span>
      {sub && <TypeBadge type={sub} color="var(--theme-fg-muted)" />}
      <span className="truncate flex-1" style={{ color: "var(--theme-fg)" }}>
        {label}
      </span>
    </button>
  );
}

function SingleNodeDetails({
  node,
  graph,
  importGraph,
  typeColors,
  collected,
  onToggle,
  onSetExclusive,
  isExclusive,
  depthFilter,
  onSetDepth,
}: {
  node: VizNode;
  graph: VizGraph;
  importGraph: ImportGraph;
  typeColors: Map<string, string>;
  collected: Set<string>;
  onToggle: (token: string) => void;
  onSetExclusive: (nodeId: string) => void;
  isExclusive: boolean;
  depthFilter: DepthFilter;
  onSetDepth: (d: DepthFilter) => void;
}) {
  const color = resolveNodeColor(node, typeColors);
  const adj = graph.adjacency.get(node.id);
  const outgoing = adj?.outgoing ?? [];
  const incoming = adj?.incoming ?? [];
  const igNode = importGraph.nodes.get(node.id);
  const exports = igNode?.exports ?? [];

  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="flex items-center gap-1.5">
          <TypeBadge type={node.type} color={color} />
          <span className="text-sm font-medium truncate" style={{ color: "var(--theme-fg)" }}>
            {node.label}
          </span>
        </div>
        <div className="text-[11px] mt-0.5 break-words" style={{ color: "var(--theme-fg-faint)" }}>
          {node.id}
        </div>
      </div>

      <div className="flex gap-1 flex-wrap">
        <ActionButton
          icon={<Eye size={12} />}
          label={isExclusive ? "Clear Focus" : "Focus"}
          onClick={() => onSetExclusive(node.id)}
          active={isExclusive}
        />
        <ActionButton
          icon={collected.has(node.id) ? <Check size={12} /> : <Plus size={12} />}
          label={collected.has(node.id) ? "File collected" : "Collect file"}
          onClick={() => onToggle(node.id)}
          active={collected.has(node.id)}
        />
      </div>

      {isExclusive && (
        <div className="flex items-center gap-2">
          <FunnelSimple size={12} style={{ color: "var(--theme-fg-muted)" }} />
          <span className="text-[11px]" style={{ color: "var(--theme-fg-muted)" }}>Depth:</span>
          {([1, 2, 3, "all"] as DepthFilter[]).map((d) => (
            <button
              key={String(d)}
              onClick={() => onSetDepth(d)}
              className="text-[11px] px-1.5 py-0.5 rounded cursor-pointer"
              style={{
                background: depthFilter === d ? "var(--theme-accent)" : "var(--theme-bg-surface)",
                color: depthFilter === d ? "var(--theme-bg)" : "var(--theme-fg-muted)",
              }}
            >
              {d === "all" ? "All" : d}
            </button>
          ))}
        </div>
      )}

      {exports.length > 0 && (
        <div>
          <div className="text-[11px] font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
            Exports ({exports.length})
          </div>
          <div className="flex flex-col gap-0.5">
            {exports.map((sym) => {
              const isComp = isComponentSymbol(sym, igNode?.extension ?? "");
              return (
                <CollectRow
                  key={`${sym.name}:${sym.line}`}
                  label={sym.name}
                  sub={isComp ? "component" : sym.kind}
                  collected={collected.has(sym.name)}
                  onToggle={() => onToggle(sym.name)}
                />
              );
            })}
          </div>
        </div>
      )}

      {outgoing.length > 0 && (
        <ConnectionList
          title={`Imports (${outgoing.length})`}
          icon={<ArrowRight size={11} />}
          ids={outgoing}
          graph={graph}
        />
      )}

      {incoming.length > 0 && (
        <ConnectionList
          title={`Imported by (${incoming.length})`}
          icon={<ArrowLeft size={11} />}
          ids={incoming}
          graph={graph}
        />
      )}
    </div>
  );
}

function ConnectionList({
  title,
  icon,
  ids,
  graph,
}: {
  title: string;
  icon: React.ReactNode;
  ids: string[];
  graph: VizGraph;
}) {
  return (
    <div>
      <div className="flex items-center gap-1 text-[11px] font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
        {icon}
        {title}
      </div>
      <div className="flex flex-col gap-0.5">
        {ids.map((id) => {
          const neighbor = graph.nodes.get(id);
          return (
            <div key={id} className="flex items-center gap-1.5 text-[11px] py-0.5 px-1 rounded">
              <span className="truncate" style={{ color: "var(--theme-fg)" }}>
                {neighbor?.label ?? id}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MultiNodeSummary({
  nodes,
  typeColors,
  onCollectAll,
}: {
  nodes: VizNode[];
  typeColors: Map<string, string>;
  onCollectAll: () => void;
}) {
  const typeCounts = new Map<string, number>();
  for (const node of nodes) {
    typeCounts.set(node.type, (typeCounts.get(node.type) || 0) + 1);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="text-sm" style={{ color: "var(--theme-fg)" }}>
        {nodes.length} files selected
      </div>

      <ActionButton
        icon={<Plus size={12} />}
        label={`Collect all ${nodes.length} files`}
        onClick={onCollectAll}
      />

      <div>
        <div className="text-[11px] font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
          By type
        </div>
        <div className="flex flex-col gap-0.5">
          {[...typeCounts.entries()].map(([type, count]) => {
            const color = typeColors.get(type) || "var(--theme-fg-faint)";
            return (
              <div key={type} className="flex items-center gap-1.5 text-[11px]">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: color }} />
                <span style={{ color: "var(--theme-fg)" }}>{type}</span>
                <span style={{ color: "var(--theme-fg-faint)" }}>({count})</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ActionButton({
  icon,
  label,
  onClick,
  active,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
      style={{
        background: active ? "var(--theme-accent)" : "var(--theme-bg-surface)",
        color: active ? "var(--theme-bg)" : "var(--theme-fg-muted)",
        border: "1px solid var(--theme-border)",
      }}
    >
      {icon}
      {label}
    </button>
  );
}
