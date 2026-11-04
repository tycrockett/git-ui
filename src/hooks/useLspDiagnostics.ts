import { useEffect } from "react";
import * as monaco from "monaco-editor";
import { modelsForPath } from "../services/mcpSelection";

/**
 * Subscribes to LSP notifications from the main process
 * and applies diagnostics as Monaco markers.
 */
export function useLspDiagnostics() {
  useEffect(() => {
    const unsub = window.lsp.onNotification((data) => {
      if (data.method === "textDocument/publishDiagnostics") {
        const { uri, diagnostics } = data.params;
        const models = modelsForPath(decodeURIComponent(uri.replace(/^file:\/\//, "")));
        if (!models.length) return;

        const markers = diagnostics.map((d: any) => ({
          severity: mapSeverity(d.severity),
          message: d.message,
          startLineNumber: d.range.start.line + 1,
          startColumn: d.range.start.character + 1,
          endLineNumber: d.range.end.line + 1,
          endColumn: d.range.end.character + 1,
          source: d.source || "lsp",
        }));

        for (const model of models) monaco.editor.setModelMarkers(model, "lsp", markers);
      }
    });

    return () => {
      unsub();
    };
  }, []);
}

function mapSeverity(severity?: number): monaco.MarkerSeverity {
  switch (severity) {
    case 1: return monaco.MarkerSeverity.Error;
    case 2: return monaco.MarkerSeverity.Warning;
    case 3: return monaco.MarkerSeverity.Info;
    case 4: return monaco.MarkerSeverity.Hint;
    default: return monaco.MarkerSeverity.Info;
  }
}
