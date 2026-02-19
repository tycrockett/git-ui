import { atom } from "jotai";
import { getServerConfig } from "../services/lsp/lspClient";

type ServerStatus = "stopped" | "starting" | "running" | "error";

export const lspServerStatusAtom = atom<Record<string, ServerStatus>>({});

export const startLspServerAtom = atom(null, async (get, set, payload: { serverId: string; cwd: string }) => {
  const { serverId, cwd } = payload;
  const status = get(lspServerStatusAtom);
  if (status[serverId] === "running" || status[serverId] === "starting") return;

  const config = getServerConfig(serverId);
  if (!config) return;

  // Check if binary is available
  const detected = await window.lsp.detect(config.command);
  if (!detected.available) {
    set(lspServerStatusAtom, { ...get(lspServerStatusAtom), [serverId]: "error" });
    return;
  }

  set(lspServerStatusAtom, { ...get(lspServerStatusAtom), [serverId]: "starting" });

  try {
    await window.lsp.start(serverId, config.command, config.args, cwd);

    // Send initialize request
    const initResult = await window.lsp.request(serverId, "initialize", {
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
    return initResult;
  } catch (err) {
    console.error(`[LSP] Failed to start ${serverId}:`, err);
    set(lspServerStatusAtom, { ...get(lspServerStatusAtom), [serverId]: "error" });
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
