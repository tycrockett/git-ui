// The element last shift+clicked in a web tab, waiting for Claude to ask for it
// with the getInspectedElement MCP tool. Module-level so it survives the WebTab
// unmount a workspace switch causes, and one slot because only the last click
// is ever interesting.

export type InspectedElement = {
  selector: string;
  tag: string;
  id: string | null;
  classes: string | null;
  text: string;
  attrs: Record<string, string>;
  rect: { x: number; y: number; width: number; height: number };
  url: string;
  outerHTML: string;
  image?: string | null;
};

let inspected: InspectedElement | null = null;

export function setInspected(el: InspectedElement) {
  inspected = el;
}

export function getInspected(): InspectedElement | null {
  return inspected;
}
