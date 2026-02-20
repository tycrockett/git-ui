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

    const loadStart = Date.now();

    try {
      const entries = await window.file.readdir(dirPath);
      const filtered = entries
        .sort((a, b) => {
          if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
          return a.name.localeCompare(b.name);
        });

      // Detect gitignored entries
      let ignoredSet = new Set<string>();
      if (filtered.length > 0) {
        try {
          const result = await window.cli.git(
            ["check-ignore", ...filtered.map((e) => e.name)],
            dirPath
          );
          if (result.stdout.trim()) {
            ignoredSet = new Set(
              result.stdout.trim().split("\n").map((p) => p.trim())
            );
          }
        } catch {
          // Not a git repo or git not available — no ignored files
        }
      }

      const children: TreeChild[] = filtered.map((e) => ({
        name: e.name,
        isDirectory: e.isDirectory,
        isIgnored: ignoredSet.has(e.name),
        isSymlink: e.isSymlink,
      }));

      // Ensure loading spinner shows for at least 300ms to prevent flicker
      const elapsed = Date.now() - loadStart;
      if (elapsed < 300) await new Promise((r) => setTimeout(r, 300 - elapsed));

      const current = get(treeStateAtom);
      set(treeStateAtom, {
        ...current,
        [dirPath]: { expanded: true, children, loading: false },
      });
    } catch {
      const elapsed = Date.now() - loadStart;
      if (elapsed < 300) await new Promise((r) => setTimeout(r, 300 - elapsed));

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
