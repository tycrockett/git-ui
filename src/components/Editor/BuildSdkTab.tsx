import { useCallback, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  ReactFlow,
  ReactFlowProvider,
  Controls,
  Background,
  BackgroundVariant,
  MarkerType,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  nodesAtom,
  edgesAtom,
  onNodesChangeAtom,
  onEdgesChangeAtom,
  onConnectAtom,
  addNodeAtom,
  exportPreviewAtom,
  canExportAtom,
  exportStatusAtom,
  exportAtom,
  NODE_SEED_MIME,
  type FlowNode,
  type NodeSeed,
} from "../../stores/orchestratorStore";
import { settingsAtom } from "../../stores/directoryStore";
import { OrchestratorNode } from "./OrchestratorNode";
import { OrchestratorPalette } from "./OrchestratorPalette";
import { OrchestratorInspector } from "./OrchestratorInspector";
import { Plus, Export as ExportIcon, Code } from "@phosphor-icons/react";
import { ForgeCrest, ForgeDivider } from "./forgeArt";

const nodeTypes = { step: OrchestratorNode, loop: OrchestratorNode, branch: OrchestratorNode };

// Medieval display font, scoped to Forge titles (not body text).
const FORGE_FONT = "'Cinzel', serif";
const labelStyle = { color: "var(--theme-fg-faint)", fontFamily: FORGE_FONT };
const titleStyle = { fontFamily: FORGE_FONT, letterSpacing: "0.08em" };

export function BuildSdkTab() {
  return (
    <ReactFlowProvider>
      <BuildSdkTabInner />
    </ReactFlowProvider>
  );
}

function BuildSdkTabInner() {
  const [nodes] = useAtom(nodesAtom);
  const [edges] = useAtom(edgesAtom);
  const onNodesChange = useSetAtom(onNodesChangeAtom);
  const onEdgesChange = useSetAtom(onEdgesChangeAtom);
  const onConnect = useSetAtom(onConnectAtom);
  const addNode = useSetAtom(addNodeAtom);
  const preview = useAtomValue(exportPreviewAtom);
  const canExport = useAtomValue(canExportAtom);
  const exportStatus = useAtomValue(exportStatusAtom);
  const runExport = useSetAtom(exportAtom);
  const settings = useAtomValue(settingsAtom);
  const [showPreview, setShowPreview] = useState(true);
  const { screenToFlowPosition } = useReactFlow();

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const raw = e.dataTransfer.getData(NODE_SEED_MIME);
      if (!raw) return;
      let seed: NodeSeed;
      try {
        seed = JSON.parse(raw);
      } catch {
        return;
      }
      const position = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      addNode({ seed, position });
    },
    [screenToFlowPosition, addNode],
  );

  return (
    <div
      data-hint-group="forge"
      className="flex flex-col h-full w-full"
      style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}
    >
      <div
        className="flex items-center justify-between px-4 py-3 flex-shrink-0 gap-3"
        style={{ background: "var(--theme-bg-surface)" }}
      >
        <div className="min-w-0 flex items-center gap-2.5">
          <ForgeCrest />
          <div className="min-w-0">
            <div className="text-lg font-semibold" style={titleStyle}>The Forge</div>
            <div className="text-xs" style={labelStyle}>
              Wire steps into a runnable Claude agent flow.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {exportStatus.state !== "idle" && (
            <span
              className="text-xs max-w-xs truncate"
              style={{
                color: exportStatus.state === "error" ? "var(--theme-gutter-deleted)" : "var(--theme-fg-muted)",
              }}
            >
              {exportStatus.message}
            </span>
          )}
          <button
            onClick={() => setShowPreview((v) => !v)}
            className="flex items-center gap-1.5 text-xs px-2 py-1 rounded"
            style={{
              background: showPreview ? "var(--theme-bg-widget)" : "transparent",
              color: showPreview ? "var(--theme-fg)" : "var(--theme-fg-faint)",
            }}
            title="Toggle the generated-script preview"
          >
            <Code size={12} />
            Preview
          </button>
          <button
            onClick={() => addNode({ seed: { type: "step" } })}
            className="flex items-center gap-1.5 text-xs px-3 py-1 rounded"
            style={{ background: "var(--theme-bg-widget)", color: "var(--theme-fg)" }}
          >
            <Plus size={12} />
            Add Step
          </button>
          <button
            onClick={() => runExport(settings.directory)}
            disabled={!canExport}
            className="flex items-center gap-1.5 text-xs px-3 py-1 rounded disabled:opacity-50"
            style={{ background: "var(--theme-accent)", color: "var(--theme-bg)" }}
            title={canExport ? "Write orchestrate.py to the project root" : "Add a step with a prompt first"}
          >
            <ExportIcon size={12} />
            Export
          </button>
        </div>
      </div>
      <ForgeDivider />

      <div className="flex flex-1 min-h-0">
        <OrchestratorPalette />
        <div className="flex-1 min-w-0" onDrop={onDrop} onDragOver={onDragOver}>
          <ReactFlow<FlowNode>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            defaultEdgeOptions={{
              style: { stroke: "var(--theme-fg-faint)" },
              markerEnd: { type: MarkerType.ArrowClosed, color: "var(--theme-fg-faint)" },
            }}
            connectionLineStyle={{ stroke: "var(--theme-accent)" }}
            deleteKeyCode={["Backspace", "Delete"]}
            fitView
            minZoom={0.2}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
          >
            <Controls />
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--theme-border-subtle)" />
          </ReactFlow>
        </div>
        <OrchestratorInspector />
      </div>

      {showPreview && (
        <div className="flex flex-col flex-shrink-0 border-t" style={{ height: "34%", borderColor: "var(--theme-border)" }}>
          <div className="text-xs px-3 py-1 flex-shrink-0" style={labelStyle}>
            orchestrate.py
          </div>
          <pre
            className="flex-1 overflow-auto text-xs font-mono px-3 py-2 m-0"
            style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
          >
            {preview}
          </pre>
        </div>
      )}
    </div>
  );
}
