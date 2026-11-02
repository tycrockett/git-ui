// The web tab the `browse` MCP tool acts on: whichever one is visible. Held here
// rather than in an atom because the value is a live <webview> DOM node.
// ponytail: one slot — two split columns both showing a web tab will fight over
// it. Key by tab id once getWorkspaceTabs reports web tabs for Claude to name.

type Active = { tabId: string; el: unknown; armed: boolean };

let active: Active | null = null;

export function setActiveWebview(tabId: string, el: unknown) {
  active = { tabId, el, armed: active?.tabId === tabId ? active.armed : false };
}

export function clearActiveWebview(tabId: string, el: unknown) {
  if (active?.tabId === tabId && active.el === el) active = null;
}

export function setArmed(tabId: string, armed: boolean) {
  if (active?.tabId === tabId) active.armed = armed;
}

export function getActiveWebview(): Active | null {
  return active;
}
