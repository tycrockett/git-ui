import { useEffect, useRef } from "react";

export function useDirectoryWatch(
  directory: string | null | undefined,
  onChange: () => void,
  debounceMs = 250,
  disabled = false
) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!directory || disabled) return;

    let unsub: null | (() => void) = null;
    let t: any = null;
    let stopped = false;
    const currentDirectory = directory;

    const fire = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        if (!stopped) {
          onChangeRef.current();
        }
      }, debounceMs);
    };

    (async () => {
      try {
        if (!window.watch?.start) return;

        const ok = await window.watch.start(currentDirectory);
        if (!ok || stopped) {
          if (ok) {
            await window.watch.stop(currentDirectory);
          }
          return;
        }

        if (stopped) {
          await window.watch.stop(currentDirectory);
          return;
        }

        unsub = window.watch.onChanged((payload) => {
          if (stopped) return;

          // Normalize paths for comparison
          const normalizedPayloadDir = payload.directory.replace(/\/$/, "");
          const normalizedCurrentDir = currentDirectory.replace(/\/$/, "");

          if (normalizedPayloadDir !== normalizedCurrentDir) {
            return;
          }

          fire();
        });

        // Call onChange on initial mount
        fire();
      } catch (err) {
        console.error("Failed to start directory watch:", err);
      }
    })();

    return () => {
      stopped = true;
      if (t) clearTimeout(t);
      unsub?.();
      window.watch.stop(currentDirectory).catch(() => {
        // Ignore stop errors
      });
    };
  }, [directory, debounceMs, disabled]);
}
