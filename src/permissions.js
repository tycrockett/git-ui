import { execFile } from "child_process";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { desktopCapturer, shell, systemPreferences } from "electron";
import { BROWSERS, isInstalled } from "./browserTargets.js";

const FOLDERS = ["Desktop", "Documents", "Downloads"];

const PANE = "x-apple.systempreferences:com.apple.preference.security";
const REVEAL = {
  screen: `${PANE}?Privacy_ScreenCapture`,
  automation: `${PANE}?Privacy_Automation`,
  folder: `${PANE}?Privacy_FilesAndFolders`,
};

const group = (id) =>
  id.startsWith("automation:") ? "automation" : id.startsWith("folder:") ? "folder" : "screen";

// Screen Recording is the only one macOS lets us read for free. For the other two
// the probe *is* the prompt, so they start "unchecked" and stay that way until the
// user asks — opening Settings must never raise a TCC dialog on its own.
export function list() {
  if (process.platform !== "darwin") return [];

  const rows = [
    {
      id: "screen",
      label: "Screen Recording",
      description: "Window previews in the browser picker",
      status: systemPreferences.getMediaAccessStatus("screen"),
      canRequest: true,
    },
  ];

  // Automation is granted per target app, not once — Firefox is left out because
  // it is only ever launched through `open`, never scripted.
  for (const browser of BROWSERS) {
    if (browser.kind === "none" || !isInstalled(browser.app)) continue;
    rows.push({
      id: `automation:${browser.app}`,
      label: `Automate ${browser.app}`,
      description: "List its windows and open a URL in the one you pick",
      status: "unchecked",
      canRequest: true,
    });
  }

  for (const folder of FOLDERS) {
    rows.push({
      id: `folder:${folder}`,
      label: `${folder} folder`,
      description: "Browse and search files there",
      status: "unchecked",
      canRequest: true,
    });
  }

  return rows;
}

function osa(script) {
  // No timeout: a first-time probe blocks in osascript until the person answers
  // the system dialog, and that wait is the whole point of the call.
  return new Promise((resolve) => {
    execFile("osascript", ["-e", script], (err, stdout, stderr) =>
      resolve({ err, out: `${stdout}`.trim(), text: `${stderr || err?.message || ""}` })
    );
  });
}

// `is running` sends no Apple event, so it can neither raise the prompt nor report
// the grant — the probe has to be a real event. A `tell` would also *launch* a
// closed app, so a browser that is not running can only be reported as unknown.
async function probeAutomation(app) {
  const running = await osa(`application ${JSON.stringify(app)} is running`);
  if (running.err || running.out !== "true") return "unknown";
  const probe = await osa(`tell application ${JSON.stringify(app)} to count windows`);
  if (!probe.err) return "granted";
  return probe.text.includes("-1743") ? "denied" : "unknown";
}

async function probeFolder(name) {
  try {
    await fs.readdir(path.join(os.homedir(), name));
    return "granted";
  } catch (err) {
    return err.code === "EPERM" || err.code === "EACCES" ? "denied" : "unknown";
  }
}

export async function request(id) {
  if (process.platform !== "darwin") return "unknown";

  if (id === "screen") {
    // 1x1 rather than 0: a zero size skips the capture entirely, and the capture
    // is what macOS gates — so zero would never raise the prompt.
    try {
      await desktopCapturer.getSources({ types: ["window"], thumbnailSize: { width: 1, height: 1 } });
    } catch {}
    return systemPreferences.getMediaAccessStatus("screen");
  }
  if (id.startsWith("automation:")) return probeAutomation(id.slice("automation:".length));
  if (id.startsWith("folder:")) return probeFolder(id.slice("folder:".length));
  return "unknown";
}

// Once macOS has recorded a denial it never prompts again, so the only route left
// is the System Settings pane itself.
export function reveal(id) {
  return shell.openExternal(REVEAL[group(id)]);
}
