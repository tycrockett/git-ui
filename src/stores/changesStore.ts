import { atom } from "jotai";
import { settingsAtom } from "./directoryStore";
import { computeChangeHunks, type ChangeHunk } from "../utils/changeHunks";
import { detectLanguage } from "./editorStore";

export type ChangedFile = {
  relativePath: string;
  stagedStatus: string;   // X column from porcelain
  unstagedStatus: string; // Y column from porcelain
  isStaged: boolean;      // X not " " and not "?"
  isUnstaged: boolean;    // Y not " ", or untracked "??"
};

export type FileChangeData = {
  headContent: string;
  currentContent: string;
  hunks: ChangeHunk[];
  language: string;
  displayMode: "current" | "head";
};

type GitResult = { stdout: string; stderr?: string; code?: number };

export const changedFilesAtom = atom<ChangedFile[]>([]);
export const selectedFileIndexAtom = atom(0);
export const changesLoadingAtom = atom(false);
export const fileChangeDataAtom = atom<FileChangeData | null>(null);

// Panel width persistence
export const changesPanelWidthsAtom = atom<{ fileList: number; bubbles: number }>({
  fileList: 200,
  bubbles: 280,
});

export const loadChangesPanelWidthsAtom = atom(null, async (_get, set) => {
  try {
    const stored = await window.store.read("changes-widths.json");
    if (stored && typeof stored.fileList === "number" && typeof stored.bubbles === "number") {
      set(changesPanelWidthsAtom, { fileList: stored.fileList, bubbles: stored.bubbles });
    }
  } catch {
    // Use defaults
  }
});

export const saveChangesPanelWidthsAtom = atom(
  null,
  async (get, _set) => {
    const widths = get(changesPanelWidthsAtom);
    await window.store.write("changes-widths.json", widths);
  }
);

export const loadChangedFilesAtom = atom(null, async (get, set) => {
  const settings = get(settingsAtom);
  const dir = settings.directory;
  if (!dir) return;

  set(changesLoadingAtom, true);
  try {
    const result: GitResult = await window.cli.git(["status", "--porcelain"], dir);
    const stdout = result.stdout || "";
    const files: ChangedFile[] = [];

    for (const line of stdout.split("\n")) {
      if (!line || line.length < 4) continue;
      const x = line[0]; // staged status
      const y = line[1]; // unstaged status
      let path = line.slice(3);
      // Handle renames: "R  old -> new"
      if (path.includes(" -> ")) {
        path = path.split(" -> ")[1];
      }
      files.push({
        relativePath: path,
        stagedStatus: x,
        unstagedStatus: y,
        isStaged: x !== " " && x !== "?",
        isUnstaged: y !== " ",
      });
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

  // Determine if file is new/untracked (not in HEAD)
  const isNewFile =
    (file.stagedStatus === "?" && file.unstagedStatus === "?") || // untracked
    (file.stagedStatus === "A"); // staged as new

  let headContent = "";
  if (!isNewFile) {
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

  const isDeleted =
    file.stagedStatus === "D" || file.unstagedStatus === "D";

  let currentContent = "";
  if (!isDeleted) {
    try {
      currentContent = await window.file.read(fullPath);
    } catch {
      // File may have been deleted
    }
  }

  // displayMode: "current" shows working copy in editor (additions/modifications visible),
  // "head" only for deleted files (show HEAD content with all-red decorations)
  const displayMode: "current" | "head" = isDeleted ? "head" : "current";

  const hunks = computeChangeHunks(headContent, currentContent);

  set(fileChangeDataAtom, { headContent, currentContent, hunks, language, displayMode });
});

export const selectFileAtom = atom(null, async (_get, set, index: number) => {
  set(selectedFileIndexAtom, index);
  await set(loadFileChangeDataAtom, index);
});

// Staging action atoms
export const stageFileAtom = atom(null, async (get, set, index: number) => {
  const settings = get(settingsAtom);
  const dir = settings.directory;
  const files = get(changedFilesAtom);
  if (!dir || index < 0 || index >= files.length) return;

  const file = files[index];
  await window.cli.git(["add", "--", file.relativePath], dir);
  await set(loadChangedFilesAtom);
});

export const unstageFileAtom = atom(null, async (get, set, index: number) => {
  const settings = get(settingsAtom);
  const dir = settings.directory;
  const files = get(changedFilesAtom);
  if (!dir || index < 0 || index >= files.length) return;

  const file = files[index];
  await window.cli.git(["reset", "HEAD", "--", file.relativePath], dir);
  await set(loadChangedFilesAtom);
});

export const discardFileAtom = atom(null, async (get, set, index: number) => {
  const settings = get(settingsAtom);
  const dir = settings.directory;
  const files = get(changedFilesAtom);
  if (!dir || index < 0 || index >= files.length) return;

  const file = files[index];
  if (file.stagedStatus === "?" && file.unstagedStatus === "?") {
    // Untracked file — remove it
    await window.cli.git(["clean", "-f", "--", file.relativePath], dir);
  } else {
    await window.cli.git(["checkout", "--", file.relativePath], dir);
  }
  await set(loadChangedFilesAtom);
});
