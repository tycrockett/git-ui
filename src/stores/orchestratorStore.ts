import { atom } from "jotai";
import {
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  type Node,
  type Edge,
  type NodeChange,
  type EdgeChange,
  type Connection,
} from "@xyflow/react";

// A step runs an agent turn (prompt + attached skills/tools/subagents); loop and
// branch are control nodes. The kind lives on the React Flow `node.type`; `data`
// carries the seed + (sub-plan 03) config. Kept plain/serializable for export.
export type NodeKind = "step" | "loop" | "branch";

// Final, serializable per-node config the exporter (04) consumes. Superset over
// the three kinds — the exporter/inspector read only the fields relevant to a
// node's `type`. ponytail: one flat shape beats a union that needs narrowing at
// every read; unused fields carry harmless defaults.
export type OrchestratorNodeData = {
  label: string;
  prompt: string; // step: the agent-turn prompt
  blockIds: string[]; // step: attached discovered-block ids
  tools: string[]; // step: attached built-in tool names
  count: number; // loop: iteration count
  condition: string; // loop: until-condition label / branch: condition label
  [key: string]: unknown;
};

export type FlowNode = Node<OrchestratorNodeData>;

// Built-in tool names offered as palette items (Claude Agent SDK surface).
export const BUILTIN_TOOLS = [
  "Read", "Write", "Edit", "Bash", "Glob", "Grep",
  "WebSearch", "WebFetch", "Task", "TodoWrite", "NotebookEdit",
] as const;

// The MIME type + payload a palette item carries onto the canvas.
export const NODE_SEED_MIME = "application/orchestrator-seed";
export type NodeSeed = {
  type: NodeKind;
  label?: string; // defaults to a numbered step
  blockId?: string; // discovered-block id (step seed)
  tool?: string; // built-in tool name (step seed)
};

export const nodesAtom = atom<FlowNode[]>([]);
export const edgesAtom = atom<Edge[]>([]);

// Monotonic within a session so re-adding after a delete never reuses an id.
let seq = 0;

const cascade = (n: number) => ({ x: 220 + (n % 5) * 40, y: 90 + n * 64 });

export const onNodesChangeAtom = atom(null, (get, set, changes: NodeChange<FlowNode>[]) => {
  set(nodesAtom, applyNodeChanges(changes, get(nodesAtom)));
});

export const onEdgesChangeAtom = atom(null, (get, set, changes: EdgeChange[]) => {
  set(edgesAtom, applyEdgeChanges(changes, get(edgesAtom)));
});

export const onConnectAtom = atom(null, (get, set, connection: Connection) => {
  set(edgesAtom, addEdge(connection, get(edgesAtom)));
});

// Adds a node seeded from a palette item (or a generic step). `position` comes
// from a canvas drop; without it, nodes cascade so clicks don't stack exactly.
export const addNodeAtom = atom(
  null,
  (get, set, arg: { seed: NodeSeed; position?: { x: number; y: number } }) => {
    const nodes = get(nodesAtom);
    seq += 1;
    const { seed } = arg;
    const node: FlowNode = {
      id: `${seed.type}-${seq}`,
      type: seed.type,
      position: arg.position ?? cascade(nodes.length),
      data: {
        label: seed.label ?? `Step ${seq}`,
        prompt: "",
        blockIds: seed.blockId ? [seed.blockId] : [],
        tools: seed.tool ? [seed.tool] : [],
        count: 3,
        condition: "",
      },
    };
    set(nodesAtom, [...nodes, node]);
  },
);

// The single selected node (React Flow tracks `selected` through the change
// handlers), or null. Drives the inspector.
export const selectedNodeAtom = atom((get) => get(nodesAtom).find((n) => n.selected) ?? null);

export const patchNodeDataAtom = atom(
  null,
  (get, set, arg: { id: string; patch: Partial<OrchestratorNodeData> }) => {
    set(
      nodesAtom,
      get(nodesAtom).map((n) =>
        n.id === arg.id ? { ...n, data: { ...n.data, ...arg.patch } } : n,
      ),
    );
  },
);
