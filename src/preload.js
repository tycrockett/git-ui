// preload.js
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cli", {
  git: (args, cwd) => ipcRenderer.invoke("cli:git", { args, cwd }),
  node: (args, cwd) => ipcRenderer.invoke("cli:node", { args, cwd }),
  run: (cmd, args, cwd) => ipcRenderer.invoke("cli:run", { cmd, args, cwd }),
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
console.log("preload loaded, cli exposed");
