// Webview scroll offsets keyed by tab id. Kept here (not in WebTab.tsx or
// editorStore.ts) to avoid circular deps, and module-level so it survives the
// WebTab unmount a workspace switch causes.

const offsets = new Map<string, number>();

export function setWebviewScroll(tabId: string, y: number) {
  offsets.set(tabId, y);
}

export function getWebviewScroll(tabId: string): number | undefined {
  return offsets.get(tabId);
}
