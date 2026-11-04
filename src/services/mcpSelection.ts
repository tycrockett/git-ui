import { getDefaultStore } from "jotai";
import { editor, type IRange, type Uri } from "monaco-editor";
import { settingsAtom } from "../stores/directoryStore";
import { trimSlash } from "./ontology/normalize";

type Point = { line: number; character: number };
export type SelectionRange = { start: Point; end: Point };

// The CLI drops any selection_changed missing start or end, so a caret is how the footer
// is cleared -- there is no such thing as sending it nothing.
const CARET: SelectionRange = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

// Monaco counts lines and columns from 1, the IDE protocol from 0.
export function toRange(sel: IRange): SelectionRange {
  return {
    start: { line: sel.startLineNumber - 1, character: sel.startColumn - 1 },
    end: { line: sel.endLineNumber - 1, character: sel.endColumn - 1 },
  };
}

// ponytail: raise the cap if a real selection ever arrives at claude truncated.
const MAX_TEXT = 20000;
const DEBOUNCE_MS = 100;

let timer: ReturnType<typeof setTimeout> | null = null;
let last = "";

// Every arrow key moves the cursor, and each move is an IPC round trip and a websocket
// broadcast, so hold the last one briefly rather than sending the whole journey.
export function reportSelection(filePath?: string, selection: SelectionRange = CARET, text?: string) {
  // Which workspace this came from, so it only reaches the sessions running there.
  const cwd = trimSlash(getDefaultStore().get(settingsAtom).directory);
  const params = { filePath, selection, text, cwd };
  const key = JSON.stringify(params);
  if (key === last) return;
  last = key;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void window.mcp.selection(params);
  }, DEBOUNCE_MS);
}

export function clearSelection() {
  reportSelection(undefined);
}

// The editors have no path-bearing model uri, so this is where the pull-side tool finds
// out which file an editor is showing.
const paths = new WeakMap<editor.ICodeEditor, string>();

export function pathOfEditor(ed: editor.ICodeEditor): string | undefined {
  return paths.get(ed);
}

export function modelsForPath(filePath: string): editor.ITextModel[] {
  return editor
    .getEditors()
    .filter((ed) => paths.get(ed) === filePath)
    .map((ed) => ed.getModel())
    .filter((m): m is editor.ITextModel => !!m);
}

export function pathOfModel(uri: Uri): string | undefined {
  const ed = editor.getEditors().find((e) => e.getModel()?.uri.toString() === uri.toString());
  return ed && paths.get(ed);
}

export function watchSelection(ed: editor.ICodeEditor, getPath: () => string | undefined) {
  const send = () => {
    const filePath = getPath();
    if (filePath) paths.set(ed, filePath);
    // Columns each hold a live editor; only the one being used gets to say what the
    // user is looking at.
    if (!ed.hasTextFocus()) return;
    const sel = ed.getSelection();
    const model = ed.getModel();
    if (!sel || !model) return;
    const text = sel.isEmpty() ? undefined : model.getValueInRange(sel);
    reportSelection(filePath, toRange(sel), text && text.length <= MAX_TEXT ? text : undefined);
  };
  ed.onDidChangeCursorSelection(send);
  ed.onDidFocusEditorText(send);
  send();
}
