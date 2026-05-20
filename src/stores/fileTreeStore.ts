import { atom, getDefaultStore } from "jotai";

type TreeChild = { name: string; isDirectory: boolean; isIgnored: boolean; isSymlink: boolean };

type TreeNodeState = {
  expanded: boolean;
  children: TreeChild[] | null;
  loading: boolean;
};

type TreeState = Record<string, TreeNodeState>;

export const treeStateAtom = atom<TreeState>({});

// --- Persist expanded paths ---

let treeSaveTimer: ReturnType<typeof setTimeout> | null = null;
let treeReady = false;

export function flushTreeSave() {
  if (treeSaveTimer) clearTimeout(treeSaveTimer);
  treeSaveTimer = null;
  if (!treeReady) return;
  const store = getDefaultStore();
  const state = store.get(treeStateAtom);
  const expandedPaths = Object.entries(state)
    .filter(([, node]) => node.expanded)
    .map(([p]) => p);
  window.store.write("tree-state.json", { expandedPaths });
}

export function debouncedSaveTreeState() {
  if (!treeReady) return;
  if (treeSaveTimer) clearTimeout(treeSaveTimer);
  treeSaveTimer = setTimeout(flushTreeSave, 500);
}

export function initTreeListeners() {
  window.addEventListener("beforeunload", flushTreeSave);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushTreeSave();
  });
}

export const loadTreeStateAtom = atom(null, async (_get, set) => {
  const saved = await window.store.read("tree-state.json");
  if (!saved?.expandedPaths?.length) {
    treeReady = true;
    return;
  }

  const paths: string[] = saved.expandedPaths;
  // Fetch children for each previously-expanded path (this populates the tree)
  for (const p of paths) {
    try {
      await set(fetchChildrenAtom, p);
    } catch {
      // Directory may no longer exist
    }
  }
  treeReady = true;
});

export const fetchChildrenAtom = atom(
  null,
  async (get, set, dirPath: string) => {
    const prev = get(treeStateAtom);
    // Mark loading
    set(treeStateAtom, {
      ...prev,
      [dirPath]: { ...prev[dirPath], expanded: true, loading: true, children: prev[dirPath]?.children ?? null },
    });

    try {
      const entries = await window.file.readdir(dirPath);
      const filtered = entries
        .sort((a, b) => {
          if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
          return a.name.localeCompare(b.name);
        });

      // Render the listing immediately — don't block it on the (slow, git-
      // spawning) gitignore check. The ignored-file styling is folded in below
      // once `git check-ignore` returns. Carry over ignored-state from the
      // cached listing so revisited directories don't flicker color.
      const prevIgnored = new Map(
        (prev[dirPath]?.children ?? []).map((c) => [c.name, c.isIgnored])
      );
      const children: TreeChild[] = filtered.map((e) => ({
        name: e.name,
        isDirectory: e.isDirectory,
        isIgnored: prevIgnored.get(e.name) ?? false,
        isSymlink: e.isSymlink,
      }));

      const current = get(treeStateAtom);
      set(treeStateAtom, {
        ...current,
        [dirPath]: { expanded: true, children, loading: false },
      });

      // Detect gitignored entries asynchronously and patch them in. This is
      // authoritative (sets isIgnored both true and false) and only writes when
      // something actually changed — so a revisit whose carried-over state is
      // already correct produces no re-render (and thus no color flicker).
      if (filtered.length > 0) {
        window.cli
          .git(["check-ignore", ...filtered.map((e) => e.name)], dirPath)
          .then((result) => {
            const ignoredSet = new Set(
              (result?.stdout?.trim() || "")
                .split("\n")
                .map((p) => p.trim())
                .filter(Boolean)
            );
            const latest = get(treeStateAtom);
            const node = latest[dirPath];
            if (!node?.children) return;
            let changed = false;
            const updated = node.children.map((c) => {
              const ig = ignoredSet.has(c.name);
              if (c.isIgnored === ig) return c;
              changed = true;
              return { ...c, isIgnored: ig };
            });
            if (!changed) return;
            set(treeStateAtom, {
              ...latest,
              [dirPath]: { ...node, children: updated },
            });
          })
          .catch(() => {
            // Not a git repo or git unavailable — leave nothing ignored
          });
      }
    } catch {
      const current = get(treeStateAtom);
      set(treeStateAtom, {
        ...current,
        [dirPath]: { expanded: false, children: null, loading: false },
      });
    }
  }
);

export const toggleNodeAtom = atom(null, async (get, set, dirPath: string) => {
  const state = get(treeStateAtom);
  const node = state[dirPath];

  if (node?.expanded) {
    // Collapse
    set(treeStateAtom, {
      ...state,
      [dirPath]: { ...node, expanded: false },
    });
  } else if (node?.children) {
    // Already fetched, just expand
    set(treeStateAtom, {
      ...state,
      [dirPath]: { ...node, expanded: true },
    });
  } else {
    // First expand — fetch children
    await set(fetchChildrenAtom, dirPath);
  }
});

export const refreshExpandedAtom = atom(null, async (get, set) => {
  const state = get(treeStateAtom);
  const expandedPaths = Object.entries(state)
    .filter(([, node]) => node.expanded)
    .map(([p]) => p);

  await Promise.all(expandedPaths.map((p) => set(fetchChildrenAtom, p)));
});

export const refreshNodeAtom = atom(null, async (get, set, dirPath: string) => {
  const state = get(treeStateAtom);
  const node = state[dirPath];
  if (node?.expanded) {
    await set(fetchChildrenAtom, dirPath);
  }
});

export const resetTreeAtom = atom(null, (_get, set) => {
  set(treeStateAtom, {});
});
