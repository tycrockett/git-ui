// src/watchers.ts

import chokidar, { FSWatcher } from "chokidar";

import path from "path";

import { BrowserWindow, ipcMain } from "electron";

type WatchMap = Map<string, FSWatcher>;

const watchersByWebContents = new Map<number, WatchMap>();

function getWatchMap(webContentsId: number) {
  let m = watchersByWebContents.get(webContentsId);

  if (!m) {
    m = new Map();

    watchersByWebContents.set(webContentsId, m);
  }

  return m;
}

export function registerDirectoryWatchIPC() {
  ipcMain.handle("watch:directory:start", (event, directory: string) => {
    try {
      const wcId = event.sender.id;
      const watchMap = getWatchMap(wcId);

      if (watchMap.has(directory)) {
        return true;
      }

      // Use polling mode to avoid EMFILE (too many open files) errors
      const watcher = chokidar.watch(directory, {
        ignoreInitial: true,
        persistent: true,
        usePolling: true,
        interval: 1000,
        binaryInterval: 1000,
        ignored: [
          /(^|[\/\\])\../,
          /(^|[\/\\])\.git([\/\\]|$)/,
          "**/node_modules/**",
          "**/dist/**",
          "**/build/**",
          "**/.next/**",
          "**/.cache/**",
          "**/coverage/**",
          "**/.vite/**",
          "**/.idea/**",
          "**/.vscode/**",
          "**/*.log",
          "**/*.tmp",
        ],
        awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
      });

      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) {
        return false;
      }

      watcher.on("all", (evt, filePath) => {
        win.webContents.send("watch:directory:changed", {
          directory,
          event: evt,
          path: filePath,
          relativePath: path.relative(directory, filePath),
        });
      });

      watcher.on("error", (error) => {
        // Silently handle errors to avoid spam
        if (error.code !== "EMFILE") {
          console.error("Watcher error:", error);
        }
      });

      watchMap.set(directory, watcher);
      return true;
    } catch (err) {
      console.error("Error starting watch:", err);
      return false;
    }
  });

  ipcMain.handle("watch:directory:stop", async (event, directory: string) => {
    const wcId = event.sender.id;

    const watchMap = getWatchMap(wcId);

    const watcher = watchMap.get(directory);

    if (!watcher) return true;

    watchMap.delete(directory);

    await watcher.close();

    return true;
  });

  ipcMain.on("watch:cleanup", async (event) => {
    const wcId = event.sender.id;

    const watchMap = watchersByWebContents.get(wcId);

    if (!watchMap) return;

    watchersByWebContents.delete(wcId);

    await Promise.all(Array.from(watchMap.values()).map((w) => w.close()));
  });
}
