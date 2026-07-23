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

// One node kind for now: a generic "step" that will later run an agent turn.
// Sub-plans 02–03 widen `data`; keep it plain/serializable.
export type StepNodeData = {
  label: string;
  [key: string]: unknown;
};

export type FlowNode = Node<StepNodeData>;

export const nodesAtom = atom<FlowNode[]>([]);
export const edgesAtom = atom<Edge[]>([]);

// Monotonic within a session so re-adding after a delete never reuses an id.
let seq = 0;

export const onNodesChangeAtom = atom(null, (get, set, changes: NodeChange<FlowNode>[]) => {
  set(nodesAtom, applyNodeChanges(changes, get(nodesAtom)));
});

export const onEdgesChangeAtom = atom(null, (get, set, changes: EdgeChange[]) => {
  set(edgesAtom, applyEdgeChanges(changes, get(edgesAtom)));
});

export const onConnectAtom = atom(null, (get, set, connection: Connection) => {
  set(edgesAtom, addEdge(connection, get(edgesAtom)));
});

export const addStepNodeAtom = atom(null, (get, set) => {
  const nodes = get(nodesAtom);
  seq += 1;
  const node: FlowNode = {
    id: `step-${seq}`,
    type: "step",
    // Gentle cascade so successive adds don't stack exactly on top of each other.
    position: { x: 160 + (nodes.length % 5) * 40, y: 100 + nodes.length * 64 },
    data: { label: `Step ${seq}` },
  };
  set(nodesAtom, [...nodes, node]);
});
