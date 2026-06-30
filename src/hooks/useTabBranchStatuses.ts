import { useCallback, useEffect, useRef, useState } from "react";
import { useAtomValue } from "jotai";
import { getBranchStatus } from "../services/git";
import { gitStatusRefreshTriggerAtom } from "../stores/gitStatusTriggerStore";
import type { BranchStatus } from "../types/app";

/**
 * Per-tab git branch status, keyed by tab path.
 *
 * Inactive tabs point at directories nobody is editing, so this hook
 * deliberately does NOT subscribe them to the 500ms file-watch storm. The cost
 * is bounded to:
 *   • the active tab — refreshed on the shared git refresh trigger (file saves,
 *     commands), so it stays live while editing, at one spawn (same as the
 *     existing status bar already pays);
 *   • newly-opened tabs — fetched once when they appear;
 *   • all tabs — refreshed on window focus / tab switch, covering external
 *     changes that happened while the app was backgrounded.
 */
export const useTabBranchStatuses = (
  paths: string[],
  activePath: string
): Record<string, BranchStatus> => {
  const [statuses, setStatuses] = useState<Record<string, BranchStatus>>({});
  const refreshTrigger = useAtomValue(gitStatusRefreshTriggerAtom);
  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;
  const pathsRef = useRef(paths);
  pathsRef.current = paths;

  const fetchPaths = useCallback(async (targets: string[]) => {
    const unique = Array.from(new Set(targets)).filter(Boolean);
    if (!unique.length) return;
    const results = await Promise.all(
      unique.map(async (p) => [p, await getBranchStatus(p)] as const)
    );
    setStatuses((prev) => {
      const next = { ...prev };
      for (const [p, s] of results) next[p] = s;
      return next;
    });
  }, []);

  // Tab set changed: fetch any path we don't have yet, and drop ones that left.
  const pathsKey = paths.join("|");
  useEffect(() => {
    const missing = paths.filter((p) => !(p in statusesRef.current));
    if (missing.length) void fetchPaths(missing);
    setStatuses((prev) => {
      const allowed = new Set(paths);
      const next: Record<string, BranchStatus> = {};
      let changed = false;
      for (const k of Object.keys(prev)) {
        if (allowed.has(k)) next[k] = prev[k];
        else changed = true;
      }
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathsKey, fetchPaths]);

  // Active tab stays live: refetch it whenever the directory switches or the
  // shared git refresh trigger bumps (file save, command run, etc.).
  useEffect(() => {
    if (activePath) void fetchPaths([activePath]);
  }, [activePath, refreshTrigger, fetchPaths]);

  // Returning to the app may mean inactive worktrees changed underneath us.
  useEffect(() => {
    const refreshAll = () => void fetchPaths(pathsRef.current);
    const onVisibility = () => {
      if (document.visibilityState === "visible") refreshAll();
    };
    window.addEventListener("focus", refreshAll);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", refreshAll);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchPaths]);

  return statuses;
};
