import { useEffect } from "react";
import { getDefaultStore } from "jotai";
import * as monaco from "monaco-editor";
import {
  columnsStateAtom,
  openFileAtom,
  openFileAtLineAtom,
  openDiffAtom,
  closeTabAtom,
  saveFileAtom,
} from "../stores/editorStore";
import {
  connectedSessionAtom,
  applyFocusSetAtom,
  callgraphErrorAtom,
  disconnectCallgraphAtom,
} from "../stores/callgraphStore";
import { settingsAtom } from "../stores/directoryStore";

const store = getDefaultStore();

type McpToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

function textResult(text: string): McpToolResult {
  return { content: [{ type: "text", text }] };
}

function errorResult(message: string): McpToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

async function handleToolCall(name: string, args: any): Promise<McpToolResult> {
  switch (name) {
    case "openFile":
      return handleOpenFile(args);
    case "getOpenEditors":
      return handleGetOpenEditors();
    case "getCurrentSelection":
    case "getLatestSelection":
      return handleGetCurrentSelection();
    case "getDiagnostics":
      return handleGetDiagnostics(args);
    case "saveDocument":
      return handleSaveDocument(args);
    case "checkDocumentDirty":
      return handleCheckDocumentDirty(args);
    case "openDiff":
      return handleOpenDiff(args);
    case "close_tab":
      return handleCloseTab(args);
    case "closeAllDiffTabs":
      return handleCloseAllDiffTabs();
    case "setCallgraphFocus":
      return handleSetCallgraphFocus(args);
    default:
      return errorResult(`Unknown tool: ${name}`);
  }
}

// Rejections surface on the canvas too — returning them only to the caller left
// the user staring at an empty graph with no reason for it.
function refuse(reason: string): McpToolResult {
  store.set(callgraphErrorAtom, reason);
  return errorResult(reason);
}

// The MCP socket carries no session identity, so attribute by activity: the
// selected session being mid-turn is the caller. Sole live session in the
// directory is accepted regardless — its registry status lags behind the call.
// Matched on sessionId, never pid: a resumed claude keeps the session and gets
// a new process, which would otherwise brick a connected tab for good.
async function handleSetCallgraphFocus(args: any): Promise<McpToolResult> {
  const connected = store.get(connectedSessionAtom);
  if (!connected) return refuse("No Claude session is connected to this callgraph.");

  const paths = Array.isArray(args?.paths) ? args.paths : null;
  if (!paths) return errorResult("paths is required");

  const sessions = await window.claude.sessions(store.get(settingsAtom).directory);
  const mine = sessions.find((s) => s.sessionId === connected.sessionId);
  if (!mine) {
    // Drop the dead connection so the picker comes back — otherwise the tab is
    // stuck on a session that can never answer again.
    const reason = `The connected Claude session (${connected.label ?? connected.sessionId}) is gone. Pick another one.`;
    store.set(disconnectCallgraphAtom);
    return refuse(reason);
  }
  if (mine.status !== "busy" && sessions.length > 1) {
    return refuse("Another Claude session in this directory tried to drive the callgraph.");
  }

  const entries = paths
    .filter((p: any) => p && typeof p.path === "string")
    .map((p: any) => ({ path: p.path, role: p.role === "context" ? "context" : "focus" as const }));

  store.set(callgraphErrorAtom, null);
  store.set(applyFocusSetAtom, entries);
  return textResult(`Callgraph focused on ${entries.length} file(s)`);
}

async function handleOpenFile(args: any): Promise<McpToolResult> {
  const { filePath, startText, endText } = args || {};
  if (!filePath) return errorResult("filePath is required");

  if (startText || endText) {
    // Need to find line numbers from text markers
    try {
      const content = await window.file.read(filePath);
      const lines = content.split("\n");
      let startLine = 1;
      let startCol = 1;
      if (startText) {
        for (let i = 0; i < lines.length; i++) {
          const col = lines[i].indexOf(startText);
          if (col !== -1) {
            startLine = i + 1;
            startCol = col + 1;
            break;
          }
        }
      }
      await store.set(openFileAtLineAtom, { filePath, line: startLine, column: startCol });
    } catch {
      await store.set(openFileAtom, filePath);
    }
  } else {
    await store.set(openFileAtom, filePath);
  }

  return textResult(`Opened ${filePath}`);
}

function handleGetOpenEditors(): McpToolResult {
  const state = store.get(columnsStateAtom);
  const editors: Array<{ filePath: string; isActive: boolean; isDirty: boolean; mode: string }> = [];

  for (const group of state.groups) {
    for (let i = 0; i < group.tabs.length; i++) {
      const tab = group.tabs[i];
      const isActive = group.id === state.activeGroupId && i === group.activeIndex;
      editors.push({
        filePath: tab.filePath || tab.id,
        isActive,
        isDirty: tab.isDirty,
        mode: tab.mode,
      });
    }
  }

  return textResult(JSON.stringify(editors));
}

function handleGetCurrentSelection(): McpToolResult {
  const editors = monaco.editor.getEditors();
  for (const editor of editors) {
    if (!editor.hasTextFocus()) continue;
    const selection = editor.getSelection();
    const model = editor.getModel();
    if (!selection || !model) continue;

    const selectedText = model.getValueInRange(selection);
    const filePath = model.uri.path;
    return textResult(
      JSON.stringify({
        filePath,
        startLine: selection.startLineNumber,
        startColumn: selection.startColumn,
        endLine: selection.endLineNumber,
        endColumn: selection.endColumn,
        text: selectedText,
      })
    );
  }

  // No focused editor with selection — try any editor with a non-empty selection
  for (const editor of editors) {
    const selection = editor.getSelection();
    const model = editor.getModel();
    if (!selection || !model || selection.isEmpty()) continue;

    const selectedText = model.getValueInRange(selection);
    const filePath = model.uri.path;
    return textResult(
      JSON.stringify({
        filePath,
        startLine: selection.startLineNumber,
        startColumn: selection.startColumn,
        endLine: selection.endLineNumber,
        endColumn: selection.endColumn,
        text: selectedText,
      })
    );
  }

  return textResult(JSON.stringify({ text: "" }));
}

function handleGetDiagnostics(args: any): McpToolResult {
  const markers = monaco.editor.getModelMarkers({});
  let filtered = markers;

  if (args?.uri) {
    const targetPath = args.uri.replace("file://", "");
    filtered = markers.filter((m) => m.resource.path === targetPath);
  }

  const diagnostics = filtered.map((m) => ({
    filePath: m.resource.path,
    severity: m.severity === 8 ? "error" : m.severity === 4 ? "warning" : m.severity === 2 ? "info" : "hint",
    message: m.message,
    startLine: m.startLineNumber,
    startColumn: m.startColumn,
    endLine: m.endLineNumber,
    endColumn: m.endColumn,
    source: m.source || "",
  }));

  return textResult(JSON.stringify(diagnostics));
}

async function handleSaveDocument(args: any): Promise<McpToolResult> {
  const { filePath } = args || {};
  if (!filePath) return errorResult("filePath is required");

  const state = store.get(columnsStateAtom);
  for (const group of state.groups) {
    for (const tab of group.tabs) {
      if (tab.filePath === filePath && tab.mode === "file") {
        await store.set(saveFileAtom, tab.id);
        return textResult(`Saved ${filePath}`);
      }
    }
  }

  return errorResult(`File not open: ${filePath}`);
}

function handleCheckDocumentDirty(args: any): McpToolResult {
  const { filePath } = args || {};
  if (!filePath) return errorResult("filePath is required");

  const state = store.get(columnsStateAtom);
  for (const group of state.groups) {
    for (const tab of group.tabs) {
      if (tab.filePath === filePath) {
        return textResult(JSON.stringify({ isDirty: tab.isDirty }));
      }
    }
  }

  return textResult(JSON.stringify({ isDirty: false, notOpen: true }));
}

async function handleOpenDiff(args: any): Promise<McpToolResult> {
  const { old_file_path, new_file_contents } = args || {};
  if (!old_file_path) return errorResult("old_file_path is required");

  let original = "";
  try {
    original = await window.file.read(old_file_path);
  } catch {
    // File might not exist yet
  }

  store.set(openDiffAtom, {
    original,
    modified: new_file_contents || "",
    filePath: old_file_path,
  });

  return textResult(`Opened diff for ${old_file_path}`);
}

function handleCloseTab(args: any): McpToolResult {
  const { tab_name } = args || {};
  if (!tab_name) return errorResult("tab_name is required");

  const state = store.get(columnsStateAtom);
  for (const group of state.groups) {
    for (let i = 0; i < group.tabs.length; i++) {
      const tab = group.tabs[i];
      const name = tab.filePath.split("/").pop() || tab.filePath;
      if (tab.id === tab_name || tab.filePath === tab_name || name === tab_name) {
        // Temporarily set active group so closeTabAtom works on the right group
        store.set(columnsStateAtom, { ...state, activeGroupId: group.id });
        store.set(closeTabAtom, i);
        return textResult(`Closed tab: ${tab_name}`);
      }
    }
  }

  return errorResult(`Tab not found: ${tab_name}`);
}

function handleCloseAllDiffTabs(): McpToolResult {
  const state = store.get(columnsStateAtom);
  let closed = 0;

  // Close in reverse order to avoid index shifting issues
  for (const group of state.groups) {
    const diffIndices = group.tabs
      .map((t, i) => (t.mode === "diff" ? i : -1))
      .filter((i) => i !== -1)
      .reverse();

    for (const idx of diffIndices) {
      // Re-read state each time since closeTabAtom mutates it
      const current = store.get(columnsStateAtom);
      store.set(columnsStateAtom, { ...current, activeGroupId: group.id });
      store.set(closeTabAtom, idx);
      closed++;
    }
  }

  return textResult(`Closed ${closed} diff tab(s)`);
}

export function useMcpBridge() {
  useEffect(() => {
    const unsub = window.mcp.onRequest(async (req) => {
      const { requestId, channel, data } = req;

      try {
        if (channel === "mcp:tool-call") {
          const result = await handleToolCall(data.name, data.arguments);
          window.mcp.respond(requestId, result);
        } else if (channel === "mcp:control") {
          // Handle control messages if needed in the future
          window.mcp.respond(requestId, { type: `${data.type}_response` });
        } else {
          window.mcp.respond(requestId, null, `Unknown channel: ${channel}`);
        }
      } catch (err: any) {
        window.mcp.respond(requestId, null, err?.message || "Unknown error");
      }
    });

    return () => {
      unsub();
    };
  }, []);
}
