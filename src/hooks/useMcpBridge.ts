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
  callgraphByDirAtom,
  applyFlowAtom,
  callgraphErrorAtom,
  flowAtom,
  selectedStepsAtom,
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
    case "setFlow":
      return handleSetFlow(args);
    case "getSelectedFlow":
      return handleGetSelectedFlow(args);
    default:
      return errorResult(`Unknown tool: ${name}`);
  }
}

// Rejections surface on the canvas too -- returning them only to the caller left
// the user staring at an empty graph with no reason for it.
function refuse(reason: string): McpToolResult {
  store.set(callgraphErrorAtom, reason);
  return errorResult(reason);
}

// The tool call carries no transport-level identity, so the caller names its cwd
// and that decides the workspace -- the flow belongs to the session's project, not
// whichever one Bolt happens to be showing. Without a cwd, fall back to activity:
// a lone candidate, or the single session mid-turn. Matched on sessionId, never
// pid: a resumed claude keeps the session and gets a new process.
const trimSlash = (p: unknown) => (typeof p === "string" ? p.trim().replace(/\/+$/, "") : "");

async function handleSetFlow(args: any): Promise<McpToolResult> {
  const steps = Array.isArray(args?.steps) ? args.steps : null;
  if (!steps) return errorResult("steps is required");

  const records = Object.entries(store.get(callgraphByDirAtom)).filter(([, r]) => r.session);
  if (records.length === 0) return refuse("No Claude session is connected to a flow.");

  const live = await window.claude.sessions("");
  const candidates = records
    .map(([directory, r]) => {
      const hit = live.find((s) => s.sessionId === r.session!.sessionId);
      return hit ? { directory, status: hit.status, cwd: hit.cwd } : null;
    })
    .filter((c): c is { directory: string; status: string; cwd: string } => c !== null);

  if (candidates.length === 0) {
    return refuse("The Claude session connected to this flow is gone. Pick another one.");
  }

  const asked = trimSlash(args?.cwd);
  let mine: { directory: string } | undefined;
  if (asked) {
    mine = candidates.find((c) => trimSlash(c.cwd) === asked || trimSlash(c.directory) === asked);
    if (!mine) return refuse(`No flow here is connected to a Claude session in ${asked}.`);
  } else if (candidates.length === 1) {
    mine = candidates[0];
  } else {
    const busy = candidates.filter((c) => c.status === "busy");
    // Two sessions mid-turn look identical from here; guessing is how a flow lands
    // in the wrong project.
    if (busy.length === 1) mine = busy[0];
  }
  if (!mine) return refuse("Could not tell which workspace this flow belongs to -- pass your cwd.");

  store.set(callgraphErrorAtom, null);
  const drawn = store.set(applyFlowAtom, { directory: mine.directory, steps });
  if (!drawn) return refuse("No usable steps -- every step needs a label.");
  return textResult(`Flow drawn: ${drawn} step(s)`);
}

// Selection is not per-workspace: it only ever means the flow Bolt is showing.
function handleGetSelectedFlow(args: any): McpToolResult {
  const directory = store.get(settingsAtom).directory;
  const asked = trimSlash(args?.cwd);
  if (asked && trimSlash(directory) !== asked) {
    return errorResult(`Bolt is showing ${directory}, not ${asked} -- no selection to read here.`);
  }

  const flow = store.get(flowAtom);
  if (!flow) return textResult(JSON.stringify({ directory, selected: [], flow: [] }));

  const step = (id: string) => flow.steps.findIndex((s) => s.id === id) + 1;
  return textResult(
    JSON.stringify({
      directory,
      total: flow.steps.length,
      selected: store.get(selectedStepsAtom).map((s) => ({ ...s, step: step(s.id) })),
      flow: flow.steps.map((s) => ({ id: s.id, label: s.label, step: step(s.id) })),
    })
  );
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
