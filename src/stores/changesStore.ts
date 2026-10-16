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
  oldPath?: string;       // rename source — a revert must restore it, not just drop the new path
  additions?: number;
  deletions?: number;
};

export type FileChangeData = {
  headContent: string;
  currentContent: string;
  hunks: ChangeHunk[];
  language: string;
  displayMode: "current" | "head";
};

type GitResult = { stdout: string; stderr?: string; code?: number };

function parseNumstat(stdout: string): Map<string, { additions: number; deletions: number }> {
  const map = new Map<string, { additions: number; deletions: number }>();
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    if (parts[0] === "-" || parts[1] === "-") continue; // binary files
    const additions = parseInt(parts[0], 10);
    const deletions = parseInt(parts[1], 10);
    const path = parts.slice(2).join("\t");
    if (!isNaN(additions) && !isNaN(deletions)) {
      map.set(path, { additions, deletions });
    }
  }
  return map;
}

export const changedFilesAtom = atom<ChangedFile[]>([]);
export const selectedFileIndexAtom = atom(0);
export const changesLoadingAtom = atom(false);
export const fileChangeDataAtom = atom<FileChangeData | null>(null);

// null = working tree mode, "hash" = single commit, "base..target" = range diff
export const changesCommitAtom = atom<string | null>(null);

// A view pinned by `changes --commit` / `--since` must survive a refresh; an auto view
// has to re-decide, or committing leaves the working tree list empty.
export const changesPinnedAtom = atom(false);

// The directory changesCommitAtom was resolved against. Worktrees of one repo share
// objects, so a stale range stays valid after a cd and silently lists the old branch.
export const changesDirAtom = atom<string | null>(null);

/** Parse commit ref: returns range {base, target} if ".." present, otherwise null. */
export function parseRange(ref: string): { base: string; target: string } | null {
  const idx = ref.indexOf("..");
  if (idx === -1) return null;
  return { base: ref.slice(0, idx), target: ref.slice(idx + 2) };
}

/** Merge-base of HEAD and the default branch — the commit this branch's work starts from. */
export async function getMergeBase(dir: string): Promise<string | null> {
  for (const base of ["main", "master"]) {
    try {
      const result: GitResult = await window.cli.git(["merge-base", "HEAD", base], dir);
      const hash = result.stdout?.trim();
      if (hash) return hash;
    } catch {
      // Try next base branch
    }
  }
  return null;
}

// Panel width persistence
export const changesPanelWidthsAtom = atom<{ fileList: number; notesHeight: number }>({
  fileList: 200,
  notesHeight: 180,
});

export const loadChangesPanelWidthsAtom = atom(null, async (_get, set) => {
  try {
    const stored = await window.store.read("changes-widths.json");
    if (stored) {
      set(changesPanelWidthsAtom, {
        fileList: typeof stored.fileList === "number" ? stored.fileList : 200,
        notesHeight: typeof stored.notesHeight === "number" ? stored.notesHeight : 180,
      });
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

  // ChangesTab and the file watcher load directly, so the cd lands here first.
  if (get(changesDirAtom) !== dir) await set(resolveChangesModeAtom);

  const commitHash = get(changesCommitAtom);

  set(changesLoadingAtom, true);
  try {
    let files: ChangedFile[];

    if (commitHash) {
      const range = parseRange(commitHash);
      let result: GitResult;

      if (range) {
        // Range mode: show all files changed between base and target
        result = await window.cli.git(
          ["diff", "--name-status", range.base, range.target],
          dir
        );
      } else {
        // Single commit mode: show files changed in the specific commit
        // Use diff against parent; --root handles the initial commit (no parent)
        result = await window.cli.git(
          ["diff-tree", "--root", "--no-commit-id", "--name-status", "-r", commitHash],
          dir
        );
      }

      const stdout = result.stdout || "";
      files = [];
      for (const line of stdout.split("\n")) {
        if (!line.trim()) continue;
        const parts = line.split("\t");
        if (parts.length < 2) continue;
        const status = parts[0][0]; // M, A, D, R, etc.
        let path = parts[parts.length - 1]; // last part is the new path (handles renames)
        files.push({
          relativePath: path,
          oldPath: status === "R" && parts.length >= 3 ? parts[1] : undefined,
          stagedStatus: status,
          unstagedStatus: " ",
          isStaged: true,
          isUnstaged: false,
        });
      }

      // Fetch numstat for line change counts
      let numstatResult: GitResult;
      if (range) {
        numstatResult = await window.cli.git(
          ["diff", "--numstat", range.base, range.target],
          dir
        );
      } else {
        numstatResult = await window.cli.git(
          ["diff-tree", "--root", "--no-commit-id", "--numstat", "-r", commitHash],
          dir
        );
      }
      const numstatMap = parseNumstat(numstatResult.stdout || "");
      for (const file of files) {
        const stats = numstatMap.get(file.relativePath);
        if (stats) {
          file.additions = stats.additions;
          file.deletions = stats.deletions;
        }
      }
    } else {
      // Working tree mode
      const result: GitResult = await window.cli.git(["status", "--porcelain"], dir);
      const stdout = result.stdout || "";
      files = [];
      for (const line of stdout.split("\n")) {
        if (!line || line.length < 4) continue;
        const x = line[0]; // staged status
        const y = line[1]; // unstaged status
        let path = line.slice(3);
        let oldPath: string | undefined;
        // Handle renames: "R  old -> new"
        if (path.includes(" -> ")) {
          const [from, to] = path.split(" -> ");
          oldPath = from;
          path = to;
        }
        files.push({
          relativePath: path,
          oldPath,
          stagedStatus: x,
          unstagedStatus: y,
          isStaged: x !== " " && x !== "?",
          isUnstaged: y !== " ",
        });
      }

      // Fetch numstat for line change counts
      try {
        const numstatResult: GitResult = await window.cli.git(["diff", "HEAD", "--numstat"], dir);
        const numstatMap = parseNumstat(numstatResult.stdout || "");
        for (const file of files) {
          const stats = numstatMap.get(file.relativePath);
          if (stats) {
            file.additions = stats.additions;
            file.deletions = stats.deletions;
          }
        }
      } catch {
        // numstat may fail if no HEAD (initial commit)
      }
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
  } catch {
    // A bad ref throws; leaving the rows up would keep the old repo on screen.
    set(changedFilesAtom, []);
    set(fileChangeDataAtom, null);
  } finally {
    set(changesLoadingAtom, false);
  }
});

export const resolveChangesModeAtom = atom(null, async (get, set) => {
  const settings = get(settingsAtom);
  const dir = settings.directory;
  if (!dir) return;

  // A pin belongs to the repo it was typed in, so a cd drops it and re-decides.
  const moved = get(changesDirAtom) !== dir;
  if (moved) set(changesPinnedAtom, false);
  else if (get(changesPinnedAtom)) return;
  set(changesDirAtom, dir);

  const status: GitResult = await window.cli.git(["status", "--porcelain"], dir);
  if ((status.stdout || "").trim()) {
    set(changesCommitAtom, null);
    return;
  }

  const base = await getMergeBase(dir);
  set(changesCommitAtom, base ? `${base}..HEAD` : "HEAD");
});

export const refreshChangesAtom = atom(null, async (_get, set) => {
  await set(resolveChangesModeAtom);
  await set(loadChangedFilesAtom);
});

export type RecentCommit = { hash: string; subject: string };

export async function loadRecentCommits(dir: string): Promise<RecentCommit[]> {
  const result: GitResult = await window.cli.git(["log", "-n", "30", "--format=%H%x09%s"], dir);
  return (result.stdout || "")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf("\t");
      return { hash: line.slice(0, tab), subject: line.slice(tab + 1) };
    });
}

// null hands the mode back to resolveChangesModeAtom.
export const pickCommitAtom = atom(null, async (_get, set, hash: string | null) => {
  if (hash) {
    set(changesPinnedAtom, true);
    set(changesCommitAtom, hash);
    return;
  }
  set(changesPinnedAtom, false);
  await set(refreshChangesAtom);
});

export const loadFileChangeDataAtom = atom(null, async (get, set, index: number) => {
  const settings = get(settingsAtom);
  const dir = settings.directory;
  const files = get(changedFilesAtom);
  if (!dir || index < 0 || index >= files.length) return;

  const file = files[index];
  const fullPath = dir.endsWith("/") ? dir + file.relativePath : dir + "/" + file.relativePath;
  const language = detectLanguage(fullPath);
  const commitHash = get(changesCommitAtom);

  if (commitHash) {
    const range = parseRange(commitHash);
    const baseRef = range ? range.base : `${commitHash}^`;
    const targetRef = range ? range.target : commitHash;

    const isAdded = file.stagedStatus === "A";
    const isDeleted = file.stagedStatus === "D";

    let headContent = "";
    if (!isAdded) {
      try {
        const result: GitResult = await window.cli.git(
          ["show", `${baseRef}:${file.relativePath}`],
          dir
        );
        if (!result.code || result.code === 0) {
          headContent = result.stdout;
        }
      } catch {
        // File didn't exist in base
      }
    }

    let currentContent = "";
    if (!isDeleted) {
      try {
        const result: GitResult = await window.cli.git(
          ["show", `${targetRef}:${file.relativePath}`],
          dir
        );
        if (!result.code || result.code === 0) {
          currentContent = result.stdout;
        }
      } catch {
        // File doesn't exist in target
      }
    }

    const displayMode: "current" | "head" = isDeleted ? "head" : "current";
    const hunks = computeChangeHunks(headContent, currentContent);
    set(fileChangeDataAtom, { headContent, currentContent, hunks, language, displayMode });
  } else {
    // Working tree mode
    const isNewFile =
      (file.stagedStatus === "?" && file.unstagedStatus === "?") ||
      (file.stagedStatus === "A");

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

    const displayMode: "current" | "head" = isDeleted ? "head" : "current";
    const hunks = computeChangeHunks(headContent, currentContent);
    set(fileChangeDataAtom, { headContent, currentContent, hunks, language, displayMode });
  }
});

export const selectFileAtom = atom(null, async (_get, set, index: number) => {
  set(selectedFileIndexAtom, index);
  await set(loadFileChangeDataAtom, index);
});

// Predicted porcelain after `git add` / `git reset HEAD`, so the row can move
// on click instead of after four git round trips. loadChangedFiles reconciles.
export function stagedShape(file: ChangedFile): ChangedFile {
  const carried =
    file.stagedStatus !== " " && file.stagedStatus !== "?"
      ? file.stagedStatus
      : file.unstagedStatus === "?"
        ? "A"
        : file.unstagedStatus;
  return { ...file, stagedStatus: carried, unstagedStatus: " ", isStaged: true, isUnstaged: false };
}

export function unstagedShape(file: ChangedFile): ChangedFile {
  // "A" means the index holds a file HEAD never had — reset returns it to untracked.
  if (file.stagedStatus === "A") {
    return { ...file, stagedStatus: "?", unstagedStatus: "?", isStaged: false, isUnstaged: true };
  }
  const carried = file.unstagedStatus !== " " ? file.unstagedStatus : file.stagedStatus;
  return { ...file, stagedStatus: " ", unstagedStatus: carried, isStaged: false, isUnstaged: true };
}

// A rename must restore its source too, or reverting only the new path deletes the file.
export function revertPaths(file: ChangedFile): string[] {
  return file.oldPath ? [file.relativePath, file.oldPath] : [file.relativePath];
}

async function existsAtRef(dir: string, ref: string, path: string): Promise<boolean> {
  try {
    const result: GitResult = await window.cli.git(["cat-file", "-e", `${ref}:${path}`], dir);
    return !result.code || result.code === 0;
  } catch {
    return false;
  }
}

// Staging action atoms
export const stageFileAtom = atom(null, async (get, set, index: number) => {
  const settings = get(settingsAtom);
  const dir = settings.directory;
  const files = get(changedFilesAtom);
  if (!dir || index < 0 || index >= files.length) return;

  const file = files[index];
  set(changedFilesAtom, files.map((f, i) => (i === index ? stagedShape(f) : f)));
  await window.cli.git(["add", "--", file.relativePath], dir);
  await set(loadChangedFilesAtom);
});

export const unstageFileAtom = atom(null, async (get, set, index: number) => {
  const settings = get(settingsAtom);
  const dir = settings.directory;
  const files = get(changedFilesAtom);
  if (!dir || index < 0 || index >= files.length) return;

  const file = files[index];
  set(changedFilesAtom, files.map((f, i) => (i === index ? unstagedShape(f) : f)));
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

export const revertFileToBaseAtom = atom(
  null,
  async (get, set, { index, base }: { index: number; base: string }) => {
    const settings = get(settingsAtom);
    const dir = settings.directory;
    const files = get(changedFilesAtom);
    if (!dir || index < 0 || index >= files.length) return;

    for (const path of revertPaths(files[index])) {
      const fullPath = dir.endsWith("/") ? dir + path : dir + "/" + path;
      if (await existsAtRef(dir, base, path)) {
        await window.cli.git(["checkout", base, "--", path], dir);
      } else {
        try {
          await window.cli.git(["rm", "-f", "--ignore-unmatch", "--", path], dir);
        } catch {
          // Untracked — the filesystem delete below is the whole job.
        }
        await window.file.delete(fullPath);
      }
    }
    await set(loadChangedFilesAtom);
  }
);
