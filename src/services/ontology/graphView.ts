import { atOrAbove, tierRank, type Tier } from "./tiers";
import type { LifecycleState, OntologyRecord, PortDirection, RelationshipType } from "./types";

// What the canvas draws at the level the user has opened, and at the distance they are
// standing. Hierarchy is drawn as nesting, never as edges, so the only edges here are
// real interactions -- which is also why dagre can rank on them without the tree
// fighting the flow.

export type ViewNode = {
  id: string;
  kind: "container" | "component";
  // Set when the node sits inside an expanded container or an opened component: React
  // Flow's own subflow parent, so the child is positioned relative to what holds it.
  parentId?: string;
  expanded?: boolean;
  unassigned?: boolean;
};

export type ViewEdge = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  types: RelationshipType[];
  state: LifecycleState;
  count: number;
  relationshipIds: string[];
};

export type View = { nodes: ViewNode[]; edges: ViewEdge[] };

type Endpoint = { node: string; handle?: string };

// What a relationship says about architecture rather than about implementation. Below
// the building tier only these are drawn: the rest is how the work actually happens,
// which is not the question you are asking from across the world.
const ARCHITECTURAL = new Set<RelationshipType>([
  "depends_on",
  "integrates_with",
  "routes_to",
  "sends",
  "receives",
  "produces",
  "consumes",
  "triggers",
  "schedules",
  "stores",
]);

export const drawsRelationship = (type: RelationshipType, tier: Tier): boolean =>
  tierRank(tier) >= tierRank("building") || ARCHITECTURAL.has(type);

export function buildView(
  record: OntologyRecord,
  expandedIn: Iterable<string>,
  tier: Tier = "implementation",
): View {
  const { containers, components } = record;
  const expanded = new Set(expandedIn);

  const owner = new Map<string, string>();
  for (const c of Object.values(containers)) for (const m of c.componentIds) owner.set(m, c.id);

  const parentOf = (id: string): string | null => {
    const parent = components[id]?.parentId;
    return parent && components[parent] ? parent : null;
  };

  const rootOf = (id: string): string => {
    let at = id;
    const seen = new Set<string>();
    while (!seen.has(at)) {
      seen.add(at);
      const parent = parentOf(at);
      if (!parent) return at;
      at = parent;
    }
    return at;
  };

  // Membership is recorded on the outermost component, and everything under it inherits
  // the container that holds its root.
  const holderOf = (id: string): string | undefined => owner.get(id) ?? owner.get(rootOf(id));

  const visibleCache = new Map<string, boolean>();
  const containerVisible = (id: string): boolean => {
    const hit = visibleCache.get(id);
    if (hit !== undefined) return hit;
    const container = containers[id];
    if (!container) return false;
    visibleCache.set(id, false);
    const parent = container.parentId;
    const value = !parent || !containers[parent] ? true : containerVisible(parent) && expanded.has(parent);
    visibleCache.set(id, value);
    return value;
  };

  const nearestVisible = (id: string): string | null => {
    let at: string | null = id;
    const seen = new Set<string>();
    while (at && !seen.has(at)) {
      seen.add(at);
      if (containerVisible(at)) return at;
      at = containers[at]?.parentId ?? null;
    }
    return null;
  };

  const opened = (id: string) => containerVisible(id) && expanded.has(id);

  // Tier is the floor. A component below it folds into whatever holds it rather than
  // shrinking, and opening one landmark by hand lifts the floor for its contents alone
  // -- which is what makes entering a service work without zooming the whole world in.
  const drawnCache = new Map<string, boolean>();
  const componentDrawn = (id: string): boolean => {
    const hit = drawnCache.get(id);
    if (hit !== undefined) return hit;
    const component = components[id];
    if (!component) return false;
    drawnCache.set(id, false);
    const parent = parentOf(id);
    // Opening something implies seeing it, so an opened landmark holds its own place
    // even when the tier would have folded it away.
    const shown =
      atOrAbove(component.type, tier) ||
      expanded.has(id) ||
      (parent ? expanded.has(parent) : false);
    const holder = holderOf(id);
    const reachable = parent ? componentDrawn(parent) : !holder || opened(holder);
    const value = shown && reachable;
    drawnCache.set(id, value);
    return value;
  };

  const nodes: ViewNode[] = [];
  for (const container of Object.values(containers)) {
    if (!containerVisible(container.id)) continue;
    const parent = container.parentId;
    const node: ViewNode = { id: container.id, kind: "container", expanded: expanded.has(container.id) };
    if (parent && containers[parent] && expanded.has(parent)) node.parentId = parent;
    nodes.push(node);
  }
  for (const component of Object.values(components)) {
    if (!componentDrawn(component.id)) continue;
    const parent = parentOf(component.id);
    if (parent) {
      nodes.push({ id: component.id, kind: "component", parentId: parent });
      continue;
    }
    const holder = holderOf(component.id);
    if (!holder) {
      nodes.push({ id: component.id, kind: "component", unassigned: true });
      continue;
    }
    nodes.push({ id: component.id, kind: "component", parentId: holder });
  }

  // A landmark with something drawn inside it is a frame, not a card, and the layout has
  // to size it from its contents.
  const holding = new Set(nodes.map((n) => n.parentId).filter((id): id is string => !!id));
  for (const node of nodes) if (node.kind === "component" && holding.has(node.id)) node.expanded = true;

  const resolve = (id: string, direction: PortDirection): Endpoint | null => {
    if (containers[id]) {
      const visible = nearestVisible(id);
      return visible ? { node: visible } : null;
    }
    if (!components[id]) return null;
    // The nearest ancestor actually on the canvas is what a folded thing speaks through.
    let at: string | null = id;
    const seen = new Set<string>();
    while (at && !seen.has(at)) {
      seen.add(at);
      if (componentDrawn(at)) return { node: at };
      at = parentOf(at);
    }
    const root = rootOf(id);
    const holder = holderOf(root);
    if (!holder) return null;
    const visible = nearestVisible(holder);
    if (!visible) return null;
    // A collapsed responsibility speaks through its boundary: the crossing edge lands
    // on the port that names this internal, and on the box itself when none does.
    const port = containers[visible].ports.find(
      (p) => p.direction === direction && (p.componentIds.includes(root) || p.componentIds.includes(id)),
    );
    return port ? { node: visible, handle: port.id } : { node: visible };
  };

  const drawn = new Set(nodes.map((n) => n.id));
  const merged = new Map<string, ViewEdge>();

  for (const rel of Object.values(record.relationships)) {
    if (!drawsRelationship(rel.type, tier)) continue;
    const from = resolve(rel.source, "out");
    const to = resolve(rel.target, "in");
    if (!from || !to) continue;
    if (!drawn.has(from.node) || !drawn.has(to.node)) continue;
    // Both ends inside one collapsed container is internal detail, not a line.
    if (from.node === to.node) continue;

    const id = [from.node, from.handle ?? "", to.node, to.handle ?? ""].join("|");
    const prev = merged.get(id);
    if (!prev) {
      const edge: ViewEdge = {
        id,
        source: from.node,
        target: to.node,
        types: [rel.type],
        state: rel.state,
        count: 1,
        relationshipIds: [rel.id],
      };
      if (from.handle) edge.sourceHandle = from.handle;
      if (to.handle) edge.targetHandle = to.handle;
      merged.set(id, edge);
      continue;
    }
    if (!prev.types.includes(rel.type)) prev.types.push(rel.type);
    prev.count++;
    prev.relationshipIds.push(rel.id);
    // A folded edge only keeps a state the whole fold agrees on.
    if (prev.state !== rel.state) prev.state = "discovered";
  }

  return { nodes, edges: [...merged.values()] };
}

// Everything a collapsed card has to say about what it is hiding.
export function hiddenInside(record: OntologyRecord, containerId: string): number {
  const container = record.containers[containerId];
  if (!container) return 0;
  const children = Object.values(record.containers).filter((c) => c.parentId === containerId).length;
  return container.componentIds.length + children;
}
