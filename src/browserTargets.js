import { execFile } from "child_process";
import fsSync from "fs";
import path from "path";

// Chromium-family browsers share one AppleScript dialect (`active tab of window`);
// Safari needs its own. Firefox exposes no window-level API, so it can only ever
// appear as a new-window target.
// `newKey` is the browser's own letter and never moves, so "new Chrome window" is
// always C no matter how many windows happen to be open. Window rows take what is
// left over, and those necessarily shift as windows come and go.
export const BROWSERS = [
  { app: "Google Chrome", kind: "chromium", newKey: "C" },
  { app: "Brave Browser", kind: "chromium", newKey: "B" },
  { app: "Microsoft Edge", kind: "chromium", newKey: "E" },
  { app: "Vivaldi", kind: "chromium", newKey: "V" },
  { app: "Arc", kind: "chromium", newKey: "R" },
  { app: "Safari", kind: "safari", newKey: "S" },
  { app: "Firefox", kind: "none", newKey: "F" },
];

const WINDOW_KEYS = "ASDFGHJKLQWERTYUIOPZXCVBNM".split("");

// `tab` is a class name inside a `tell application "Google Chrome"` block, so the
// row separator can't be the AppleScript tab constant.
const SEP = "|~|";

function osa(script) {
  return new Promise((resolve, reject) => {
    execFile("osascript", ["-e", script], { timeout: 5000 }, (err, stdout) =>
      err ? reject(err) : resolve(stdout)
    );
  });
}

const quote = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export function isInstalled(appName) {
  return ["/Applications", path.join(process.env.HOME || "", "Applications")].some((dir) =>
    fsSync.existsSync(path.join(dir, `${appName}.app`))
  );
}

async function isRunning(appName) {
  const out = await osa(`application ${quote(appName)} is running`).catch(() => "false");
  return out.trim() === "true";
}

function windowScript(browser) {
  const title = browser.kind === "safari" ? "name of w" : "title of active tab of w";
  return `tell application ${quote(browser.app)}
set out to ""
repeat with w in windows
set out to out & (id of w) & ${quote(SEP)} & (${title}) & linefeed
end repeat
return out
end tell`;
}

// Windows first, then one "new window" row per installed browser. Anything that
// throws (no Automation permission, browser mid-quit) contributes nothing rather
// than failing the whole list.
export async function listTargets() {
  const present = BROWSERS.filter((b) => isInstalled(b.app));
  const windows = [];
  for (const b of present) {
    if (b.kind === "none") continue;
    if (!(await isRunning(b.app))) continue;
    const out = await osa(windowScript(b)).catch(() => "");
    for (const line of out.split("\n")) {
      const i = line.indexOf(SEP);
      if (i < 0) continue;
      const windowId = Number(line.slice(0, i));
      if (!Number.isFinite(windowId)) continue;
      windows.push({
        app: b.app,
        kind: b.kind,
        windowId,
        title: line.slice(i + SEP.length).trim() || "Untitled",
      });
    }
  }
  const reserved = new Set([...present.map((b) => b.newKey), "I", "Y"]);
  const pool = WINDOW_KEYS.filter((k) => !reserved.has(k));

  return [
    ...windows.map((w, i) => ({ ...w, key: pool[i] })).filter((w) => w.key),
    ...present.map((b) => ({
      app: b.app,
      kind: b.kind,
      windowId: null,
      title: "New window",
      key: b.newKey,
    })),
  ];
}

export async function openIn(target, url) {
  const { app: appName, kind, windowId } = target || {};
  if (!appName) throw new Error("no browser target");

  if (windowId == null) {
    if (kind === "safari") {
      await osa(`tell application ${quote(appName)}
make new document with properties {URL:${quote(url)}}
activate
end tell`);
      return;
    }
    await new Promise((resolve, reject) =>
      execFile("/usr/bin/open", ["-na", appName, "--args", "--new-window", url], (err) =>
        err ? reject(err) : resolve()
      )
    );
    return;
  }

  const body =
    kind === "safari"
      ? `tell window id ${windowId} to set current tab to (make new tab with properties {URL:${quote(url)}})`
      : `tell window id ${windowId} to make new tab with properties {URL:${quote(url)}}`;
  await osa(`tell application ${quote(appName)}
${body}
set index of window id ${windowId} to 1
activate
end tell`);
}
