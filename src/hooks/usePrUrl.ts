import { useEffect, useRef, useState } from "react";
import { useAtom } from "jotai";
import { gitStatusRefreshTriggerAtom } from "../stores/gitStatusTriggerStore";

// The PR URL for `branch` in `directory`, or null when there is none (or no `gh`).
// git alone can't resolve branch -> PR, so this shells out the same way
// branchCommand's `branch -o` does.
export const usePrUrl = (directory: string, branch?: string): string | null => {
  const [url, setUrl] = useState<string | null>(null);
  const [refreshTrigger] = useAtom(gitStatusRefreshTriggerAtom);
  const inFlight = useRef(false);

  // The trigger fires on every save and fs change, so an outstanding fetch
  // swallows the burst rather than stacking `gh` spawns.
  useEffect(() => {
    if (!directory || !branch) {
      setUrl(null);
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    let cancelled = false;
    window.cli
      .run("gh", ["pr", "view", "--json", "url", "--jq", ".url"], directory)
      .then((res: { stdout?: string }) => {
        if (!cancelled) setUrl((res.stdout || "").trim() || null);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      })
      .finally(() => {
        inFlight.current = false;
      });
    return () => {
      cancelled = true;
    };
  }, [directory, branch, refreshTrigger]);

  // Drop a stale PR immediately on switch; a plain refresh keeps the old value
  // visible while refetching so the icon doesn't blink.
  useEffect(() => {
    setUrl(null);
  }, [directory, branch]);

  return url;
};
