const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const { spawn } = require("child_process");
const started = require("electron-squirrel-startup");

if (started) {
  app.quit();
}

// ---- CLI runner -------------------------------------------------

// main / backend
const fs = require("fs");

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
      const exists = fs.existsSync(cwd);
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
        reject(new Error(stderr || `Exited with code ${code}`));
      }
    });
  });
}

// ---- IPC handlers -----------------------------------------------

ipcMain.handle("cli:run", async (_event, { cmd, args, cwd }) => {
  return runCommand(cmd, args, cwd);
});

ipcMain.handle("cli:git", async (_event, { args, cwd }) => {
  return runCommand("git", args, cwd);
});

ipcMain.handle("cli:node", async (_event, { args, cwd }) => {
  return runCommand("node", args, cwd);
});

ipcMain.handle("read-file", async (_, filePath) => {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return null;
  }
});

ipcMain.handle("write-file", async (_, { filePath, contents }) => {
  await fs.writeFile(filePath, contents, "utf8");
  return true;
});

// ---- Window creation --------------------------------------------

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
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
