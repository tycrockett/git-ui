// preload.js
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cli", {
  git: (args, cwd) => ipcRenderer.invoke("cli:git", { args, cwd }),
  node: (args, cwd) => ipcRenderer.invoke("cli:node", { args, cwd }),
  run: (cmd, args, cwd) => ipcRenderer.invoke("cli:run", { cmd, args, cwd }),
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

contextBridge.exposeInMainWorld("drawer", {
  show: () => ipcRenderer.invoke("drawer:show"),
  hide: () => ipcRenderer.invoke("drawer:hide"),
  toggle: () => ipcRenderer.invoke("drawer:toggle"),
  isVisible: () => ipcRenderer.invoke("drawer:isVisible"),
  onVisibilityChange: (callback) => {
    const handler = (_event, visible) => callback(visible);
    ipcRenderer.on("drawer:visibility-changed", handler);
    return () => ipcRenderer.removeListener("drawer:visibility-changed", handler);
  },
});

// sanity check
console.log("preload loaded");
