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
  flowBySessionAtom,
  applyFlowAtom,
  flowErrorAtom,
  displayedSessionIdAtom,
  selectedStepsAtom,
  selectNodesAtom,
  highlightAtom,
  flowSearchQueryAtom,
  setStepStatusAtom,
  collectedAtom,
  patchFlowAtom,
} from "../stores/flowStore";
import {
  planByDirectoryAtom,
  planDirectoryAtom,
  applyPlanAtom,
  patchPlanAtom,
  planErrorAtom,
  hardnessOf,
  decisionCount,
} from "../stores/planStore";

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
    case "editFlow":
      return handleEditFlow(args);
    case "getSelectedFlow":
      return handleGetSelectedFlow(args);
    case "showInFlow":
      return handleShowInFlow(args);
    case "setFlowStepStatus":
      return handleSetFlowStepStatus(args);
    case "setPlan":
      return handleSetPlan(args);
    case "setPlanHardness":
      return handleSetPlanHardness(args);
    case "getPlan":
      return handleGetPlan(args);
    case "getSelectedPlan":
      return handleGetSelectedPlan(args);
    default:
      return errorResult(`Unknown tool: ${name}`);
  }
}

// Rejections surface on the canvas too -- returning them only to the caller left
// the user staring at an empty graph with no reason for it.
function refuse(reason: string): McpToolResult {
  store.set(flowErrorAtom, reason);
  return errorResult(reason);
}

// The tool call carries no transport-level identity, so the caller names its cwd
// and that decides whose flow this is: a flow belongs to the session that drew it,
// not to whichever one Bolt happens to be showing. Without a cwd, fall back to
// activity -- a lone session, or the single one mid-turn.
const trimSlash = (p: unknown) => (typeof p === "string" ? p.trim().replace(/\/+$/, "") : "");

type Caller = { session: ClaudeSession } | { error: string };

async function callerSession(args: any): Promise<Caller> {
  const live = await window.claude.sessions("");
  const asked = trimSlash(args?.cwd);
  const pool = asked ? live.filter((s) => trimSlash(s.cwd) === asked) : live;
  if (pool.length === 0) {
    return {
      error: asked
        ? `No Claude session is running in ${asked}.`
        : "No Claude session is running.",
    };
  }
  if (pool.length === 1) return { session: pool[0] };
  // Two sessions mid-turn look identical from here; guessing is how a flow lands
  // on the wrong session.
  const busy = pool.filter((s) => s.status === "busy");
  if (busy.length === 1) return { session: busy[0] };
  return { error: "More than one Claude session here -- pass your cwd so I know which is yours." };
}

async function handleSetFlow(args: any): Promise<McpToolResult> {
  const steps = Array.isArray(args?.steps) ? args.steps : null;
  if (!steps) return errorResult("steps is required");

  // The headless redraw runs in a fork, which is its own session with its own id.
  // It names the session it came from, or the flow would land under one nobody is
  // watching. Nothing else has any business claiming a session.
  const claimed = typeof args?.sessionId === "string" ? args.sessionId.trim() : "";
  let sessionId = claimed;
  let directory = trimSlash(args?.cwd);
  let label: string | null = null;

  if (claimed) {
    const known = store.get(flowBySessionAtom)[claimed];
    directory = directory || known?.directory || "";
    label = known?.label ?? null;
    if (!directory) return refuse("A claimed sessionId needs a cwd alongside it.");
  } else {
    const caller = await callerSession(args);
    if ("error" in caller) return refuse(caller.error);
    sessionId = caller.session.sessionId;
    directory = caller.session.cwd;
    label = caller.session.label;
  }

  store.set(flowErrorAtom, null);
  const drawn = store.set(applyFlowAtom, { sessionId, directory, label, steps });
  if (!drawn) return refuse("No usable steps -- every step needs a label.");
  return textResult(`Flow drawn: ${drawn} step(s)`);
}

// A local change to a flow that is already drawn. Not gated on being on screen, and
// deliberately does not touch the viewport, the dragged nodes or a draft in
// progress -- redrawing over all of that is what this tool exists to avoid.
async function handleEditFlow(args: any): Promise<McpToolResult> {
  const steps = Array.isArray(args?.steps) ? args.steps : null;
  if (!steps?.length) return errorResult("steps is required: the steps that change");

  const caller = await callerSession(args);
  if ("error" in caller) return refuse(caller.error);

  const result = store.set(patchFlowAtom, { sessionId: caller.session.sessionId, steps });
  if ("error" in result) return refuse(result.error);

  const said = [
    result.patched && `patched ${result.patched}`,
    result.inserted && `inserted ${result.inserted}`,
    result.removed && `removed ${result.removed}`,
  ].filter(Boolean);
  store.set(flowErrorAtom, null);
  return textResult(`Flow: ${said.join(", ")} step(s).`);
}

// The caller gets its own flow back, whether or not it is the one on screen. Only
// the focused session's flow is drawn, so only that one can carry a selection.
async function handleGetSelectedFlow(args: any): Promise<McpToolResult> {
  const caller = await callerSession(args);
  if ("error" in caller) return errorResult(caller.error);

  const { sessionId, cwd } = caller.session;
  const record = store.get(flowBySessionAtom)[sessionId];
  const flow = record?.flow;
  if (!flow) {
    return textResult(JSON.stringify({ directory: cwd, onScreen: false, selected: [], flow: [] }));
  }

  const onScreen = store.get(displayedSessionIdAtom) === sessionId;
  const step = (id: string) => flow.steps.findIndex((s) => s.id === id) + 1;
  const draft = record.draft;
  return textResult(
    JSON.stringify({
      directory: record.directory,
      total: flow.steps.length,
      onScreen,
      selected: onScreen
        ? store.get(selectedStepsAtom).map((s) => ({ ...s, step: step(s.id) }))
        : [],
      // The basket is one global list tied to whatever is on screen, so it says
      // nothing about a session the user is not looking at.
      collected: onScreen ? [...store.get(collectedAtom)] : [],
      // Sketched steps and notes the user has not submitted yet -- "this bit here",
      // without them having to paste it.
      draft: draft ? { steps: draft.steps, prompts: draft.prompts ?? {} } : null,
      flow: flow.steps.map((s) => ({ id: s.id, label: s.label, step: step(s.id) })),
    })
  );
}

// Pointing at a flow nobody is looking at changes nothing on screen, so say so
// rather than reporting a success the user will never see.
async function handleShowInFlow(args: any): Promise<McpToolResult> {
  const caller = await callerSession(args);
  if ("error" in caller) return refuse(caller.error);
  const { sessionId } = caller.session;

  const flow = store.get(flowBySessionAtom)[sessionId]?.flow;
  if (!flow) return refuse("You have not drawn a flow yet -- call setFlow first.");
  if (store.get(displayedSessionIdAtom) !== sessionId)
    return refuse("The user is looking at a different session's flow, so there is nothing to point at.");

  const known = new Set(flow.steps.map((s) => s.id));
  const pick = (v: unknown) =>
    (Array.isArray(v) ? v : []).filter(
      (id): id is string => typeof id === "string" && known.has(id),
    );

  const select = pick(args?.select);
  const highlight = pick(args?.highlight);
  const note = typeof args?.note === "string" && args.note.trim() ? args.note.trim() : null;
  const filter = typeof args?.filter === "string" ? args.filter : null;

  // Ids that match nothing are the common failure -- claude guessing a slug rather
  // than reading one back. Silently doing nothing would look like the tool is broken.
  const asked = (args?.select?.length ?? 0) + (args?.highlight?.length ?? 0) > 0;
  if (asked && !select.length && !highlight.length)
    return refuse(`No such step id in the flow. Its ids are: ${[...known].join(", ")}`);

  // Presence of the key is the gesture, not its length: an empty array is how the
  // caller takes a pointer back down, and rejecting it as "nothing to show" would
  // leave a stale ring on the canvas with no way to clear it.
  const did: string[] = [];
  if (select.length) {
    store.set(selectNodesAtom, select);
    did.push(`selected ${select.length} step(s)`);
  }
  if (Array.isArray(args?.highlight) || note) {
    const on = highlight.length > 0 || !!note;
    store.set(highlightAtom, on ? { sessionId, ids: highlight, note } : null);
    did.push(on ? `highlighted ${highlight.length} step(s)` : "cleared the highlight");
  }
  if (filter !== null) {
    store.set(flowSearchQueryAtom, filter);
    did.push(filter ? `filtered by "${filter}"` : "cleared the filter");
  }

  if (!did.length) return errorResult("Nothing to show: pass select, highlight or filter.");
  store.set(flowErrorAtom, null);
  return textResult(`Flow: ${did.join(", ")}.`);
}

// Not gated on being on screen: progress is durable state on the session's own
// record, so a claude working in the background is right to keep marking it.
async function handleSetFlowStepStatus(args: any): Promise<McpToolResult> {
  const caller = await callerSession(args);
  if ("error" in caller) return errorResult(caller.error);

  const steps = (Array.isArray(args?.steps) ? args.steps : []).filter(
    (s: any) =>
      s && typeof s.id === "string" && ["working", "done", "none"].includes(s.status),
  );
  if (!steps.length)
    return errorResult("steps is required: [{ id, status: 'working' | 'done' | 'none' }]");

  const ok = store.set(setStepStatusAtom, { sessionId: caller.session.sessionId, steps });
  if (!ok) return errorResult("You have not drawn a flow yet -- call setFlow first.");
  return textResult(`Marked ${steps.length} step(s).`);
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

// ---- Plan tools ----
// A plan belongs to the repo, not to the session that drew it, so `cwd` is the
// storage key rather than a way of telling one running claude from another. No
// session lookup, and a write for a directory nobody is looking at still lands.
function planRefuse(reason: string): McpToolResult {
  store.set(planErrorAtom, reason);
  return errorResult(reason);
}

const planCwd = (args: any) =>
  typeof args?.cwd === "string" ? args.cwd.trim().replace(/\/+$/, "") : "";

const pieceOut = (p: any) => ({
  id: p.id,
  label: p.label,
  summary: p.summary ?? null,
  settled: p.settled,
  open: p.open,
  hardness: Number(hardnessOf(p).toFixed(2)),
  decisions: decisionCount(p),
});

async function handleSetPlan(args: any): Promise<McpToolResult> {
  const directory = planCwd(args);
  if (!directory) return planRefuse("cwd is required: it is which repo's plan this is.");
  if (!Array.isArray(args?.pieces)) return planRefuse("pieces is required");

  const drawn = store.set(applyPlanAtom, { directory, pieces: args.pieces });
  if (!drawn) return planRefuse("No usable pieces -- every piece needs a label.");
  store.set(planErrorAtom, null);
  const offscreen = store.get(planDirectoryAtom) !== directory;
  return textResult(
    `Plan drawn: ${drawn} piece(s) in ${directory}` +
      (offscreen ? " (not the open workspace, so it is not on screen)" : "")
  );
}

async function handleSetPlanHardness(args: any): Promise<McpToolResult> {
  const directory = planCwd(args);
  if (!directory) return planRefuse("cwd is required: it is which repo's plan this is.");
  if (!Array.isArray(args?.pieces)) return planRefuse("pieces is required");

  const result = store.set(patchPlanAtom, { directory, pieces: args.pieces });
  if ("error" in result) return planRefuse(result.error);
  store.set(planErrorAtom, null);
  return textResult(`Plan updated: ${result.patched} piece(s).`);
}

async function handleGetPlan(args: any): Promise<McpToolResult> {
  const directory = planCwd(args);
  if (!directory) return errorResult("cwd is required: it is which repo's plan this is.");

  const record = store.get(planByDirectoryAtom)[directory];
  return textResult(
    JSON.stringify({
      directory,
      onScreen: store.get(planDirectoryAtom) === directory,
      selected: record?.selected ?? [],
      pieces: (record?.pieces ?? []).map(pieceOut),
    })
  );
}

async function handleGetSelectedPlan(args: any): Promise<McpToolResult> {
  const directory = planCwd(args);
  if (!directory) return errorResult("cwd is required: it is which repo's plan this is.");

  const record = store.get(planByDirectoryAtom)[directory];
  const selected = new Set(record?.selected ?? []);
  return textResult(
    JSON.stringify({
      directory,
      onScreen: store.get(planDirectoryAtom) === directory,
      total: record?.pieces.length ?? 0,
      selected: (record?.pieces ?? []).filter((p) => selected.has(p.id)).map(pieceOut),
    })
  );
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
