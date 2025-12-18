import { useEffect } from "react";

export function useDirectoryWatcher(
  directory: string,
  onChange: () => void,
  debounce = 300
) {
  useEffect(() => {
    if (!directory) return;

    let unsub = null;
    let cancelled = false;

    (async () => {
      try {
        await window.directoryWatcher.start(directory);
        if (cancelled) return;

        unsub = window.directoryWatcher.onChange(() => {
          clearTimeout(timeout.current);
          timeout.current = setTimeout(onChange, debounce);
        });
      } catch (e) {
        console.error("watch start failed:", e);
      }
    })();

    return () => {
      cancelled = true;
      unsub?.();
      window.directoryWatcher.stop().catch(() => {});
    };
  }, [directory, onChange, debounce]);
}
