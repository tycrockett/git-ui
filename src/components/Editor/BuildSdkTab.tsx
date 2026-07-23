import { useCallback } from "react";
import { useAtom, useSetAtom } from "jotai";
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
  NODE_SEED_MIME,
  type FlowNode,
  type NodeSeed,
} from "../../stores/orchestratorStore";
import { OrchestratorNode } from "./OrchestratorNode";
import { OrchestratorPalette } from "./OrchestratorPalette";
import { OrchestratorInspector } from "./OrchestratorInspector";
import { Plus } from "@phosphor-icons/react";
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
        <button
          onClick={() => addNode({ seed: { type: "step" } })}
          className="flex items-center gap-1.5 text-xs px-3 py-1 rounded flex-shrink-0"
          style={{ background: "var(--theme-accent)", color: "var(--theme-bg)" }}
        >
          <Plus size={12} />
          Add Step
        </button>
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
    </div>
  );
}
