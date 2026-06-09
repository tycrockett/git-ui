import { atom } from "jotai";
import { getServerConfig } from "../services/lsp/lspClient";

type ServerStatus = "stopped" | "starting" | "running" | "error";

export const lspServerStatusAtom = atom<Record<string, ServerStatus>>({});

// In-flight starts, keyed by serverId, so concurrent editors awaiting the same
// server share one spawn + initialize handshake instead of racing.
const startInFlight = new Map<string, Promise<void>>();

export const startLspServerAtom = atom(null, async (get, set, payload: { serverId: string; cwd: string }): Promise<void> => {
  const { serverId, cwd } = payload;
  if (get(lspServerStatusAtom)[serverId] === "running") return;

  const inFlight = startInFlight.get(serverId);
  if (inFlight) return inFlight;

  const config = getServerConfig(serverId);
  if (!config) return;

  const startPromise = (async () => {
    // Check if binary is available
    const detected = await window.lsp.detect(config.command);
    if (!detected.available) {
      set(lspServerStatusAtom, { ...get(lspServerStatusAtom), [serverId]: "error" });
      return;
    }

    set(lspServerStatusAtom, { ...get(lspServerStatusAtom), [serverId]: "starting" });

    await window.lsp.start(serverId, config.command, config.args, cwd);

    // Send initialize request
    await window.lsp.request(serverId, "initialize", {
      processId: null,
      capabilities: {
        textDocument: {
          completion: {
            completionItem: { snippetSupport: true },
          },
          hover: {},
          definition: {},
          references: {},
          rename: {},
          codeAction: {},
          publishDiagnostics: {},
          documentSymbol: {},
        },
        workspace: {
          workspaceFolders: true,
        },
      },
      rootUri: `file://${cwd}`,
      workspaceFolders: [{ uri: `file://${cwd}`, name: cwd.split("/").pop() || cwd }],
    });

    // Send initialized notification
    await window.lsp.notify(serverId, "initialized", {});

    set(lspServerStatusAtom, { ...get(lspServerStatusAtom), [serverId]: "running" });
  })().catch((err) => {
    console.error(`[LSP] Failed to start ${serverId}:`, err);
    set(lspServerStatusAtom, { ...get(lspServerStatusAtom), [serverId]: "error" });
  });

  startInFlight.set(serverId, startPromise);
  try {
    await startPromise;
  } finally {
    startInFlight.delete(serverId);
  }
});

export const stopLspServerAtom = atom(null, async (get, set, serverId: string) => {
  try {
    await window.lsp.request(serverId, "shutdown", null);
    await window.lsp.notify(serverId, "exit", null);
  } catch {}
  await window.lsp.stop(serverId);
  set(lspServerStatusAtom, { ...get(lspServerStatusAtom), [serverId]: "stopped" });
});
