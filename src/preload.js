// preload.js
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cli", {
  git: (args, cwd) => ipcRenderer.invoke("cli:git", { args, cwd }),
  node: (args, cwd) => ipcRenderer.invoke("cli:node", { args, cwd }),
  run: (cmd, args, cwd) => ipcRenderer.invoke("cli:run", { cmd, args, cwd }),
  readFile: (filePath) => ipcRenderer.invoke("read-file", filePath),
  writeFile: (filePath, contents) =>
    ipcRenderer.invoke("write-file", { filePath, contents }),
});

// sanity check
console.log("preload loaded, cli exposed");
