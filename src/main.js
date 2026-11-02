const {
  app,
  BrowserWindow,
  ipcMain,
  powerMonitor,
  shell,
  dialog,
  desktopCapturer,
  systemPreferences,
  clipboard,
  webContents,
  Menu,
  utilityProcess,
  Notification,
} = require("electron");

// Enable hardware-accelerated compositing on Linux/Wayland. Without the Ozone
// switches, Chromium falls back to software rendering (gpu_compositing:
// disabled_software), making every repaint CPU-bound — the cause of whole-window
// hitches on Linux that don't happen on macOS. Must be set before app is ready.
if (process.platform === "linux") {
  app.commandLine.appendSwitch("enable-features", "UseOzonePlatform");
  app.commandLine.appendSwitch("ozone-platform-hint", "auto");
  app.commandLine.appendSwitch("ignore-gpu-blocklist");
  app.commandLine.appendSwitch("enable-gpu-rasterization");
  app.commandLine.appendSwitch("enable-zero-copy");
}

const path = require("path");
const { spawn } = require("child_process");
const started = require("electron-squirrel-startup");
const fs = require("fs/promises");
const fsSync = require("fs");
// Isolation knob for running a second dev instance without disturbing a primary
// one: a separate userData dir gives it its own session/settings. Unset in normal runs.
if (process.env.BOLT_USER_DATA_DIR) app.setPath("userData", process.env.BOLT_USER_DATA_DIR);
const DATA_DIR = app.getPath("userData");
const os = require("os");
const { pathToFileURL } = require("url");

import { LspManager } from "./lspManager.js";
import { DapManager } from "./dapManager.js";
import { PtyDaemonClient } from "./ptyDaemonClient.js";
import { McpServer } from "./mcpServer.js";
import { listTargets, openIn } from "./browserTargets.js";
import * as permissions from "./permissions.js";
import {
  readProviders,
  writeProviders,
  toPublic,
  upsert,
  applyDefault,
  removeProvider,
  callProvider,
  encryptionStatus,
} from "./aiProviders.js";
import { recordUsage } from "./aiUsage.js";
import { tailTranscript, transcriptFile } from "./claudeTranscript.js";

// ---- PTY daemon client ---------------------------------------------

// Separate socket → separate PTY daemon, so a second dev instance never
// attaches to (or reconciles/reaps) the primary instance's live terminals.
const SOCKET_PATH = process.env.BOLT_PTYD_SOCKET || path.join(os.tmpdir(), "bolt-ptyd.sock");
const PID_FILE = path.join(DATA_DIR, "bolt-ptyd.pid");
const DAEMON_SCRIPT = app.isPackaged
  ? path.join(process.resourcesPath, "bolt-ptyd.js")
  : path.join(app.getAppPath(), "src", "ptyd", "daemon.js");
// In packaged builds, node-pty lives next to the daemon bundle
const NODE_PTY_PATH = app.isPackaged
  ? path.join(process.resourcesPath, "node_modules", "node-pty")
  : null;

const daemonClient = new PtyDaemonClient({
  socketPath: SOCKET_PATH,
  pidFile: PID_FILE,
  daemonScript: DAEMON_SCRIPT,
  nodePtyPath: NODE_PTY_PATH,
});

// Per-session timestamp of the last PTY output byte. Drives the "Claude is
// actively working" pulse without any extra polling — every output chunk passes
// through this forwarder exactly once.
const lastOutputAt = new Map();
// When the current uninterrupted output streak began. A gap longer than the
// activity window starts a new streak; the pulse only shows once a streak has
// lasted PULSE_DELAY_MS, so a momentary blip doesn't flash it.
const claudeActiveSince = new Map();
// 5s, not 1.2s: a tool call or thinking pause is routinely longer, and the
// status flapping it caused re-rendered the whole sidebar on every poll.
const ACTIVITY_WINDOW_MS = 5000;
const PULSE_DELAY_MS = 1000;

// What each terminal last printed, so a headless session with no screen attached can
// still be asked what happened in one. Bounded: this is a tail, not a transcript.
const TAIL_LIMIT = 48000;
const tails = new Map();

function appendTail(sessionId, data) {
  const grown = (tails.get(sessionId) ?? "") + data;
  tails.set(sessionId, grown.length > TAIL_LIMIT ? grown.slice(-TAIL_LIMIT) : grown);
}

// Forward daemon events to renderer. Chunks are coalesced per session so a
// firehose costs one structured-clone crossing per frame instead of hundreds.
// ponytail: 8ms is the knob — raise it if the crossings still cost, lower it if echo feels delayed.
const PTY_FLUSH_MS = 8;
const pendingPtyData = new Map();
let ptyFlushTimer = null;

function flushPtyData() {
  if (ptyFlushTimer) {
    clearTimeout(ptyFlushTimer);
    ptyFlushTimer = null;
  }
  if (pendingPtyData.size === 0) return;
  const live = mainWindow && !mainWindow.isDestroyed();
  if (live) {
    for (const [sessionId, chunks] of pendingPtyData) {
      mainWindow.webContents.send("pty:data", { sessionId, data: chunks.join("") });
    }
  }
  pendingPtyData.clear();
}

daemonClient.on("data", ({ sessionId, data }) => {
  const now = Date.now();
  if (now - (lastOutputAt.get(sessionId) ?? 0) > ACTIVITY_WINDOW_MS) {
    claudeActiveSince.set(sessionId, now);
  }
  lastOutputAt.set(sessionId, now);
  appendTail(sessionId, data);
  const chunks = pendingPtyData.get(sessionId);
  if (chunks) chunks.push(data);
  else pendingPtyData.set(sessionId, [data]);
  if (!ptyFlushTimer) ptyFlushTimer = setTimeout(flushPtyData, PTY_FLUSH_MS);
});

daemonClient.on("exit", ({ sessionId, exitCode, signal }) => {
  // The last output has to reach the renderer before the exit that closes the tab.
  flushPtyData();
  lastOutputAt.delete(sessionId);
  claudeActiveSince.delete(sessionId);
  tails.delete(sessionId);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("pty:exit", { sessionId, exitCode, signal });
  }
});

// ---- Interactive command management --------------------------------

const interactiveProcesses = new Map();
const searchProcesses = new Map();
const lspManager = new LspManager();
const dapManager = new DapManager();
const mcpServer = new McpServer();
let mainWindow = null;

if (started) {
  app.quit();
}

// ---- CLI runner -------------------------------------------------

const home = process.env.HOME; // trustworthy here

function resolveDirectory(relPath) {
  return path.resolve(home, relPath);
}

function formatCommand(cmd, args) {
  const parts = [cmd, ...(args || [])].filter(Boolean);
  return parts.join(" ").trim();
}

function createCommandError(fullCommand, code, stderr, spawnErr) {
  if (spawnErr) {
    const executable = fullCommand.split(/\s+/)[0] || fullCommand;
    if (spawnErr.code === "ENOENT") {
      return new Error(
        `Command '${executable}' not found. Is it installed and in your PATH?`
      );
    }
    return new Error(
      `Failed to run '${fullCommand}': ${spawnErr.message}`
    );
  }
  const stderrTrimmed = stderr && stderr.trim();
  // Replace generic/unhelpful messages with command-specific ones
  const isGenericMessage =
    !stderrTrimmed ||
    /^Exited with code \d+$/i.test(stderrTrimmed) ||
    /^Command failed\.?$/i.test(stderrTrimmed);
  if (isGenericMessage) {
    return new Error(
      `Command failed (exit code ${code}): ${fullCommand}`
    );
  }
  return new Error(stderrTrimmed);
}

let spawner = null;
let spawnSeq = 0;
const spawnPending = new Map();

function spawnOff(cmd, args, { cwd, shell }) {
  if (!spawner) {
    spawner = utilityProcess.fork(path.join(__dirname, "spawner.js"), [], { serviceName: "Bolt Spawner" });
    spawner.on("message", ({ id, ...result }) => {
      spawnPending.get(id)?.(result);
      spawnPending.delete(id);
    });
    spawner.on("exit", () => {
      spawner = null;
      for (const done of spawnPending.values()) done({ error: { message: "spawner exited" } });
      spawnPending.clear();
    });
  }
  const id = ++spawnSeq;
  return new Promise((resolve) => {
    spawnPending.set(id, resolve);
    spawner.postMessage({ id, cmd, args, cwd, shell });
  });
}

function runCommand(cmd, args = [], relDir) {
  return new Promise((resolve, reject) => {
    const fullCommand = formatCommand(cmd, args);
    let cwd;

    if (relDir) {
      cwd = resolveDirectory(relDir);
      if (!fsSync.existsSync(cwd)) {
        return reject(new Error(`Directory does not exist: ${cwd}`));
      }
    }

    // shell: true so `ls` resolves via the shell.
    spawnOff(cmd, args, { cwd, shell: true }).then(({ error, code, stdout, stderr }) => {
      if (error) {
        console.error("[cli:run] spawn error:", error);
        reject(createCommandError(fullCommand, null, null, error));
        return;
      }
      if (code === 0) {
        resolve({ stdout, stderr, code });
      } else {
        // Handle "not a git repository" errors gracefully
        const errorMessage = stderr || `Exited with code ${code}`;
        const isGitCommand =
          cmd === "git" || (typeof cmd === "string" && cmd.includes("git"));
        const isNotGitRepoError = errorMessage.includes("not a git repository");

        if (isGitCommand && isNotGitRepoError) {
          // Return a structured response instead of rejecting
          // This prevents the error from slowing down the process
          resolve({
            stdout: "",
            stderr: errorMessage.trim(),
            code,
            notGitRepo: true,
          });
        } else {
          reject(createCommandError(fullCommand, code, stderr, null));
        }
      }
    });
  });
}

// ---- IPC handlers -----------------------------------------------

// Return errors as data so they survive IPC serialization (Error objects get mangled)
function wrapCliHandler(fn) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      return { __cliError: true, message: err?.message || String(err) };
    }
  };
}

ipcMain.handle(
  "cli:run",
  wrapCliHandler(async (_event, { cmd, args, cwd }) => {
    try {
      return await runCommand(cmd, args, cwd);
    } catch (err) {
      const errorMessage = err?.message || String(err);
      const isGitCommand =
        cmd === "git" || (typeof cmd === "string" && cmd.includes("git"));
      const isNotGitRepoError = errorMessage.includes("not a git repository");

      if (isGitCommand && isNotGitRepoError) {
        return {
          stdout: "",
          stderr: errorMessage,
          code: 128,
          notGitRepo: true,
        };
      }
      throw err;
    }
  })
);

ipcMain.handle(
  "cli:git",
  wrapCliHandler(async (_event, { args, cwd }) => {
    try {
      return await runCommand("git", args, cwd);
    } catch (err) {
      const errorMessage = err?.message || String(err);
      const isNotGitRepoError = errorMessage.includes("not a git repository");

      if (isNotGitRepoError) {
        return {
          stdout: "",
          stderr: errorMessage,
          code: 128,
          notGitRepo: true,
        };
      }
      throw err;
    }
  })
);

ipcMain.handle(
  "cli:node",
  wrapCliHandler(async (_event, { args, cwd }) => {
    return runCommand("node", args, cwd);
  })
);

function resolveDataPath(filename) {
  if (path.isAbsolute(filename) || filename.includes("..")) {
    throw new Error("Invalid filename");
  }
  return path.join(DATA_DIR, filename);
}

ipcMain.handle("read-json", async (_evt, filename) => {
  const filePath = resolveDataPath(filename);

  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    // file doesn't exist yet -> treat as "no data"
    if (err?.code === "ENOENT") return null;

    // JSON is corrupted -> also return null (or throw if you prefer)
    if (err instanceof SyntaxError) return null;

    // real I/O error -> bubble up so you notice
    throw err;
  }
});

ipcMain.handle("write-json", async (_evt, { filename, data }) => {
  const filePath = resolveDataPath(filename);
  await fs.mkdir(path.dirname(filePath), { recursive: true });

  const json = JSON.stringify(data, null, 2);

  // atomic write: write temp then rename
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, json, "utf8");
  await fs.rename(tmpPath, filePath);

  return true;
});

ipcMain.handle("env:home", () => {
  return app.getPath("home");
});

ipcMain.handle("store:path", (_evt, filename) => {
  return resolveDataPath(filename);
});

// ---- AI provider handlers -----------------------------------------
// Secrets stay in the main process: the renderer never sends or receives an
// apiKey, and the provider HTTP call happens here so the key never crosses IPC.

const readJsonFile = async (filename) => {
  try {
    return JSON.parse(await fs.readFile(resolveDataPath(filename), "utf8"));
  } catch (err) {
    if (err?.code === "ENOENT" || err instanceof SyntaxError) return null;
    throw err;
  }
};

const writeJsonFile = async (filename, data) => {
  const filePath = resolveDataPath(filename);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), "utf8");
  await fs.rename(tmpPath, filePath);
  return true;
};

const loadProviders = () => readProviders(readJsonFile);
const saveProviders = (providers) => writeProviders(writeJsonFile, providers);

const listPayload = async () => ({
  providers: toPublic(await loadProviders()),
  encryption: encryptionStatus(),
});

ipcMain.handle("ai:list", wrapCliHandler(listPayload));

ipcMain.handle(
  "ai:save",
  wrapCliHandler(async (_evt, provider) => {
    const next = upsert(await loadProviders(), provider);
    await saveProviders(next);
    return listPayload();
  })
);

ipcMain.handle(
  "ai:remove",
  wrapCliHandler(async (_evt, id) => {
    const next = removeProvider(await loadProviders(), id);
    await saveProviders(next);
    return listPayload();
  })
);

ipcMain.handle(
  "ai:setDefault",
  wrapCliHandler(async (_evt, id) => {
    const next = applyDefault(await loadProviders(), id);
    await saveProviders(next);
    return listPayload();
  })
);

ipcMain.handle(
  "ai:complete",
  wrapCliHandler(async (_evt, { system, user, temperature }) => {
    const providers = await loadProviders();
    const active = providers.find((p) => p.isDefault) || providers[0];
    const { text, usage } = await callProvider(active, { system, user, temperature });
    await saveProviders(recordUsage(providers, active.id, usage));
    return text;
  })
);

ipcMain.handle(
  "ai:test",
  wrapCliHandler(async (_evt, id) => {
    const providers = await loadProviders();
    const provider = providers.find((p) => p.id === id);
    if (!provider) throw new Error("Provider not found.");
    const { usage } = await callProvider(provider, {
      system: "Reply with the single word: ok",
      user: "ping",
    });
    await saveProviders(recordUsage(providers, id, usage));
    return { ok: true };
  })
);

// ---- Interactive command handlers ---------------------------------

ipcMain.handle("cli:interactive:start", async (event, { cmd, args, cwd }) => {
  const sessionId = Date.now().toString();
  const opts = {
    shell: true,
    env: process.env,
    stdio: ['pipe', 'pipe', 'pipe'], // stdin, stdout, stderr
  };

  if (cwd) {
    const resolvedCwd = cwd.startsWith("/") ? cwd : resolveDirectory(cwd);
    const exists = fsSync.existsSync(resolvedCwd);
    if (!exists) {
      throw new Error(`cwd does not exist: ${resolvedCwd}`);
    }
    opts.cwd = resolvedCwd;
  }

  console.log("[cli:interactive] spawning:", cmd, args, "opts:", opts);

  const child = spawn(cmd, args, opts);

  // Keep stdin open
  if (child.stdin) {
    child.stdin.setDefaultEncoding('utf8');
  }

  // Stream stdout
  if (child.stdout) {
    child.stdout.on("data", (data) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("cli:interactive:output", {
          sessionId,
          data: data.toString(),
          type: "stdout",
        });
      }
    });
  }

  // Stream stderr
  if (child.stderr) {
    child.stderr.on("data", (data) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("cli:interactive:output", {
          sessionId,
          data: data.toString(),
          type: "stderr",
        });
      }
    });
  }

  // Handle process errors
  child.on("error", (err) => {
    console.error("[cli:interactive] spawn error:", err);
    if (mainWindow && !mainWindow.isDestroyed()) {
      const errMsg = createCommandError(formatCommand(cmd, args), null, null, err);
      mainWindow.webContents.send("cli:interactive:output", {
        sessionId,
        data: `${errMsg.message}\n`,
        type: "stderr",
      });
      mainWindow.webContents.send("cli:interactive:closed", {
        sessionId,
        code: -1,
      });
    }
    interactiveProcesses.delete(sessionId);
  });

  // Handle process close
  child.on("close", (code, signal) => {
    console.log(`[cli:interactive] process closed: code=${code}, signal=${signal}`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      const exitMessage = code !== null
        ? `\n[Process exited with code ${code}]\n`
        : signal
        ? `\n[Process terminated by signal: ${signal}]\n`
        : `\n[Process exited]\n`;
      mainWindow.webContents.send("cli:interactive:output", {
        sessionId,
        data: exitMessage,
        type: "stdout",
      });
      mainWindow.webContents.send("cli:interactive:closed", {
        sessionId,
        code: code !== null ? code : -1,
      });
    }
    interactiveProcesses.delete(sessionId);
  });

  interactiveProcesses.set(sessionId, child);
  return { sessionId };
});

ipcMain.handle("cli:interactive:input", async (event, { sessionId, data }) => {
  const child = interactiveProcesses.get(sessionId);
  if (!child) {
    throw new Error(`Session ${sessionId} not found`);
  }
  if (child.stdin && !child.stdin.destroyed && !child.stdin.writableEnded) {
    try {
      child.stdin.write(data, (err) => {
        if (err) {
          console.error("[cli:interactive] stdin write error:", err);
        }
      });
    } catch (err) {
      console.error("[cli:interactive] stdin write exception:", err);
    }
  } else {
    throw new Error(`Session ${sessionId} stdin is not available`);
  }
});

ipcMain.handle("cli:interactive:kill", async (event, { sessionId }) => {
  const child = interactiveProcesses.get(sessionId);
  if (child) {
    child.kill();
    interactiveProcesses.delete(sessionId);
  }
});

// ---- Browser picker ---------------------------------------------

// Every outbound URL funnels here — terminal link click, webview popup, or a
// $BROWSER call from a PTY child — so the renderer can ask which browser window
// gets it. No window means nobody to ask, so fall back to the OS default.
function routeUrl(url) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("browser:pick", url);
    return;
  }
  shell.openExternal(url);
}

ipcMain.handle("browser:list", () => listTargets());

ipcMain.handle("browser:route", (_event, url) => routeUrl(url));

ipcMain.handle("browser:open", async (_event, { target, url }) => {
  try {
    await openIn(target, url);
  } catch {
    shell.openExternal(url);
  }
});

// Previews are best-effort and strictly second — the overlay is already on screen
// by the time this resolves. getSources captures every window of every app, so a
// hard "no" must cost nothing; "not-determined" is worth the capture because the
// attempt itself is the only thing that can raise the Screen Recording prompt
// (there is no askForMediaAccess("screen")).
ipcMain.handle("browser:thumbnails", async () => {
  try {
    const access = systemPreferences.getMediaAccessStatus("screen");
    if (access === "denied" || access === "restricted") return [];
    const sources = await desktopCapturer.getSources({
      types: ["window"],
      thumbnailSize: { width: 320, height: 200 },
    });
    return sources.map((source) => ({ name: source.name, dataUrl: source.thumbnail.toDataURL() }));
  } catch {
    return [];
  }
});

// The guest's NativeImage doesn't survive the <webview> bridge, so the renderer
// hands over its webContents id and the capture happens here.
ipcMain.handle("webview:capture", async (_event, id) => {
  const guest = webContents.fromId(id);
  if (!guest) return false;
  clipboard.writeImage(await guest.capturePage());
  return true;
});

// Same capture, handed back as base64 instead of to the clipboard, so an MCP
// tool result can carry it. A rect crops to one element.
ipcMain.handle("webview:screenshot", async (_event, { id, rect }) => {
  const guest = webContents.fromId(id);
  if (!guest) return null;
  const image = await guest.capturePage(rect || undefined);
  return image.isEmpty() ? null : image.toDataURL();
});

// Input sent from main is isTrusted:true; executeJavaScript clicks aren't, and some sites ignore those.
const guestLogs = new Map();
// ponytail: ring buffer of 500, raise if pages log more
const pushLog = (list, entry) => {
  list.push(entry);
  if (list.length > 500) list.shift();
};

ipcMain.handle("webview:logs", (_event, { id, kind }) => guestLogs.get(id)?.[kind] ?? []);

ipcMain.handle("webview:responseBody", async (_event, { id, requestId }) => {
  const guest = webContents.fromId(id);
  if (!guest) return { error: "web tab is gone" };
  try {
    return await guest.debugger.sendCommand("Network.getResponseBody", { requestId });
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle("webview:devtools", (_event, id) => {
  const guest = webContents.fromId(id);
  if (!guest) return false;
  guest.openDevTools({ mode: "detach" });
  return true;
});

ipcMain.handle("webview:click", (_event, { id, x, y }) => {
  const guest = webContents.fromId(id);
  if (!guest) return false;
  const z = guest.getZoomFactor();
  const at = { x: Math.round(x * z), y: Math.round(y * z) };
  guest.sendInputEvent({ type: "mouseMove", ...at });
  guest.sendInputEvent({ type: "mouseDown", ...at, button: "left", clickCount: 1 });
  guest.sendInputEvent({ type: "mouseUp", ...at, button: "left", clickCount: 1 });
  return true;
});

ipcMain.handle("webview:insertText", async (_event, { id, text }) => {
  const guest = webContents.fromId(id);
  if (!guest) return false;
  await guest.insertText(text);
  return true;
});

// Writes a capture the renderer already holds. Returns the error instead of
// throwing so a failed save doesn't take the captured image down with it.
// The renderer can't see home, so a leading ~/ is expanded here.
ipcMain.handle("webview:saveImage", async (_event, { dataUrl, filePath }) => {
  const abs = filePath.startsWith("~/") ? path.join(os.homedir(), filePath.slice(2)) : filePath;
  try {
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, Buffer.from(dataUrl.replace(/^data:image\/\w+;base64,/, ""), "base64"));
    return { path: abs };
  } catch (err) {
    return { error: err.message };
  }
});

// ---- Permissions ------------------------------------------------

ipcMain.handle("permissions:list", () => {
  try {
    return permissions.list();
  } catch {
    return [];
  }
});

ipcMain.handle("permissions:request", async (_event, id) => {
  try {
    return await permissions.request(id);
  } catch {
    return "unknown";
  }
});

ipcMain.handle("permissions:reveal", async (_event, id) => {
  try {
    await permissions.reveal(id);
  } catch {}
});

// $BROWSER is exec'd by the PTY child, not by us, so it needs a real file on disk
// and a way to hand the URL back. A drop dir plus one watch is the whole channel.
const SHIM_DIR = path.join(app.getPath("userData"), "open-shim");
const SHIM_REQUESTS = path.join(SHIM_DIR, "requests");
let shimPath = null;

function ensureOpenShim() {
  if (shimPath) return shimPath;
  fsSync.mkdirSync(SHIM_REQUESTS, { recursive: true });
  const bin = path.join(SHIM_DIR, "open");
  fsSync.writeFileSync(bin, `#!/bin/sh\nprintf '%s' "$1" > "${SHIM_REQUESTS}/$$-$(date +%s)"\n`, {
    mode: 0o755,
  });
  fsSync.watch(SHIM_REQUESTS, (_event, name) => {
    if (!name) return;
    let url = "";
    try {
      const file = path.join(SHIM_REQUESTS, name);
      url = fsSync.readFileSync(file, "utf8").trim();
      fsSync.unlinkSync(file);
    } catch {
      return;
    }
    if (/^https?:\/\//i.test(url)) routeUrl(url);
  });
  shimPath = bin;
  return bin;
}

// Not on PATH: a prepended dir lands *after* /usr/bin once the user's zsh startup
// files run, so a shim `open` there would never win. $BROWSER survives, and the
// zsh integration routes a typed `open <url>` through it (ptyd/daemon.js).
function ptyEnv() {
  return { ...ideEnv(), BROWSER: ensureOpenShim() };
}

// ---- PTY handlers (delegated to daemon) ---------------------------

function ideEnv() {
  const port = mcpServer.getPort();
  if (!port) return null;
  return {
    CLAUDE_CODE_SSE_PORT: String(port),
    ENABLE_IDE_INTEGRATION: "true",
  };
}

ipcMain.handle("pty:spawn", async (_event, { cwd, cols, rows, env }) => {
  const resolvedCwd = cwd && cwd.startsWith("/") ? cwd : cwd ? resolveDirectory(cwd) : home;
  const mergedEnv = { ...ptyEnv(), ...(env || {}) };
  return daemonClient.spawn({ cwd: resolvedCwd, cols, rows, env: mergedEnv });
});

ipcMain.handle("pty:write", async (_event, { sessionId, data }) => {
  await daemonClient.write(sessionId, data);
});

ipcMain.handle("pty:resize", async (_event, { sessionId, cols, rows }) => {
  await daemonClient.resize(sessionId, cols, rows);
});

ipcMain.handle("pty:ping", async (_event, { sessionId }) => {
  try {
    return await daemonClient.ping(sessionId);
  } catch {
    return { alive: false };
  }
});

ipcMain.handle("pty:kill", async (_event, { sessionId }) => {
  await daemonClient.kill(sessionId);
});

ipcMain.handle("pty:list", async () => {
  try {
    return await daemonClient.list();
  } catch {
    return { sessions: [] };
  }
});

// Report each terminal's status for the workspace indicator:
//   "idle"    — the resting state (amber dot); shell sitting at its prompt, or
//               Claude waiting at its own prompt without producing output
//   "working" — a non-Claude command is running in the foreground (cyan dot,
//               no pulse); e.g. a build, install, dev server, or editor
//   "claude"  — the foreground process is Claude and it's actively producing
//               output right now (green dot + pulse)
// A pty shell is its own process-group leader, so the tty's foreground process
// group (tpgid) differs from the shell's pid whenever something runs in front of
// it. We read every process's (pid, tpgid, args) once to find that foreground
// process and recognize Claude; "actively streaming" is decided by recent PTY
// output, since Claude stays the foreground process even while idle at its prompt.
// The workspace label for a claude terminal is the user's last typed prompt,
// read from claude's per-project transcript at
// ~/.claude/projects/<cwd with every non-alphanumeric dashed>/<session>.jsonl.
// Newer claude writes its `last-prompt` record as a bare leafUuid pointer with
// no inline text, so rather than trust one record shape we scan for the most
// recent `user` message carrying human-typed text — version-independent, and
// it skips tool_result carriers and system/meta blocks (<command-name>, etc.).
// Cached per cwd, re-read only when the newest transcript's mtime changes.
// ponytail: reverse full-file scan on mtime change; add a tail cap only if a
// long autonomous session (last human prompt far back) measurably lags the poll.
function promptFromUserRecord(rec) {
  if (!rec || rec.isMeta) return null; // isMeta = the slash-command expansion, not the input
  const msg = rec.message;
  if (!msg || msg.role !== "user") return null;
  const c = msg.content;
  let text = null;
  if (typeof c === "string") text = c;
  else if (Array.isArray(c)) {
    if (c.some((b) => b && b.type === "tool_result")) return null;
    const block = c.find((b) => b && b.type === "text");
    if (block) text = block.text;
  }
  if (typeof text !== "string") return null;
  // A slash command is stored as <command-name>/foo</command-name>; show the
  // command (plus any args) instead of the surrounding tag soup.
  const name = text.match(/<command-name>([^<]+)<\/command-name>/);
  if (name) {
    const args = text.match(/<command-args>([^<]*)<\/command-args>/);
    return (name[1] + (args && args[1].trim() ? " " + args[1].trim() : "")).trim();
  }
  const t = text.trim();
  if (!t || t.startsWith("<") || t.startsWith("Caveat:")) return null;
  return t;
}

const claudeLabelCache = new Map(); // sessionId → { mtimeMs, label, at }
// An active session rewrites its transcript every tick, so the mtime key alone
// never hits for exactly the sessions being polled — hence a floor as well.
// ponytail: whole-file read, switch to a positional tail read if 10s feels stale.
const LABEL_MIN_INTERVAL_MS = 10_000;
// A claude terminal's label: the AI-generated session title (the human-readable
// name claude shows in its own session list), with the last prompt appended
// when it fits — falling back to prompt-only, then null, before a title exists.
// Resolved per foreground claude PID via ~/.claude/sessions/<pid>.json
// ({ pid, sessionId, cwd, status }), so two claude terminals in the same cwd never
// share a label: each claude has its own sessionId → its own transcript file.
// The same file's `status` gives `needsInput`. Values are "busy" (thinking), "idle"
// (turn finished, resting), "shell", and "waiting" (blocked on a prompt or dialog — the
// only one that means claude actually wants you). `!== "busy"` was the first cut and lit
// every open session, since a session at rest is "idle", not "waiting".
const NO_CLAUDE_INFO = { label: null, needsInput: false, claudeSessionId: null };
const CLAUDE_SESSIONS_DIR = path.join(os.homedir(), ".claude", "sessions");

async function claudeRegistry(claudePid) {
  try {
    return JSON.parse(await fs.readFile(path.join(CLAUDE_SESSIONS_DIR, `${claudePid}.json`), "utf8"));
  } catch {
    return null; // no session registry for this pid (older claude, or not claude)
  }
}

async function transcriptLabel(sessionId, cwd) {
  const file = path.join(
    os.homedir(), ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${sessionId}.jsonl`
  );
  let st;
  try { st = await fs.stat(file); } catch { return null; }
  const cached = claudeLabelCache.get(sessionId);
  if (cached && (cached.mtimeMs === st.mtimeMs || Date.now() - cached.at < LABEL_MIN_INTERVAL_MS))
    return cached.label;
  let title = null, prompt = null;
  try {
    const lines = (await fs.readFile(file, "utf8")).split("\n");
    for (let i = lines.length - 1; i >= 0 && !(title && prompt); i--) {
      const line = lines[i];
      if (!line) continue;
      const isTitle = !title && line.includes('"ai-title"');
      const isUser = !prompt && line.includes('"user"');
      if (!isTitle && !isUser) continue; // cheap pre-filter
      let rec;
      try { rec = JSON.parse(line); } catch { continue; }
      if (isTitle) {
        if (typeof rec.aiTitle === "string" && rec.aiTitle.trim()) title = rec.aiTitle.trim();
      } else {
        const p = promptFromUserRecord(rec);
        if (p) prompt = p;
      }
    }
  } catch {}
  const label = title ? (prompt ? `${title} · ${prompt}` : title) : prompt;
  claudeLabelCache.set(sessionId, { mtimeMs: st.mtimeMs, label, at: Date.now() });
  return label;
}

async function claudeInfo(claudePid) {
  if (!claudePid) return NO_CLAUDE_INFO;
  const reg = await claudeRegistry(claudePid);
  if (!reg || !reg.sessionId || !reg.cwd) return NO_CLAUDE_INFO;
  // Only the label is cached — `status` lives in the registry file, which changes
  // independently of the transcript's mtime, so a cache hit still reports it fresh.
  const needsInput = reg.status === "waiting";
  return { label: await transcriptLabel(reg.sessionId, reg.cwd), needsInput, claudeSessionId: reg.sessionId };
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

// Live claude sessions whose cwd is `directory`, most recently touched first.
// Powers the flow session picker and the busy gate on its focus tool.
ipcMain.handle("claude:sessions", async (_event, directory) => {
  let files;
  try { files = await fs.readdir(CLAUDE_SESSIONS_DIR); } catch { return []; }
  const out = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    const pid = Number(f.slice(0, -5));
    if (!pid || !pidAlive(pid)) continue;
    const reg = await claudeRegistry(pid);
    if (!reg || !reg.sessionId || !reg.cwd) continue;
    if (directory && path.resolve(reg.cwd) !== path.resolve(directory)) continue;
    let mtimeMs = 0;
    try { mtimeMs = (await fs.stat(path.join(CLAUDE_SESSIONS_DIR, f))).mtimeMs; } catch {}
    out.push({
      pid,
      sessionId: reg.sessionId,
      cwd: reg.cwd,
      status: reg.status || "idle",
      label: (await transcriptLabel(reg.sessionId, reg.cwd)) || reg.name || null,
      mtimeMs,
    });
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
});

// What a terminal's claude is doing, read from the transcript rather than the screen.
// The tail is a redrawn TUI framebuffer -- regexing options out of it produced
// "5.Chatabout this Entertoselect" -- but the transcript behind it is structured json.
// One pass yields both the unanswered AskUserQuestion (pending = no tool_result carries
// its id) and the recent exchanges a caller expands to show.
const briefCache = new Map();
const BRIEF_MESSAGES = 8;

ipcMain.handle("claude:session-brief", async (_event, { claudePid }) => {
  const reg = await claudeRegistry(claudePid);
  if (!reg || !reg.sessionId || !reg.cwd) return null;
  const file = path.join(
    os.homedir(), ".claude", "projects", reg.cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${reg.sessionId}.jsonl`
  );

  // Same mtime gate transcriptLabel uses: polling several sessions is a stat each.
  let st;
  try { st = await fs.stat(file); } catch { return null; }
  const hit = briefCache.get(reg.sessionId);
  if (hit && hit.mtimeMs === st.mtimeMs) return hit.brief;

  let text;
  try { text = await fs.readFile(file, "utf8"); } catch { return null; }

  const asked = [];
  const answered = new Set();
  const messages = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    const role = rec?.message?.role;
    for (const block of rec?.message?.content || []) {
      if (block?.type === "tool_use" && block.name === "AskUserQuestion") asked.push(block);
      if (block?.type === "tool_result" && block.tool_use_id) answered.add(block.tool_use_id);
      if (block?.type === "text" && typeof block.text === "string" && block.text.trim()) {
        messages.push({ role: role === "user" ? "user" : "assistant", text: block.text.trim() });
      }
    }
    // A plain string user turn carries no content blocks.
    if (role === "user" && typeof rec.message.content === "string" && rec.message.content.trim()) {
      messages.push({ role: "user", text: rec.message.content.trim() });
    }
  }

  // Last one wins: an earlier unanswered ask was superseded, not queued.
  const live = asked.filter((b) => !answered.has(b.id)).pop();
  const question = live?.input?.questions?.[0];
  const brief = {
    pendingQuestion: question
      ? {
          toolUseId: live.id,
          header: question.header || null,
          question: question.question || "",
          multiSelect: !!question.multiSelect,
          options: (question.options || []).map((o) => ({
            label: o.label || "",
            description: o.description || "",
          })),
        }
      : null,
    messages: messages.slice(-BRIEF_MESSAGES),
  };
  briefCache.set(reg.sessionId, { mtimeMs: st.mtimeMs, brief });
  return brief;
});

// Live events from a terminal's claude transcript for the terminal panel's transcript page.
const transcriptTails = new Map(); // termId → stop
// Latest start per termId; a start that loses the race to a newer start or a stop drops its tail.
const transcriptTailStarts = new Map();

ipcMain.handle("claude:tail-start", async (_event, { termId, claudePid }) => {
  const start = {};
  transcriptTailStarts.set(termId, start);
  transcriptTails.get(termId)?.();
  transcriptTails.delete(termId);
  // A fresh claude is foreground before it writes its registry, so wait for it until a newer start or a stop.
  let reg = await claudeRegistry(claudePid);
  while (transcriptTailStarts.get(termId) === start && !(reg?.sessionId && reg.cwd)) {
    await new Promise((r) => setTimeout(r, 400));
    reg = await claudeRegistry(claudePid);
  }
  if (transcriptTailStarts.get(termId) !== start) return null;
  const stop = tailTranscript(transcriptFile(reg.sessionId, reg.cwd), (events, replay) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("claude:tail", { termId, events, replay });
  });
  transcriptTails.set(termId, stop);
  return reg.sessionId;
});

ipcMain.handle("claude:tail-stop", async (_event, { termId }) => {
  transcriptTailStarts.delete(termId);
  transcriptTails.get(termId)?.();
  transcriptTails.delete(termId);
  return true;
});

ipcMain.handle("pty:status", async () => {
  try {
    const { sessions } = await daemonClient.list();
    const live = (sessions || []).filter((s) => s.alive && s.pid);
    if (live.length === 0) return {};
    // `args=` must come last — it can contain spaces. Avoids the unreliable
    // `-p <comma-list>` form across BSD/GNU ps.
    const ps = await spawnOff("ps", ["-A", "-o", "pid=", "-o", "tpgid=", "-o", "args="], { shell: false });
    const stdout = ps.code === 0 ? ps.stdout : "";
    const procByPid = new Map();
    for (const line of String(stdout).split("\n")) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2) {
        const pid = Number(parts[0]);
        const tpgid = Number(parts[1]);
        const args = parts.slice(2).join(" ");
        if (pid) procByPid.set(pid, { tpgid, args });
      }
    }
    const now = Date.now();
    const entries = await Promise.all(live.map(async (s) => {
      const tpgid = procByPid.get(s.pid)?.tpgid;
      const hasForegroundJob = tpgid !== undefined && tpgid > 0 && tpgid !== s.pid;
      const foreground = hasForegroundJob ? procByPid.get(tpgid) : null;
      const isClaude = !!foreground && /(^|[\s/])claude(\s|$)/.test(foreground.args);
      const active = now - (lastOutputAt.get(s.sessionId) ?? 0) <= ACTIVITY_WINDOW_MS;
      const sustained = active && now - (claudeActiveSince.get(s.sessionId) ?? now) >= PULSE_DELAY_MS;
      // claude streaming for ≥1s → "claude" (green pulse); claude idle at its
      // prompt, briefly active, or any other foreground job → "working" (blue);
      // bare shell → "idle" (amber).
      const status = isClaude ? (sustained ? "claude" : "working") : hasForegroundJob ? "working" : "idle";
      // Claude's foreground command is just "claude"; its real intent lives in
      // the transcript prompt, so prefer that whenever Claude is foreground.
      const { label, needsInput, claudeSessionId } = isClaude
        ? await claudeInfo(tpgid)
        : { label: s.lastCommand, needsInput: false, claudeSessionId: null };
      return [
        s.sessionId,
        {
          status,
          label: label || "",
          needsInput,
          claudePid: isClaude ? tpgid : null,
          claudeSessionId,
          // Which terminal is the live one. Already tracked for the pulse; exposed so
          // callers can order by it instead of by the arbitrary tab creation order.
          lastOutputAt: lastOutputAt.get(s.sessionId) ?? 0,
        },
      ];
    }));
    return Object.fromEntries(entries);
  } catch {
    // null, not {} — the renderer prunes terminals missing from this map, and a
    // daemon hiccup must not read as "every session is gone".
    return null;
  }
});

ipcMain.handle("pty:attach", async (_event, { sessionId }) => {
  // The replay covers whatever is still buffered, and the renderer resets before
  // writing it, so a late flush would double-print.
  pendingPtyData.delete(sessionId);
  return daemonClient.attach(sessionId);
});

// Escape sequences are the screen's business, not the reader's: a headless session
// asked what a terminal said wants the words.
// ponytail: regex strip, not an emulator -- redrawn TUI frames still read as repeats.
// Run the tail through a headless xterm if that ever matters.
const ANSI = /[\u001b\u009b][[\]()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-PR-TZcf-nqry=><]/g;

ipcMain.handle("pty:tail", async (_event, { sessionId, lines }) => {
  const raw = tails.get(sessionId);
  if (raw === undefined) return null;
  const clean = raw.replace(ANSI, "").replace(/\r(?!\n)/g, "\n").replace(/\n{3,}/g, "\n\n");
  const wanted = Number.isFinite(lines) && lines > 0 ? Number(lines) : 200;
  return clean.split("\n").slice(-wanted).join("\n").trim();
});

ipcMain.handle("pty:reconcile", async (_event, { keep }) => {
  try {
    return await daemonClient.reconcile(keep || []);
  } catch {
    return { killed: 0 };
  }
});

ipcMain.handle("pty:respawn", async (_event, { sessionId, cwd, cols, rows }) => {
  const resolvedCwd = cwd && cwd.startsWith("/") ? cwd : cwd ? resolveDirectory(cwd) : home;
  return daemonClient.respawn(sessionId, { cwd: resolvedCwd, cols, rows, env: ptyEnv() });
});

// ---- Format handler ------------------------------------

/**
 * Strip line comments (//), block comments, and trailing commas from JSONC.
 */
function parseJsonc(text) {
  let result = "";
  let i = 0;
  while (i < text.length) {
    // String literal — copy verbatim
    if (text[i] === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') {
        if (text[j] === "\\") j++; // skip escaped char
        j++;
      }
      result += text.slice(i, j + 1);
      i = j + 1;
    } else if (text[i] === "/" && text[i + 1] === "/") {
      // Line comment — skip to end of line
      i = text.indexOf("\n", i);
      if (i === -1) break;
    } else if (text[i] === "/" && text[i + 1] === "*") {
      // Block comment — skip to closing */
      i = text.indexOf("*/", i + 2);
      if (i === -1) break;
      i += 2;
    } else {
      result += text[i];
      i++;
    }
  }
  // Remove trailing commas before } or ]
  result = result.replace(/,(\s*[}\]])/g, "$1");
  return JSON.parse(result);
}

const VSCODE_PRETTIER_KEYS = {
  "prettier.tabWidth": "tabWidth",
  "prettier.singleQuote": "singleQuote",
  "prettier.printWidth": "printWidth",
  "prettier.semi": "semi",
  "prettier.trailingComma": "trailingComma",
  "prettier.bracketSpacing": "bracketSpacing",
  "prettier.arrowParens": "arrowParens",
  "prettier.endOfLine": "endOfLine",
  "prettier.jsxSingleQuote": "jsxSingleQuote",
  "prettier.bracketSameLine": "bracketSameLine",
  "prettier.proseWrap": "proseWrap",
  "prettier.htmlWhitespaceSensitivity": "htmlWhitespaceSensitivity",
  "prettier.quoteProps": "quoteProps",
  "prettier.singleAttributePerLine": "singleAttributePerLine",
  "prettier.useTabs": "useTabs",
};

const vscodeSettingsCache = new Map();

function getVscodeSettings(projectRoot) {
  const fs = require("fs");
  const path = require("path");
  const settingsPath = path.join(projectRoot, ".vscode", "settings.json");

  try {
    const stat = fs.statSync(settingsPath);
    const mtimeMs = stat.mtimeMs;
    const cached = vscodeSettingsCache.get(projectRoot);
    if (cached && cached.mtimeMs === mtimeMs) return cached;

    const raw = fs.readFileSync(settingsPath, "utf-8");
    const parsed = parseJsonc(raw);

    // Extract global prettier options
    const prettierOpts = {};
    for (const [vscKey, prettierKey] of Object.entries(VSCODE_PRETTIER_KEYS)) {
      if (vscKey in parsed) prettierOpts[prettierKey] = parsed[vscKey];
    }
    // editor.tabSize → tabWidth fallback (only if prettier.tabWidth not set)
    if (!("tabWidth" in prettierOpts) && "editor.tabSize" in parsed) {
      prettierOpts.tabWidth = parsed["editor.tabSize"];
    }
    // editor.insertSpaces → useTabs fallback (only if prettier.useTabs not set)
    if (!("useTabs" in prettierOpts) && "editor.insertSpaces" in parsed) {
      prettierOpts.useTabs = !parsed["editor.insertSpaces"];
    }

    const entry = { mtimeMs, parsed, prettierOpts };
    vscodeSettingsCache.set(projectRoot, entry);
    return entry;
  } catch (_) {
    return null;
  }
}

function extractVscodeLanguageOverrides(parsed, language) {
  if (!language || !parsed) return {};
  const section = parsed[`[${language}]`];
  if (!section || typeof section !== "object") return {};

  const overrides = {};
  for (const [vscKey, prettierKey] of Object.entries(VSCODE_PRETTIER_KEYS)) {
    if (vscKey in section) overrides[prettierKey] = section[vscKey];
  }
  if (!("tabWidth" in overrides) && "editor.tabSize" in section) {
    overrides.tabWidth = section["editor.tabSize"];
  }
  if (!("useTabs" in overrides) && "editor.insertSpaces" in section) {
    overrides.useTabs = !section["editor.insertSpaces"];
  }
  return overrides;
}

const nativeFormatters = {
  ".dart": { cmd: "dart", args: ["format", "--output=show"] },
  ".go": { cmd: "gofmt" },
  ".rs": { cmd: "rustfmt" },
  ".py": { cmd: "black", args: ["-", "-q"] },
  ".rb": { cmd: "rubocop", args: ["--stdin", "--auto-correct", "-"] },
  ".swift": { cmd: "swift-format" },
  ".zig": { cmd: "zig", args: ["fmt", "--stdin"] },
  ".ex": { cmd: "mix", args: ["format", "-"] },
  ".exs": { cmd: "mix", args: ["format", "-"] },
  ".elm": { cmd: "elm-format", args: ["--stdin"] },
  ".lua": { cmd: "stylua", args: ["-"] },
  ".sh": { cmd: "shfmt" },
  ".bash": { cmd: "shfmt" },
};

function getNativeFormatter(filePath) {
  const ext = require("path").extname(filePath).toLowerCase();
  return nativeFormatters[ext] || null;
}

async function formatWithNative(formatter, content) {
  const { execFile } = require("child_process");
  return new Promise((resolve) => {
    const proc = execFile(
      formatter.cmd,
      formatter.args || [],
      { timeout: 5000, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve({ success: false, error: err.message });
        } else {
          resolve({ success: true, formatted: stdout });
        }
      }
    );
    proc.stdin.write(content);
    proc.stdin.end();
  });
}

ipcMain.handle("format:prettier", async (_evt, { filePath, content, cwd, language, boltConfig }) => {
  // Try prettier first
  try {
    const prettier = require("prettier");
    const info = await prettier.getFileInfo(filePath);
    if (info.inferredParser) {
      // Build config layers (lowest → highest priority)
      const boltDefaults = {};
      if (boltConfig) {
        if (boltConfig.tabSize != null) boltDefaults.tabWidth = boltConfig.tabSize;
        if (boltConfig.insertSpaces != null) boltDefaults.useTabs = !boltConfig.insertSpaces;
      }

      let vscodeConfig = {};
      let vscodeLanguageOverrides = {};
      if (cwd) {
        const vscSettings = getVscodeSettings(cwd);
        if (vscSettings) {
          vscodeConfig = vscSettings.prettierOpts;
          vscodeLanguageOverrides = extractVscodeLanguageOverrides(vscSettings.parsed, language);
        }
      }

      const prettierConfig = (await prettier.resolveConfig(filePath, { editorconfig: true })) || {};

      const merged = { ...boltDefaults, ...vscodeConfig, ...vscodeLanguageOverrides, ...prettierConfig, filepath: filePath };
      const formatted = await prettier.format(content, merged);
      return { success: true, formatted };
    }
  } catch (_) {
    // Prettier failed — fall through to native formatter
  }

  // Fall back to native formatter
  const formatter = getNativeFormatter(filePath);
  if (formatter) {
    return formatWithNative(formatter, content);
  }

  return { success: false, error: "no formatter available" };
});

// ---- ESLint handler -----------------------------------------------

const eslintCache = new Map();

ipcMain.handle("lint:eslint", async (_evt, { filePath, content, cwd }) => {
  try {
    const eslintPath = require.resolve("eslint", { paths: [cwd] });
    const { ESLint } = require(eslintPath);

    let eslint = eslintCache.get(cwd);
    if (!eslint) {
      eslint = new ESLint({ cwd });
      eslintCache.set(cwd, eslint);
    }

    const results = await eslint.lintText(content, { filePath });
    const diagnostics = [];
    for (const result of results) {
      for (const msg of result.messages) {
        diagnostics.push({
          severity: msg.severity,
          message: msg.ruleId ? `${msg.message} (${msg.ruleId})` : msg.message,
          startLine: msg.line || 1,
          startCol: msg.column || 1,
          endLine: msg.endLine || msg.line || 1,
          endCol: msg.endColumn || (msg.column || 1) + 1,
          ruleId: msg.ruleId || null,
        });
      }
    }
    return { success: true, diagnostics };
  } catch (_) {
    return { success: false };
  }
});

// ---- File I/O handlers ------------------------------------------

ipcMain.handle("file:read", async (_evt, filePath) => {
  return fs.readFile(filePath, "utf8");
});

ipcMain.handle("file:write", async (_evt, { filePath, content }) => {
  await fs.writeFile(filePath, content, "utf8");
  return true;
});

ipcMain.handle("file:mkdir", async (_evt, dirPath) => {
  await fs.mkdir(dirPath, { recursive: true });
  return true;
});

ipcMain.handle("file:stat", async (_evt, filePath) => {
  try {
    const stat = await fs.stat(filePath);
    return {
      exists: true,
      isFile: stat.isFile(),
      size: stat.size,
      birthtimeMs: stat.birthtimeMs,
      mtimeMs: stat.mtimeMs,
    };
  } catch {
    return { exists: false, isFile: false, size: 0, birthtimeMs: 0, mtimeMs: 0 };
  }
});

ipcMain.handle("file:rename", async (_evt, { oldPath, newPath }) => {
  await fs.rename(oldPath, newPath);
  return true;
});

ipcMain.handle("file:delete", async (_evt, filePath) => {
  await fs.rm(filePath, { recursive: true, force: true });
  return true;
});

ipcMain.handle("file:readdir", async (_evt, dirPath) => {
  const names = await fs.readdir(dirPath);
  const results = await Promise.all(
    names.map(async (name) => {
      try {
        const full = path.join(dirPath, name);
        const lst = await fs.lstat(full);
        const isSymlink = lst.isSymbolicLink();
        // Follow symlink to determine if target is a directory
        const isDirectory = isSymlink ? (await fs.stat(full).catch(() => lst)).isDirectory() : lst.isDirectory();
        return { name, isDirectory, isSymlink };
      } catch {
        return { name, isDirectory: false, isSymlink: false };
      }
    })
  );
  return results;
});

// Native folder picker — returns the chosen directory path, or null if cancelled.
ipcMain.handle("dialog:open-directory", async (_evt, defaultPath) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory", "createDirectory"],
    defaultPath: defaultPath || undefined,
  });
  return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
});

// Native save picker — returns the chosen path, or null if cancelled.
ipcMain.handle("dialog:save-file", async (_evt, defaultPath) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultPath || undefined,
  });
  return result.canceled || !result.filePath ? null : result.filePath;
});

// ---- LSP handlers -----------------------------------------------

ipcMain.handle("lsp:start", async (_event, { serverId, command, args, cwd }) => {
  lspManager.start(serverId, command, args, cwd);
  return { success: true };
});

ipcMain.handle("lsp:stop", async (_event, { serverId }) => {
  lspManager.stop(serverId);
  return { success: true };
});

ipcMain.handle("lsp:request", async (_event, { serverId, method, params }) => {
  return lspManager.sendRequest(serverId, method, params);
});

ipcMain.handle("lsp:notify", async (_event, { serverId, method, params }) => {
  lspManager.sendNotification(serverId, method, params);
  return { success: true };
});

ipcMain.handle("lsp:detect", async (_event, { command }) => {
  // Check if a binary is available
  return new Promise((resolve) => {
    const { execFile } = require("child_process");
    execFile("which", [command], (err, stdout) => {
      resolve({ available: !err && stdout.trim().length > 0, path: stdout?.trim() || "" });
    });
  });
});

// ---- DAP handlers -----------------------------------------------

ipcMain.handle("dap:start", async (_event, { sessionId, command, args, cwd }) => {
  dapManager.start(sessionId, command, args, cwd);
  return { success: true };
});

ipcMain.handle("dap:request", async (_event, { sessionId, command, args: reqArgs }) => {
  return dapManager.sendRequest(sessionId, command, reqArgs);
});

ipcMain.handle("dap:stop", async (_event, { sessionId }) => {
  dapManager.stop(sessionId);
  return { success: true };
});

// ---- MCP handlers -----------------------------------------------

// ---- Headless judge -------------------------------------------------
// One headless claude per invocation, not a resident process: continuity is the
// transcript on disk, reached with --resume, so nothing has to survive a restart.
// The session inherits the user's own MCP config, which is how it reaches Bolt.

const hubRuns = new Map();

ipcMain.handle("agents:run", async (_event, { jobId, cwd, prompt, resume }) => {
  if (hubRuns.has(jobId)) return { error: "That job is already running." };

  const args = [
    "-p", prompt,
    "--output-format", "stream-json",
    // stream-json refuses to start without it.
    "--verbose",
    "--permission-mode", "bypassPermissions",
  ];
  if (resume) args.push("--resume", resume, "--fork-session");
  // The user's global bolt entry points at whichever Bolt holds 41777, maybe not this one.
  const httpPort = mcpServer.getHttpPort();
  if (httpPort) {
    args.push(
      "--mcp-config", JSON.stringify({ mcpServers: { bolt: { type: "http", url: `http://127.0.0.1:${httpPort}/mcp` } } }),
      "--strict-mcp-config",
    );
  }

  let child;
  try {
    child = spawn("claude", args, { cwd, shell: false, env: { ...process.env, ...(ideEnv() || {}) } });
  } catch (err) {
    return { error: err?.message || "Could not start claude." };
  }
  hubRuns.set(jobId, child);

  const emit = (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("agents:event", { jobId, event });
    }
  };

  // stream-json is NDJSON, and a chunk boundary lands mid-line often enough that
  // parsing per chunk drops events.
  let pending = "";
  child.stdout.on("data", (chunk) => {
    pending += chunk.toString();
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        emit(JSON.parse(line));
      } catch {
        // A line that is not json is claude talking to a human; pass it through.
        emit({ type: "stderr", text: line });
      }
    }
  });

  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

  child.on("error", (err) => {
    hubRuns.delete(jobId);
    emit({ type: "done", error: err?.message || "claude could not be started." });
  });

  child.on("close", (code) => {
    hubRuns.delete(jobId);
    emit({ type: "done", code, error: code === 0 ? null : stderr.trim() || `claude exited ${code}` });
  });

  return { started: true };
});

ipcMain.handle("agents:cancel", async (_event, { jobId }) => {
  const child = hubRuns.get(jobId);
  if (!child) return { stopped: false };
  child.kill();
  hubRuns.delete(jobId);
  return { stopped: true };
});

ipcMain.handle("mcp:response", async (_event, { requestId, result, error }) => {
  mcpServer.handleRendererResponse(requestId, result, error);
});

ipcMain.handle("mcp:selection", async (_event, params) => {
  mcpServer.broadcastSelection(params);
});

ipcMain.handle("mcp:set-workspace", async (_event, { folders }) => {
  mcpServer.setWorkspaceFolders(folders);
});

// ---- Git stage-patch handler ------------------------------------

ipcMain.handle("git:stage-patch", async (_event, { patch, cwd }) => {
  const resolvedCwd = cwd.startsWith("/") ? cwd : resolveDirectory(cwd);
  return new Promise((resolve, reject) => {
    const child = spawn("git", ["apply", "--cached", "--recount", "-"], {
      cwd: resolvedCwd,
      env: process.env,
    });
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("close", (code) => {
      if (code === 0) resolve({ success: true });
      else reject(new Error(stderr.trim() || `git apply failed with code ${code}`));
    });
    child.on("error", (err) => reject(err));
    child.stdin.write(patch);
    child.stdin.end();
  });
});

// ---- Search handlers --------------------------------------------

let rgPath = undefined; // undefined = unknown, null = not found, string = full path

const RG_KNOWN_PATHS = [
  "/opt/homebrew/bin/rg",
  "/usr/local/bin/rg",
  "/usr/bin/rg",
  "/home/linuxbrew/.linuxbrew/bin/rg",
];

async function checkRg() {
  if (rgPath !== undefined) return !!rgPath;

  // Try `which rg` first (works when launched from a terminal)
  const found = await new Promise((resolve) => {
    let out = "";
    const child = spawn("which", ["rg"], { shell: true });
    child.stdout.on("data", (d) => { out += d.toString(); });
    child.on("close", (code) => resolve(code === 0 ? out.trim() : null));
    child.on("error", () => resolve(null));
  });

  if (found) {
    rgPath = found;
    return true;
  }

  // Fallback: check well-known paths (Electron from Finder lacks shell PATH)
  for (const p of RG_KNOWN_PATHS) {
    if (fsSync.existsSync(p)) {
      rgPath = p;
      return true;
    }
  }

  rgPath = null;
  return false;
}

function getRgPath() {
  return rgPath || "rg";
}

const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".ico", ".webp", ".svg",
  ".woff", ".woff2", ".ttf", ".eot", ".otf",
  ".zip", ".gz", ".tar", ".rar", ".7z",
  ".pdf", ".doc", ".docx", ".xls", ".xlsx",
  ".exe", ".dll", ".so", ".dylib", ".o",
  ".mp3", ".mp4", ".avi", ".mov", ".wav",
  ".db", ".sqlite", ".lock",
]);

const SKIP_DIRS = new Set([".git", "node_modules", ".next", "dist", "build", ".cache", "coverage"]);

function isBinaryFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return BINARY_EXTENSIONS.has(ext);
}

async function nodeFallbackSearch(cwd, query, caseSensitive, useRegex, sessionId) {
  let pattern;
  try {
    pattern = useRegex
      ? new RegExp(query, caseSensitive ? "g" : "gi")
      : new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), caseSensitive ? "g" : "gi");
  } catch {
    return;
  }

  async function walk(dir) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && !isBinaryFile(entry.name)) {
        try {
          const content = await fs.readFile(fullPath, "utf8");
          const lines = content.split("\n");
          for (let i = 0; i < lines.length; i++) {
            pattern.lastIndex = 0;
            let match;
            while ((match = pattern.exec(lines[i])) !== null) {
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("search:result", {
                  sessionId,
                  data: {
                    type: "match",
                    filePath: fullPath,
                    line: i + 1,
                    column: match.index + 1,
                    text: lines[i],
                    matchStart: match.index,
                    matchEnd: match.index + match[0].length,
                  },
                });
              }
              if (!useRegex) break; // only first match per line for literal search
            }
          }
        } catch {
          // skip unreadable files
        }
      }
    }
  }

  await walk(cwd);
}

ipcMain.handle("search:execute", async (_event, { query, cwd, caseSensitive, regex, sessionId, includeGlob, excludeGlob }) => {
  // Cancel existing search with this sessionId
  const existing = searchProcesses.get(sessionId);
  if (existing) {
    existing.kill();
    searchProcesses.delete(sessionId);
  }

  if (!query) return;

  const resolvedCwd = cwd.startsWith("/") ? cwd : resolveDirectory(cwd);
  const hasRg = await checkRg();

  if (hasRg) {
    const args = ["--json", "-n", "--column"];
    if (!caseSensitive) args.push("-i");
    if (!regex) args.push("-F");
    // Include/exclude glob filters
    if (includeGlob) {
      for (const g of includeGlob.split(",").map(s => s.trim()).filter(Boolean)) {
        args.push("--glob", g);
      }
    }
    if (excludeGlob) {
      for (const g of excludeGlob.split(",").map(s => s.trim()).filter(Boolean)) {
        args.push("--glob", `!${g}`);
      }
    }
    args.push("--", query, resolvedCwd);

    const child = spawn(getRgPath(), args, { shell: false, env: process.env });
    searchProcesses.set(sessionId, child);

    let buffer = "";
    child.stdout.on("data", (data) => {
      buffer += data.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.trim()) continue;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("search:result", {
            sessionId,
            line,
          });
        }
      }
    });

    child.on("close", () => {
      searchProcesses.delete(sessionId);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("search:done", { sessionId });
      }
    });

    child.on("error", () => {
      searchProcesses.delete(sessionId);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("search:done", { sessionId });
      }
    });
  } else {
    // Node.js fallback
    const controller = { killed: false, kill() { this.killed = true; } };
    searchProcesses.set(sessionId, controller);

    // Run in background
    (async () => {
      try {
        await nodeFallbackSearch(resolvedCwd, query, caseSensitive, regex, sessionId);
      } finally {
        searchProcesses.delete(sessionId);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("search:done", { sessionId });
        }
      }
    })();
  }
});

async function nodeDefinitionSearch(dir, symbol) {
  const results = [];
  const wordRe = new RegExp("\\b" + symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b");

  async function walk(d) {
    let entries;
    try { entries = await fs.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (results.length >= 50) return;
      if (SKIP_DIRS.has(entry.name)) continue;
      const fullPath = path.join(d, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && !isBinaryFile(entry.name)) {
        try {
          const content = await fs.readFile(fullPath, "utf8");
          const lines = content.split("\n");
          for (let i = 0; i < lines.length; i++) {
            if (wordRe.test(lines[i])) {
              const col = lines[i].indexOf(symbol);
              results.push({ filePath: fullPath, line: i + 1, column: Math.max(col + 1, 1), text: lines[i] });
            }
          }
        } catch {}
      }
    }
  }

  await walk(dir);
  return results;
}

ipcMain.handle("search:definition", async (_event, { symbol, cwd }) => {
  const resolvedCwd = cwd.startsWith("/") ? cwd : resolveDirectory(cwd);
  const hasRg = await checkRg();

  if (!hasRg) {
    const results = await nodeDefinitionSearch(resolvedCwd, symbol);
    return { results };
  }

  const rg = getRgPath();
  const args = [
    "--json", "-n", "--column", "--max-count", "5", "-w", "-F",
    "--glob", "!node_modules", "--glob", "!.git",
    "--glob", "!dist", "--glob", "!build", "--glob", "!.next",
    "--glob", "!.cache", "--glob", "!coverage", "--glob", "!vendor",
    "--", symbol, resolvedCwd,
  ];

  return new Promise((resolve) => {
    const results = [];
    let buffer = "";
    const child = spawn(rg, args, { shell: false, env: process.env });

    const timeout = setTimeout(() => {
      child.kill();
      resolve({ results });
    }, 3000);

    child.stdout.on("data", (data) => {
      buffer += data.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line);
          if (parsed.type === "match") {
            const d = parsed.data;
            const filePath = d.path?.text;
            const lineNum = d.line_number;
            const text = d.lines?.text || "";
            const col = d.submatches?.[0]?.start ?? 0;
            if (filePath && lineNum) {
              results.push({ filePath, line: lineNum, column: col + 1, text });
            }
          }
        } catch {}
      }
    });

    child.on("close", () => {
      clearTimeout(timeout);
      resolve({ results });
    });

    child.on("error", () => {
      clearTimeout(timeout);
      nodeDefinitionSearch(resolvedCwd, symbol).then((fallback) => resolve({ results: fallback }));
    });
  });
});

ipcMain.handle("search:cancel", async (_event, { sessionId }) => {
  const proc = searchProcesses.get(sessionId);
  if (proc) {
    proc.kill();
    searchProcesses.delete(sessionId);
  }
});

// ---- File watch handlers ----------------------------------------

const fileWatchers = new Map(); // root directory -> { watchers: Map<dir, FSWatcher>, closed: boolean }

// Closes every FSWatcher held by a watch manager. The map stores managers,
// not raw watchers, so callers must go through this rather than manager.close().
function closeWatcherManager(manager) {
  manager.closed = true;
  for (const watcher of manager.watchers.values()) {
    try {
      watcher.close();
    } catch {}
  }
  manager.watchers.clear();
}

// macOS FSEvents supports a single recursive stream for the whole tree — one
// handle to create and, critically, one to close. On Linux `{ recursive: true }`
// falls back to an inotify watch per subdirectory, exhausting the system limit
// and crashing with ENOSPC, so there we walk the tree ourselves and watch each
// directory non-recursively. The per-directory walk on macOS created thousands
// of FSEvents handles; closing them in a loop serializes on libuv's shared
// FSEvents thread and hangs the main thread (beach ball) on workspace switch.
const IS_MAC = process.platform === "darwin";

async function watchDir(root, manager, dir) {
  if (manager.closed || manager.watchers.has(dir)) return;
  // ponytail: flat cap so a home-dir workspace (79k dirs) can't exhaust max_user_watches; add an ignore list if a real repo outgrows it.
  if (manager.watchers.size >= 5000) return;

  let watcher;
  try {
    watcher = fsSync.watch(dir, { recursive: IS_MAC }, (event, filename) => {
      onWatchEvent(root, manager, dir, event, filename);
    });
  } catch (err) {
    // EACCES / ENOENT / ENOSPC — skip this directory, never throw.
    return;
  }
  // A bare watcher emits 'error' (e.g. when the dir is removed or the limit is
  // hit). Without a handler this becomes an uncaught exception and crashes the
  // main process — exactly the ENOSPC crash we're fixing.
  watcher.on("error", () => {
    try {
      watcher.close();
    } catch {}
    manager.watchers.delete(dir);
  });
  manager.watchers.set(dir, watcher);

  // macOS: the recursive stream already covers every subdirectory.
  if (IS_MAC) return;

  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  if (entries.some((e) => e.name === "pyvenv.cfg")) return;
  for (const entry of entries) {
    if (manager.closed) return;
    if (!entry.isDirectory()) continue;
    if (SKIP_DIRS.has(entry.name)) continue;
    await watchDir(root, manager, path.join(dir, entry.name));
  }
}

function onWatchEvent(root, manager, dir, event, filename) {
  if (!filename) return;
  const fullPath = path.join(dir, filename);
  const relativePath = path.relative(root, fullPath);

  const segments = relativePath.split(path.sep);
  if (segments.some((seg) => SKIP_DIRS.has(seg))) return;

  // A rename may have created a new subdirectory we need to start watching.
  // Only on Linux — macOS's recursive stream already covers new subdirectories,
  // and re-adding one would rebuild the handle storm this fix removes.
  if (!IS_MAC && event === "rename") {
    fs.stat(fullPath)
      .then((stat) => {
        if (stat.isDirectory() && !manager.watchers.has(fullPath)) {
          watchDir(root, manager, fullPath);
        }
      })
      .catch(() => {});
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("watch:changed", {
      directory: root,
      event,
      path: fullPath,
      relativePath,
    });
  }
}

ipcMain.handle("watch:start", async (_event, directory) => {
  if (fileWatchers.has(directory)) return true;
  const manager = { watchers: new Map(), closed: false };
  fileWatchers.set(directory, manager);
  try {
    await watchDir(directory, manager, directory);
    return true;
  } catch (err) {
    console.error("[watch] failed to start:", err);
    return false;
  }
});

ipcMain.handle("watch:stop", async (_event, directory) => {
  const manager = fileWatchers.get(directory);
  if (manager) {
    closeWatcherManager(manager);
    fileWatchers.delete(directory);
  }
  return true;
});

// ---- Window creation --------------------------------------------

function createWindow() {
  lspManager.setMainWindow(null); // will set after creation
  dapManager.setMainWindow(null);
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    minWidth: 450,
    minHeight: 400,

    title: "Bolt",
    frame: false,

    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      // The renderer sets the <webview>'s own preload, but only main knows
      // __dirname; argv survives into the sandboxed preload, an IPC round-trip
      // would land too late to be a prop on the element.
      additionalArguments: [
        "--webview-preload=" + pathToFileURL(path.join(__dirname, "webviewPreload.js")).href,
      ],
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      webviewTag: true,
    },
  });

  // Route window.open (terminal links, anchor target=_blank, etc.) out of the app
  // instead of opening a new Electron window. mailto has no browser window to
  // choose, so it still goes straight to the OS handler.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) routeUrl(url);
    else if (/^mailto:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("context-menu", (_e, { editFlags, isEditable }) => {
    Menu.buildFromTemplate([
      ...(isEditable ? [{ role: "cut", enabled: editFlags.canCut }] : []),
      { role: "copy", enabled: editFlags.canCopy },
      ...(isEditable ? [{ role: "paste", enabled: editFlags.canPaste }] : []),
      { type: "separator" },
      { role: "selectAll" },
      { type: "separator" },
      { label: "Bolt", click: () => mainWindow.webContents.send("bolt:compose") },
    ]).popup({ window: mainWindow });
  });

  // ✅ use the Vite globals exactly like the template
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)
    );
  }

  lspManager.setMainWindow(mainWindow);
  dapManager.setMainWindow(mainWindow);
  mcpServer.setMainWindow(mainWindow);

  // mainWindow.webContents.openDevTools();

  // Clean up processes when window closes (PTYs live in daemon — just disconnect)
  mainWindow.on("closed", () => {
    interactiveProcesses.forEach((child) => {
      child.kill();
    });
    interactiveProcesses.clear();
    daemonClient.disconnect();
    searchProcesses.forEach((proc) => {
      proc.kill();
    });
    searchProcesses.clear();
    fileWatchers.forEach((manager) => closeWatcherManager(manager));
    fileWatchers.clear();
    lspManager.stopAll();
    dapManager.stopAll();
    mainWindow = null;
  });
}

// ---- App lifecycle ----------------------------------------------

ipcMain.handle("app:relaunch", () => {
  app.relaunch();
  app.exit(0);
});

ipcMain.handle("app:quit", () => {
  app.quit();
});

// Only when the window is not the one being looked at -- a lane that stops while the
// panel is on screen is already saying so there.
ipcMain.handle("app:notify", (_event, { title, body }) => {
  if (!Notification.isSupported()) return false;
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) return false;
  new Notification({ title: String(title || "Bolt"), body: String(body || "") }).show();
  return true;
});

// setWindowOpenHandler on the main window doesn't reach <webview> contents, so a
// target=_blank inside an embedded page would open nothing at all. Route those to
// the OS browser instead — an in-app tab has no address bar to escape from.
app.on("web-contents-created", (_event, contents) => {
  if (contents.getType() !== "webview") return;
  const id = contents.id;
  const logs = { console: [], network: [] };
  guestLogs.set(id, logs);
  contents.once("destroyed", () => guestLogs.delete(id));
  contents.on("did-start-navigation", (e) => {
    if (e.isMainFrame && !e.isSameDocument) logs.console.length = logs.network.length = 0;
  });
  try {
    contents.debugger.attach("1.3");
    contents.debugger.sendCommand("Network.enable").catch(() => {});
  } catch (err) {
    console.error("[webview] debugger attach failed:", err.message);
  }
  contents.debugger.on("message", (_e, method, p) => {
    if (method === "Network.requestWillBeSent") {
      if (p.redirectResponse) return;
      pushLog(logs.network, { requestId: p.requestId, method: p.request.method, url: p.request.url, resourceType: p.type });
      return;
    }
    const entry =
      (method === "Network.responseReceived" || method === "Network.loadingFailed") &&
      logs.network.findLast((n) => n.requestId === p.requestId);
    if (!entry) return;
    if (method === "Network.responseReceived") {
      entry.status = p.response.status;
      entry.mimeType = p.response.mimeType;
    } else entry.status = p.errorText;
  });
  contents.on("console-message", (e) => {
    pushLog(logs.console, { level: e.level, message: e.message, source: `${e.sourceId}:${e.lineNumber}` });
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) routeUrl(url);
    else if (/^mailto:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  // A focused guest handles its own keystrokes in its own process, so every app
  // shortcut dies while the page has focus. Main is the only place that sees
  // them. Forwarded without preventDefault — suppressing the guest would break
  // cmd+C out of a PR diff, which is worth more than the odd double-fire.
  contents.on("before-input-event", (_e, input) => {
    if (input.type !== "keyDown" || !(input.control || input.meta)) return;
    // The app owns cmd+w (editor.closeTab). Left through, the default menu's
    // role:'close' fires too and takes the window along with the tab.
    if (input.key.toLowerCase() === "w") _e.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("webview:key", {
        key: input.key,
        code: input.code,
        meta: input.meta,
        control: input.control,
        shift: input.shift,
        alt: input.alt,
      });
    }
  });
});

app.whenReady().then(async () => {
  await mcpServer.start().catch((err) => console.error("[mcp] Failed to start:", err));
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  // Flush renderer state to disk before the OS suspends (sleep/hibernate)
  powerMonitor.on("suspend", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("app:suspend");
    }
  });

  // Notify renderer when waking from sleep so terminals can refresh/respawn
  powerMonitor.on("resume", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("app:resume");
    }
  });
});

app.on("window-all-closed", () => {
  // Clean up all interactive processes (PTYs live in daemon — just disconnect)
  interactiveProcesses.forEach((child) => {
    child.kill();
  });
  interactiveProcesses.clear();
  daemonClient.disconnect();
  searchProcesses.forEach((proc) => {
    proc.kill();
  });
  searchProcesses.clear();
  fileWatchers.forEach((manager) => closeWatcherManager(manager));
  fileWatchers.clear();
  lspManager.stopAll();
  dapManager.stopAll();
  // Not stopped here: on macOS the app outlives its last window, and stopping the MCP
  // server released port 41777 for good -- nothing restarts it on `activate`. The
  // exit/SIGINT/SIGTERM handlers below still clean up on a real quit.
  if (process.platform !== "darwin") app.quit();
});

// Ensure MCP lock file is cleaned up on unexpected exit
process.on("SIGINT", () => { mcpServer.stop(); process.exit(0); });
process.on("SIGTERM", () => { mcpServer.stop(); process.exit(0); });
process.on("exit", () => { mcpServer.stop(); });
