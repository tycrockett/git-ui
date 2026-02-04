const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const { spawn } = require("child_process");
const started = require("electron-squirrel-startup");
const fs = require("fs/promises");
const fsSync = require("fs");
const DATA_DIR = app.getPath("userData");

// ---- Interactive command management --------------------------------

const interactiveProcesses = new Map();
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

function runCommand(cmd, args = [], relDir) {
  return new Promise((resolve, reject) => {
    const fullCommand = formatCommand(cmd, args);
    const opts = {
      shell: true, // so `ls` resolves via the shell
      env: process.env, // keep PATH intact
    };

    if (relDir) {
      const cwd = resolveDirectory(relDir);
      const exists = fsSync.existsSync(cwd);
      console.log("[cli:run] relDir:", JSON.stringify(relDir));
      console.log(
        "[cli:run] resolved cwd:",
        JSON.stringify(cwd),
        "exists:",
        exists
      );

      if (!exists) {
        return reject(new Error(`Directory does not exist: ${cwd}`));
      }

      opts.cwd = cwd;
    }

    console.log("[cli:run] spawning:", cmd, args, "opts:", opts);

    const child = spawn(cmd, args, opts);

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (data) => {
      stdout += data;
    });

    child.stderr.on("data", (data) => {
      stderr += data;
    });

    child.on("error", (err) => {
      console.error("[cli:run] spawn error:", err);
      reject(createCommandError(fullCommand, null, null, err));
    });

    child.on("close", (code) => {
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

// ---- Window creation --------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 450,
    height: 600,

    title: "GitUI",
    frame: false,

    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // ✅ use the Vite globals exactly like the template
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)
    );
  }

  // mainWindow.webContents.openDevTools();

  // Clean up processes when window closes
  mainWindow.on("closed", () => {
    interactiveProcesses.forEach((child) => {
      child.kill();
    });
    interactiveProcesses.clear();
    mainWindow = null;
  });
}

// ---- App lifecycle ----------------------------------------------

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  // Clean up all interactive processes
  interactiveProcesses.forEach((child) => {
    child.kill();
  });
  interactiveProcesses.clear();
  if (process.platform !== "darwin") app.quit();
});
