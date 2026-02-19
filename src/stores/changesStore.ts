import { atom } from "jotai";
import { settingsAtom } from "./directoryStore";
import { computeChangeHunks, type ChangeHunk } from "../utils/changeHunks";
import { detectLanguage } from "./editorStore";

export type FileStatus = "M" | "A" | "D" | "R" | "?" | "U";

export type ChangedFile = {
  relativePath: string;
  status: FileStatus;
};

export type FileChangeData = {
  headContent: string;
  currentContent: string;
  hunks: ChangeHunk[];
  language: string;
};

type GitResult = { stdout: string; stderr?: string; code?: number };

export const changedFilesAtom = atom<ChangedFile[]>([]);
export const selectedFileIndexAtom = atom(0);
export const changesLoadingAtom = atom(false);
export const fileChangeDataAtom = atom<FileChangeData | null>(null);

function parseStatus(xy: string): FileStatus {
  // Index (X) and work-tree (Y) status chars
  const x = xy[0];
  const y = xy[1];
  if (x === "?" || y === "?") return "?";
  if (x === "U" || y === "U") return "U";
  if (x === "A" || y === "A") return "A";
  if (x === "D" || y === "D") return "D";
  if (x === "R") return "R";
  return "M";
}

export const loadChangedFilesAtom = atom(null, async (get, set) => {
  const settings = get(settingsAtom);
  const dir = settings.directory;
  if (!dir) return;

  set(changesLoadingAtom, true);
  try {
    const result: GitResult = await window.cli.run("git status --porcelain", [], dir);
    const stdout = result.stdout || "";
    const files: ChangedFile[] = [];

    for (const line of stdout.split("\n")) {
      if (!line || line.length < 4) continue;
      const xy = line.slice(0, 2);
      let path = line.slice(3);
      // Handle renames: "R  old -> new"
      if (path.includes(" -> ")) {
        path = path.split(" -> ")[1];
      }
      files.push({ relativePath: path, status: parseStatus(xy) });
    }

    set(changedFilesAtom, files);

    // Reset selection if out of bounds
    const idx = get(selectedFileIndexAtom);
    if (idx >= files.length) {
      set(selectedFileIndexAtom, Math.max(0, files.length - 1));
    }

    // Auto-load the selected file
    if (files.length > 0) {
      const selectedIdx = get(selectedFileIndexAtom);
      await set(loadFileChangeDataAtom, selectedIdx);
    } else {
      set(fileChangeDataAtom, null);
    }
  } finally {
    set(changesLoadingAtom, false);
  }
});

export const loadFileChangeDataAtom = atom(null, async (get, set, index: number) => {
  const settings = get(settingsAtom);
  const dir = settings.directory;
  const files = get(changedFilesAtom);
  if (!dir || index < 0 || index >= files.length) return;

  const file = files[index];
  const fullPath = dir.endsWith("/") ? dir + file.relativePath : dir + "/" + file.relativePath;
  const language = detectLanguage(fullPath);

  let headContent = "";
  if (file.status !== "?" && file.status !== "A") {
    try {
      const result: GitResult = await window.cli.git(
        ["show", `HEAD:${file.relativePath}`],
        dir
      );
      if (!result.code || result.code === 0) {
        headContent = result.stdout;
      }
    } catch {
      // New file or not in HEAD
    }
  }

  let currentContent = "";
  if (file.status !== "D") {
    try {
      currentContent = await window.file.read(fullPath);
    } catch {
      // File may have been deleted
    }
  }

  const hunks = computeChangeHunks(headContent, currentContent);

  set(fileChangeDataAtom, { headContent, currentContent, hunks, language });
});

export const selectFileAtom = atom(null, async (_get, set, index: number) => {
  set(selectedFileIndexAtom, index);
  await set(loadFileChangeDataAtom, index);
});
