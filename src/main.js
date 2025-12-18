const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const { spawn } = require("child_process");
const started = require("electron-squirrel-startup");
const fs = require("fs/promises");
const fsSync = require("fs");
import { registerDirectoryWatchIPC } from "./watchers";

const DATA_DIR = app.getPath("userData");

if (started) {
  app.quit();
}

// ---- CLI runner -------------------------------------------------

const home = process.env.HOME; // trustworthy here

function resolveDirectory(relPath) {
  return path.resolve(home, relPath);
}

function runCommand(cmd, args = [], relDir) {
  return new Promise((resolve, reject) => {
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
        return reject(new Error(`cwd does not exist: ${cwd}`));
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
      reject(err);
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
            stderr: errorMessage,
            code,
            notGitRepo: true,
          });
        } else {
          reject(new Error(errorMessage));
        }
      }
    });
  });
}

// ---- IPC handlers -----------------------------------------------

ipcMain.handle("cli:run", async (_event, { cmd, args, cwd }) => {
  try {
    return await runCommand(cmd, args, cwd);
  } catch (err) {
    // Handle "not a git repository" errors gracefully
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
});

ipcMain.handle("cli:git", async (_event, { args, cwd }) => {
  try {
    return await runCommand("git", args, cwd);
  } catch (err) {
    // Handle "not a git repository" errors gracefully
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
});

ipcMain.handle("cli:node", async (_event, { args, cwd }) => {
  return runCommand("node", args, cwd);
});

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

registerDirectoryWatchIPC();

// ---- Window creation --------------------------------------------

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 500,
    height: 350,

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

  mainWindow.webContents.openDevTools();
}

// ---- App lifecycle ----------------------------------------------

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
