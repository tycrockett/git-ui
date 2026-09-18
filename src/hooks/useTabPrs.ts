import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getPrForBranch, type PrInfo } from "../services/git/gitUtils";
import { checkCounts, CHECK_POLL_MS } from "../services/git/prStatus";
import type { BranchStatus } from "../types/app";

type Entry = { branch: string | null; pr: PrInfo | null };

/**
 * The open PR for every background tab, keyed by tab path.
 *
 * `gh pr view` is a network round-trip, unlike the local spawn behind
 * useTabBranchStatuses, so this is deliberately stingier:
 *   • `activePath` is never fetched here — App already pays for it once via
 *     usePr and hands that result back in as `activePr`, which is cached like
 *     any other path so the chip survives switching away;
 *   • a path with no upstream can't have a PR, so `hasRemote` gates the spawn;
 *   • one fetch per path::branch key at a time, or the focus refresh fires N
 *     concurrent `gh` processes every time you alt-tab back.
 *
 * Refreshed on tab open, on branch change, and on window focus / visibility —
 * never on the 500ms git trigger, which would put every worktree on a timer.
 */
export const useTabPrs = (
  paths: string[],
  activePath: string,
  statuses: Record<string, BranchStatus>,
  activePr?: PrInfo | null
): Record<string, PrInfo> => {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const pathsRef = useRef(paths);
  pathsRef.current = paths;
  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;
  const activeRef = useRef(activePath);
  activeRef.current = activePath;
  const inFlight = useRef(new Set<string>());

  const fetchPaths = useCallback(async (targets: string[]) => {
    const jobs = Array.from(new Set(targets))
      .filter((p) => p && p !== activeRef.current)
      .map((p) => ({ path: p, status: statusesRef.current[p] }))
      .filter((j) => j.status?.hasRemote)
      .map((j) => ({ path: j.path, branch: j.status.branch, key: `${j.path}::${j.status.branch}` }))
      .filter((j) => !inFlight.current.has(j.key));
    if (!jobs.length) return;

    jobs.forEach((j) => inFlight.current.add(j.key));
    const results = await Promise.all(
      jobs.map(async (j) => {
        try {
          const found = await getPrForBranch(j.path);
          // Merged and closed PRs read as "no PR" here, same as usePr.
          return { ...j, pr: found?.state === "OPEN" ? found : null };
        } finally {
          inFlight.current.delete(j.key);
        }
      })
    );

    setEntries((prev) => {
      const next = { ...prev };
      for (const r of results) next[r.path] = { branch: r.branch, pr: r.pr };
      return next;
    });
  }, []);

  // Fetch a tab the first time we see it, and again whenever its branch moves —
  // a PR cached against the branch you just left is worse than no chip at all.
  const pathsKey = paths.join("|");
  const branchKey = paths.map((p) => statuses[p]?.branch ?? "").join("|");
  useEffect(() => {
    const stale = paths.filter((p) => {
      const held = entriesRef.current[p];
      return !held || held.branch !== (statuses[p]?.branch ?? null);
    });
    if (stale.length) void fetchPaths(stale);
    setEntries((prev) => {
      const allowed = new Set(paths);
      const next: Record<string, Entry> = {};
      let changed = false;
      for (const k of Object.keys(prev)) {
        if (allowed.has(k)) next[k] = prev[k];
        else changed = true;
      }
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathsKey, branchKey, activePath, fetchPaths]);

  // The active workspace's own fetch, cached here so leaving the tab doesn't
  // blank its chip until the background refetch lands. `undefined` means usePr
  // has nothing landed for this path yet — only a real result seeds.
  const activeBranch = statuses[activePath]?.branch ?? null;
  useEffect(() => {
    if (activePr === undefined) return;
    setEntries((prev) => {
      const held = prev[activePath];
      if (held && held.branch === activeBranch && held.pr === activePr) return prev;
      return { ...prev, [activePath]: { branch: activeBranch, pr: activePr } };
    });
  }, [activePath, activeBranch, activePr]);

  // A background PR with checks in flight is the one thing that goes stale on
  // its own clock, so those paths — and only those — stay on a timer.
  const runningKey = Object.entries(entries)
    .filter(([, e]) => e.pr && checkCounts(e.pr.statusCheckRollup).running > 0)
    .map(([path]) => path)
    .sort()
    .join("|");
  useEffect(() => {
    if (!runningKey) return;
    const id = setInterval(() => void fetchPaths(runningKey.split("|")), CHECK_POLL_MS);
    return () => clearInterval(id);
  }, [runningKey, fetchPaths]);

  // Coming back to the app is the one moment a background PR is worth re-asking
  // GitHub about — checks finish and reviews land while you're elsewhere.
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

  return useMemo(() => {
    const map: Record<string, PrInfo> = {};
    for (const [path, e] of Object.entries(entries)) if (e.pr) map[path] = e.pr;
    return map;
  }, [entries]);
};
