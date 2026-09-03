import type { Edge, Node } from "@xyflow/react";
import { computeHierarchicalLayout } from "../graphLayout";

// Laying out boxes inside boxes. React Flow positions a child relative to its
// parent, so each level is laid out on its own and a parent is only sized once its
// children are placed -- which is why this walks depth-first.

export const CARD_WIDTH = 220;
export const CARD_HEIGHT = 120;
const PAD = 18;
const HEADER = 38;
const MIN_BOX = 260;

type Size = { w: number; h: number };

export function layoutNested(nodes: Node[], edges: Edge[]): Node[] {
  const byParent = new Map<string, Node[]>();
  for (const node of nodes) {
    const key = node.parentId ?? "";
    const list = byParent.get(key) ?? [];
    list.push(node);
    byParent.set(key, list);
  }

  const size = new Map<string, Size>();
  const placed = new Map<string, Node[]>();

  const own = (node: Node): Size => ({
    w: node.measured?.width ?? (typeof node.width === "number" ? node.width : CARD_WIDTH),
    h: node.measured?.height ?? (typeof node.height === "number" ? node.height : CARD_HEIGHT),
  });

  const level = (parentId: string) => {
    const group = byParent.get(parentId) ?? [];
    if (!group.length) return;
    for (const node of group) level(node.id);

    const sized = group.map((node) => {
      const inner = placed.get(node.id);
      if (!inner?.length) {
        // A box whose contents just folded away still carries the size it was drawn at,
        // and that size is fed back in as `measured` next pass. Without dropping it, a
        // district that empties on a zoom out stands as a large empty field.
        const bare = node.style?.height
          ? { ...node, width: undefined, height: undefined, measured: undefined, style: { ...node.style, width: undefined, height: undefined } }
          : node;
        size.set(node.id, own(bare));
        return bare;
      }
      let right = 0;
      let bottom = 0;
      for (const child of inner) {
        const childSize = size.get(child.id)!;
        right = Math.max(right, child.position.x + childSize.w);
        bottom = Math.max(bottom, child.position.y + childSize.h);
      }
      const box = { w: Math.max(MIN_BOX, right + PAD), h: bottom + PAD };
      size.set(node.id, box);
      // React Flow sizes a group node from style, and dagre reads width/height, so
      // an expanded box has to carry the same number in both. `measured` is overwritten
      // too: it is what the ranking prefers, and the stale size a box was last drawn at
      // is exactly how a box ends up laid on top of its sibling.
      return {
        ...node,
        width: box.w,
        height: box.h,
        measured: { width: box.w, height: box.h },
        style: { ...node.style, width: box.w, height: box.h },
      };
    });

    const ids = new Set(group.map((n) => n.id));
    const within = edges.filter((e) => ids.has(e.source) && ids.has(e.target));
    const laid = computeHierarchicalLayout(sized, within, {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      measure: true,
    });

    if (parentId === "") {
      placed.set(parentId, laid);
      return;
    }
    // Inside a box, coordinates start at the box's own padding, under its title bar.
    let minX = Infinity;
    let minY = Infinity;
    for (const node of laid) {
      minX = Math.min(minX, node.position.x);
      minY = Math.min(minY, node.position.y);
    }
    placed.set(
      parentId,
      laid.map((node) => ({
        ...node,
        position: { x: node.position.x - minX + PAD, y: node.position.y - minY + HEADER },
      })),
    );
  };

  level("");

  // Parents must come before their children in the array React Flow is handed.
  const out: Node[] = [];
  const emit = (parentId: string) => {
    for (const node of placed.get(parentId) ?? []) {
      out.push(node);
      emit(node.id);
    }
  };
  emit("");
  return out;
}
