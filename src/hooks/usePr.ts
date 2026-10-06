import { useEffect, useRef, useState } from "react";
import { useAtom, useAtomValue } from "jotai";
import { gitStatusRefreshTriggerAtom, prRefreshTriggerAtom } from "../stores/gitStatusTriggerStore";
import { getPrForBranch, getPrThreads, type PrInfo } from "../services/git/gitUtils";
import { checkCounts, CHECK_POLL_MS } from "../services/git/prStatus";

// The open PR for `branch` in `directory`, or null when there is none.
// Merged and closed PRs are filtered out — a landed PR isn't worth an icon.
// A switch keeps the previous PR on screen until the new fetch lands, so the
<<<<<<< Updated upstream
// icon doesn't blink; `loading` is how a caller knows it's showing the old one,
// and `prDirectory` is the workspace `pr` actually came back for.
=======
// icon doesn't blink; `loading` is how a caller knows it's showing the old one.
>>>>>>> Stashed changes
export const usePr = (
  directory: string,
  branch?: string
): { pr: PrInfo | null; loading: boolean; prDirectory: string } => {
  const [pr, setPr] = useState<PrInfo | null>(null);
  const [prDirectory, setPrDirectory] = useState("");
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const [refreshTrigger] = useAtom(gitStatusRefreshTriggerAtom);
  const prRefreshTrigger = useAtomValue(prRefreshTriggerAtom);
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
      .then(async (found) => {
        const open = found?.state === "OPEN" ? found : null;
        // Second round-trip, and only for the active workspace — useTabPrs needs
        // prBadge, which doesn't read threads, so its fan-out stays one spawn.
        const threads = open ? await getPrThreads(directory, open.number) : [];
        if (wanted.current === key) {
          setPr(open && { ...open, threads });
          setPrDirectory(directory);
        }
      })
      .finally(() => {
        if (fetching.current === key) fetching.current = "";
        if (wanted.current === key) setLoading(false);
      });
  }, [directory, branch, refreshTrigger, prRefreshTrigger, tick]);

  // Poll only while something is actually running, and only here — bumping
  // gitStatusRefreshTriggerAtom would put every git probe in the app on a timer.
  const running = pr ? checkCounts(pr.statusCheckRollup).running : 0;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick((t) => t + 1), CHECK_POLL_MS);
    return () => clearInterval(id);
  }, [running]);

<<<<<<< Updated upstream
  return { pr, loading, prDirectory };
=======
  return { pr, loading };
>>>>>>> Stashed changes
};
