// preload.js
const { contextBridge, ipcRenderer } = require("electron");

function invokeCli(channel, payload) {
  return ipcRenderer.invoke(channel, payload).then((result) => {
    if (result && result.__cliError) {
      throw new Error(result.message);
    }
    return result;
  });
}

contextBridge.exposeInMainWorld("cli", {
  git: (args, cwd) => invokeCli("cli:git", { args, cwd }),
  node: (args, cwd) => invokeCli("cli:node", { args, cwd }),
  run: (cmd, args, cwd) => invokeCli("cli:run", { cmd, args, cwd }),
  interactive: {
    start: (cmd, args, cwd) =>
      ipcRenderer.invoke("cli:interactive:start", { cmd, args, cwd }),
    input: (sessionId, data) =>
      ipcRenderer.invoke("cli:interactive:input", { sessionId, data }),
    kill: (sessionId) =>
      ipcRenderer.invoke("cli:interactive:kill", { sessionId }),
    onOutput: (callback) => {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on("cli:interactive:output", handler);
      return () => ipcRenderer.removeListener("cli:interactive:output", handler);
    },
    onClosed: (callback) => {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on("cli:interactive:closed", handler);
      return () => ipcRenderer.removeListener("cli:interactive:closed", handler);
    },
  },
});

contextBridge.exposeInMainWorld("store", {
  read: (filename) => ipcRenderer.invoke("read-json", filename),
  write: (filename, data) =>
    ipcRenderer.invoke("write-json", { filename, data }),
});

contextBridge.exposeInMainWorld("env", {
  homeDir: () => ipcRenderer.invoke("env:home"),
});

// sanity check
console.log("preload loaded");
