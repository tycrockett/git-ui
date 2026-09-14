import { useEffect, useRef, useState } from "react";
import { useAtom } from "jotai";
import { gitStatusRefreshTriggerAtom } from "../stores/gitStatusTriggerStore";
import { getPrForBranch, type PrInfo } from "../services/git/gitUtils";
import { checkCounts } from "../services/git/prStatus";

const CHECK_POLL_MS = 15000;

// The open PR for `branch` in `directory`, or null when there is none.
// Merged and closed PRs are filtered out — a landed PR isn't worth an icon.
export const usePr = (
  directory: string,
  branch?: string
): { pr: PrInfo | null; loading: boolean } => {
  const [pr, setPr] = useState<PrInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const [refreshTrigger] = useAtom(gitStatusRefreshTriggerAtom);
  const wanted = useRef("");
  const fetching = useRef("");

  // Results are matched against the key that's current when they land, not
  // discarded on cleanup — StrictMode runs this effect twice and only the
  // first pass actually spawns.
  useEffect(() => {
    const key = `${directory}::${branch || ""}`;
    wanted.current = key;
    if (!directory || !branch) {
      setPr(null);
      return;
    }
    // The trigger fires on every save and fs change, so an outstanding fetch
    // for this same branch swallows the burst rather than stacking `gh` spawns.
    if (fetching.current === key) return;
    fetching.current = key;
    setLoading(true);
    getPrForBranch(directory)
      .then((found) => {
        if (wanted.current === key) setPr(found?.state === "OPEN" ? found : null);
      })
      .finally(() => {
        if (fetching.current === key) fetching.current = "";
        if (wanted.current === key) setLoading(false);
      });
  }, [directory, branch, refreshTrigger, tick]);

  // Checks finish on GitHub's clock, which nothing local observes. Poll only
  // while something is actually running, and only this hook — bumping
  // gitStatusRefreshTriggerAtom would put every git probe in the app on a timer.
  const running = pr ? checkCounts(pr.statusCheckRollup).running : 0;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick((t) => t + 1), CHECK_POLL_MS);
    return () => clearInterval(id);
  }, [running]);

  // Drop a stale PR immediately on switch; a plain refresh keeps the old value
  // visible while refetching so the icon doesn't blink.
  useEffect(() => {
    setPr(null);
  }, [directory, branch]);

  return { pr, loading };
};
