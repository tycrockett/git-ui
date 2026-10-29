import { atom, getDefaultStore } from "jotai";

// What Claude has drawn over each web tab with `browse` draw, in page coordinates
// (viewport + scroll at draw time) so WebTab can move it with the page.

type Point = [number, number];
type Style = { color?: string; label?: string };

export type Shape = Style &
  (
    | { type: "box"; x: number; y: number; width: number; height: number }
    | { type: "arrow"; from: Point; to: Point }
    | { type: "text"; x: number; y: number; text: string }
    | { type: "path"; points: Point[] }
  );

export const overlayAtom = atom<Record<string, Shape[]>>({});

export function drawShapes(tabId: string, shapes: Shape[]) {
  const store = getDefaultStore();
  const all = store.get(overlayAtom);
  store.set(overlayAtom, { ...all, [tabId]: [...(all[tabId] || []), ...shapes] });
}

export function clearShapes(tabId: string) {
  const store = getDefaultStore();
  const all = store.get(overlayAtom);
  if (!all[tabId]) return;
  const { [tabId]: _, ...rest } = all;
  store.set(overlayAtom, rest);
}
