// Self-check for the sidebar panel chips: collectPanelTabs picks every
// non-Monaco tab type that isn't a terminal or a web view, and labels them.
// No test framework.
//
// Run: npx esbuild src/stores/panelChips.check.ts --bundle --platform=node --format=cjs --banner:js='globalThis.window={env:{}};' --outfile=/tmp/panel-check.cjs && node /tmp/panel-check.cjs

import assert from "node:assert";
import { collectPanelTabs, isPanelMode } from "./editorStore";
import type { EditorColumns, Tab } from "./editorStore";

const tab = (mode: string, id: string, filePath = ""): Tab =>
  ({ id, mode, filePath, content: "", language: "plaintext", isDirty: false, diff: null }) as Tab;

const cols = (...tabs: Tab[]): EditorColumns => ({
  groups: [
    { id: "group-0", tabs: tabs.slice(0, 1), activeIndex: 0 },
    { id: "group-1", tabs: tabs.slice(1), activeIndex: 0 },
  ],
  activeGroupId: "group-0",
});

// every panel type is collected, across groups, in tab order
{
  const all = collectPanelTabs(
    cols(
      tab("settings", "settings:code"),
      tab("debug", "debug:panel"),
      tab("changes", "changes:panel"),
      tab("flow", "flow:panel"),
      tab("flows", "flows:panel"),
      tab("buildsdk", "buildsdk:panel"),
      tab("image", "/w/logo.png", "/w/logo.png")
    )
  );
  assert.deepEqual(
    all.map((p) => p.label),
    ["Settings", "Debug", "Changes", "Call Graph", "Flows", "Forge", "logo.png"],
    "collects every panel type, labelled, in order"
  );
  assert.equal(all[6].id, "/w/logo.png", "image chip keys on its path");
}

// the modes that already have chips of their own, and the Monaco ones, are skipped
{
  const none = collectPanelTabs(
    cols(
      tab("file", "/w/a.ts", "/w/a.ts"),
      tab("diff", "diff:/w/a.ts", "/w/a.ts"),
      tab("terminal", "terminal:s1", "/w"),
      tab("web", "web:https://x.dev", "https://x.dev"),
      tab("none", "none")
    )
  );
  assert.deepEqual(none, [], "file/diff/terminal/web/none get no panel chip");
  assert.equal(isPanelMode("terminal"), false, "terminal is not a panel mode");
  assert.equal(isPanelMode("settings"), true, "settings is a panel mode");
}

console.log("panelChips: ok");
