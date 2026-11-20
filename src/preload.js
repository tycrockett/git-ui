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
  path: (filename) => ipcRenderer.invoke("store:path", filename),
});

contextBridge.exposeInMainWorld("ai", {
  list: () => invokeCli("ai:list"),
  save: (provider) => invokeCli("ai:save", provider),
  remove: (id) => invokeCli("ai:remove", id),
  setDefault: (id) => invokeCli("ai:setDefault", id),
  test: (id) => invokeCli("ai:test", id),
  complete: (request) => invokeCli("ai:complete", request),
});

contextBridge.exposeInMainWorld("env", {
  homeDir: () => ipcRenderer.invoke("env:home"),
  platform: process.platform,
});

contextBridge.exposeInMainWorld("dialog", {
  openDirectory: (defaultPath) =>
    ipcRenderer.invoke("dialog:open-directory", defaultPath),
  saveFile: (defaultPath) => ipcRenderer.invoke("dialog:save-file", defaultPath),
});

contextBridge.exposeInMainWorld("file", {
  read: (filePath) => ipcRenderer.invoke("file:read", filePath),
  write: (filePath, content) =>
    ipcRenderer.invoke("file:write", { filePath, content }),
  mkdir: (dirPath) => ipcRenderer.invoke("file:mkdir", dirPath),
  stat: (filePath) => ipcRenderer.invoke("file:stat", filePath),
  readdir: (dirPath) => ipcRenderer.invoke("file:readdir", dirPath),
  rename: (oldPath, newPath) =>
    ipcRenderer.invoke("file:rename", { oldPath, newPath }),
  delete: (filePath) => ipcRenderer.invoke("file:delete", filePath),
});

contextBridge.exposeInMainWorld("pty", {
  spawn: (cwd, cols, rows, env) =>
    ipcRenderer.invoke("pty:spawn", { cwd, cols, rows, env }),
  write: (sessionId, data) =>
    ipcRenderer.invoke("pty:write", { sessionId, data }),
  resize: (sessionId, cols, rows) =>
    ipcRenderer.invoke("pty:resize", { sessionId, cols, rows }),
  ping: (sessionId) => ipcRenderer.invoke("pty:ping", { sessionId }),
  kill: (sessionId) => ipcRenderer.invoke("pty:kill", { sessionId }),
  list: () => ipcRenderer.invoke("pty:list"),
  status: () => ipcRenderer.invoke("pty:status"),
  attach: (sessionId) => ipcRenderer.invoke("pty:attach", { sessionId }),
  reconcile: (keep) => ipcRenderer.invoke("pty:reconcile", { keep }),
  tail: (sessionId, lines) => ipcRenderer.invoke("pty:tail", { sessionId, lines }),
  respawn: (sessionId, cwd, cols, rows) =>
    ipcRenderer.invoke("pty:respawn", { sessionId, cwd, cols, rows }),
  onData: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("pty:data", handler);
    return () => ipcRenderer.removeListener("pty:data", handler);
  },
  onExit: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("pty:exit", handler);
    return () => ipcRenderer.removeListener("pty:exit", handler);
  },
});

contextBridge.exposeInMainWorld("lsp", {
  start: (serverId, command, args, cwd) =>
    ipcRenderer.invoke("lsp:start", { serverId, command, args, cwd }),
  stop: (serverId) => ipcRenderer.invoke("lsp:stop", { serverId }),
  request: (serverId, method, params) =>
    ipcRenderer.invoke("lsp:request", { serverId, method, params }),
  notify: (serverId, method, params) =>
    ipcRenderer.invoke("lsp:notify", { serverId, method, params }),
  detect: (command) => ipcRenderer.invoke("lsp:detect", { command }),
  onNotification: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("lsp:notification", handler);
    return () => ipcRenderer.removeListener("lsp:notification", handler);
  },
});

contextBridge.exposeInMainWorld("dap", {
  start: (sessionId, command, args, cwd) =>
    ipcRenderer.invoke("dap:start", { sessionId, command, args, cwd }),
  request: (sessionId, command, args) =>
    ipcRenderer.invoke("dap:request", { sessionId, command, args }),
  stop: (sessionId) => ipcRenderer.invoke("dap:stop", { sessionId }),
  onEvent: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("dap:event", handler);
    return () => ipcRenderer.removeListener("dap:event", handler);
  },
  onOutput: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("dap:output", handler);
    return () => ipcRenderer.removeListener("dap:output", handler);
  },
});

contextBridge.exposeInMainWorld("git", {
  stagePatch: (patch, cwd) =>
    ipcRenderer.invoke("git:stage-patch", { patch, cwd }),
});

contextBridge.exposeInMainWorld("format", {
  prettier: (filePath, content, cwd, language, boltConfig) =>
    ipcRenderer.invoke("format:prettier", { filePath, content, cwd, language, boltConfig }),
});

contextBridge.exposeInMainWorld("lint", {
  eslint: (filePath, content, cwd) =>
    ipcRenderer.invoke("lint:eslint", { filePath, content, cwd }),
});

contextBridge.exposeInMainWorld("search", {
  execute: (opts) => ipcRenderer.invoke("search:execute", opts),
  cancel: (sessionId) => ipcRenderer.invoke("search:cancel", { sessionId }),
  definition: (opts) => ipcRenderer.invoke("search:definition", opts),
  onResult: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("search:result", handler);
    return () => ipcRenderer.removeListener("search:result", handler);
  },
  onDone: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("search:done", handler);
    return () => ipcRenderer.removeListener("search:done", handler);
  },
});

contextBridge.exposeInMainWorld("watch", {
  start: (directory) => ipcRenderer.invoke("watch:start", directory),
  stop: (directory) => ipcRenderer.invoke("watch:stop", directory),
  onChanged: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("watch:changed", handler);
    return () => ipcRenderer.removeListener("watch:changed", handler);
  },
  cleanup: () => {
    ipcRenderer.removeAllListeners("watch:changed");
  },
});

contextBridge.exposeInMainWorld("claude", {
  sessions: (directory) => ipcRenderer.invoke("claude:sessions", directory),
  sessionBrief: (claudePid) =>
    ipcRenderer.invoke("claude:session-brief", { claudePid }),
  tailStart: (termId, claudePid) => ipcRenderer.invoke("claude:tail-start", { termId, claudePid }),
  tailStop: (termId) => ipcRenderer.invoke("claude:tail-stop", { termId }),
  onTail: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("claude:tail", handler);
    return () => ipcRenderer.removeListener("claude:tail", handler);
  },
});

contextBridge.exposeInMainWorld("agents", {
  run: (jobId, cwd, prompt, resume) =>
    ipcRenderer.invoke("agents:run", { jobId, cwd, prompt, resume }),
  cancel: (jobId) => ipcRenderer.invoke("agents:cancel", { jobId }),
  prompts: (agent, pid) => ipcRenderer.invoke("agents:prompts", { agent, pid }),
  ompJobs: (session) => ipcRenderer.invoke("agents:omp-jobs", { session }),
  onEvent: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("agents:event", handler);
    return () => ipcRenderer.removeListener("agents:event", handler);
  },
});

contextBridge.exposeInMainWorld("mcp", {
  onRequest: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("mcp:request", handler);
    return () => ipcRenderer.removeListener("mcp:request", handler);
  },
  respond: (requestId, result, error) =>
    ipcRenderer.invoke("mcp:response", { requestId, result, error }),
  setWorkspace: (folders) =>
    ipcRenderer.invoke("mcp:set-workspace", { folders }),
  selection: (params) => ipcRenderer.invoke("mcp:selection", params),
});

contextBridge.exposeInMainWorld("lifecycle", {
  onSuspend: (callback) => {
    const handler = () => callback();
    ipcRenderer.on("app:suspend", handler);
    return () => ipcRenderer.removeListener("app:suspend", handler);
  },
  onResume: (callback) => {
    const handler = () => callback();
    ipcRenderer.on("app:resume", handler);
    return () => ipcRenderer.removeListener("app:resume", handler);
  },
  onBoltCompose: (callback) => {
    const handler = () => callback();
    ipcRenderer.on("bolt:compose", handler);
    return () => ipcRenderer.removeListener("bolt:compose", handler);
  },
  relaunch: () => ipcRenderer.invoke("app:relaunch"),
  quit: () => ipcRenderer.invoke("app:quit"),
  notify: (title, body) => ipcRenderer.invoke("app:notify", { title, body }),
});

contextBridge.exposeInMainWorld("permissions", {
  list: () => ipcRenderer.invoke("permissions:list"),
  request: (id) => ipcRenderer.invoke("permissions:request", id),
  reveal: (id) => ipcRenderer.invoke("permissions:reveal", id),
});

contextBridge.exposeInMainWorld("browsers", {
  list: () => ipcRenderer.invoke("browser:list"),
  thumbnails: () => ipcRenderer.invoke("browser:thumbnails"),
  open: (target, url) => ipcRenderer.invoke("browser:open", { target, url }),
  route: (url) => ipcRenderer.invoke("browser:route", url),
  onPick: (callback) => {
    const handler = (_event, url) => callback(url);
    ipcRenderer.on("browser:pick", handler);
    return () => ipcRenderer.removeListener("browser:pick", handler);
  },
});

const webviewPreload = (process.argv.find((a) => a.startsWith("--webview-preload=")) || "").slice(18);

contextBridge.exposeInMainWorld("webview", {
  preloadPath: webviewPreload,
  capture: (id) => ipcRenderer.invoke("webview:capture", id),
  screenshot: (id, rect) => ipcRenderer.invoke("webview:screenshot", { id, rect }),
  saveImage: (dataUrl, filePath) => ipcRenderer.invoke("webview:saveImage", { dataUrl, filePath }),
  click: (id, x, y) => ipcRenderer.invoke("webview:click", { id, x, y }),
  insertText: (id, text) => ipcRenderer.invoke("webview:insertText", { id, text }),
  logs: (id, kind) => ipcRenderer.invoke("webview:logs", { id, kind }),
  devtools: (id) => ipcRenderer.invoke("webview:devtools", id),
  responseBody: (id, requestId) => ipcRenderer.invoke("webview:responseBody", { id, requestId }),
  onKey: (callback) => {
    const handler = (_event, input) => callback(input);
    ipcRenderer.on("webview:key", handler);
    return () => ipcRenderer.removeListener("webview:key", handler);
  },
});

// sanity check
console.log("preload loaded");
