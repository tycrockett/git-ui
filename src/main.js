const { app, BrowserWindow, ipcMain, screen } = require("electron");
const path = require("path");
const { spawn } = require("child_process");
const started = require("electron-squirrel-startup");
const fs = require("fs/promises");
const fsSync = require("fs");
const DATA_DIR = app.getPath("userData");

// ---- Drawer state -----------------------------------------------
let isDrawerVisible = false;
let isAnimating = false;
let mousePollingInterval = null;
const DRAWER_WIDTH = 450;
const DRAWER_HEIGHT = 600;
const EDGE_TRIGGER_ZONE = 5; // pixels from right edge to trigger
const ANIMATION_DURATION = 80; // ms
const ANIMATION_STEPS = 20;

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
      mainWindow.webContents.send("cli:interactive:output", {
        sessionId,
        data: `Error: ${err.message}\n`,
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

// ---- Drawer IPC handlers ----------------------------------------

ipcMain.handle("drawer:show", () => {
  animateDrawer(true);
});

ipcMain.handle("drawer:hide", () => {
  animateDrawer(false);
});

ipcMain.handle("drawer:toggle", () => {
  animateDrawer(!isDrawerVisible);
});

ipcMain.handle("drawer:isVisible", () => {
  return isDrawerVisible;
});

// ---- Window creation --------------------------------------------

function getDrawerPosition(visible) {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

  const x = visible
    ? screenWidth - DRAWER_WIDTH  // Visible: drawer fully on screen
    : screenWidth;                 // Hidden: drawer off-screen to the right

  const y = 0;
  // Math.round((screenHeight - DRAWER_HEIGHT) / 2); // Vertically centered

  return { x, y, screenHeight };
}

function animateDrawer(show) {
  if (isAnimating || !mainWindow) return;
  if (show === isDrawerVisible) return;

  isAnimating = true;

  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenWidth } = primaryDisplay.workAreaSize;

  const startX = show ? screenWidth : screenWidth - DRAWER_WIDTH;
  const endX = show ? screenWidth - DRAWER_WIDTH : screenWidth;
  const stepSize = (endX - startX) / ANIMATION_STEPS;
  const stepDuration = ANIMATION_DURATION / ANIMATION_STEPS;

  let currentStep = 0;

  const animate = () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      isAnimating = false;
      return;
    }

    currentStep++;
    const newX = Math.round(startX + (stepSize * currentStep));
    const [, currentY] = mainWindow.getPosition();

    mainWindow.setPosition(newX, currentY, false);

    if (currentStep < ANIMATION_STEPS) {
      setTimeout(animate, stepDuration);
    } else {
      isAnimating = false;
      isDrawerVisible = show;

      // Notify renderer of visibility change
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("drawer:visibility-changed", isDrawerVisible);
      }
    }
  };

  animate();
}

function startMouseTracking() {
  if (mousePollingInterval) return;

  mousePollingInterval = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || isAnimating) return;

    const mousePos = screen.getCursorScreenPoint();
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth } = primaryDisplay.workAreaSize;

    const isNearRightEdge = mousePos.x >= screenWidth - EDGE_TRIGGER_ZONE;

    // Check if mouse is within the window bounds when drawer is visible
    if (isDrawerVisible) {
      const [winX, winY] = mainWindow.getPosition();
      const [winWidth, winHeight] = mainWindow.getSize();

      const isInsideWindow =
        mousePos.x >= winX &&
        mousePos.x <= winX + winWidth &&
        mousePos.y >= winY &&
        mousePos.y <= winY + winHeight;

      // Hide drawer if mouse is not near edge and not inside window
      if (!isNearRightEdge && !isInsideWindow) {
        animateDrawer(false);
      }
    } else {
      // Show drawer if mouse is near right edge
      if (isNearRightEdge) {
        animateDrawer(true);
      }
    }
  }, 50); // Poll every 50ms
}

function stopMouseTracking() {
  if (mousePollingInterval) {
    clearInterval(mousePollingInterval);
    mousePollingInterval = null;
  }
}

function createWindow() {
  const { x, y, screenHeight } = getDrawerPosition(false); // Start hidden

  mainWindow = new BrowserWindow({
    width: DRAWER_WIDTH,
    height: screenHeight,
    x: x,
    y: y,

    title: "GitUI",
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: false,
    movable: false,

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

  // Start mouse tracking for drawer behavior
  startMouseTracking();

  // Clean up processes when window closes
  mainWindow.on("closed", () => {
    stopMouseTracking();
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
