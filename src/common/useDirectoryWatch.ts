import { useEffect, useRef } from "react";

export function useDirectoryWatch(
  directory: string | null | undefined,
  onChange: () => void,
  debounceMs = 250,
  disabled = false,
  fireOnMount = true
) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const directoryRef = useRef(directory);
  directoryRef.current = directory;

  useEffect(() => {
    if (!directory || disabled) return;

    let unsub: null | (() => void) = null;
    let t: any = null;
    let stopped = false;
    const currentDirectory = directory;

    const fire = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        // Double-check directory hasn't changed before firing
        if (!stopped && directoryRef.current === currentDirectory) {
          onChangeRef.current();
        }
      }, debounceMs);
    };

    (async () => {
      try {
        if (!window.watch?.start) return;

        const ok = await window.watch.start(currentDirectory);
        if (!ok || stopped || directoryRef.current !== currentDirectory) {
          if (ok) {
            await window.watch.stop(currentDirectory);
          }
          return;
        }

        if (stopped || directoryRef.current !== currentDirectory) {
          await window.watch.stop(currentDirectory);
          return;
        }

        unsub = window.watch.onChanged((payload) => {
          if (stopped || directoryRef.current !== currentDirectory) return;

          // Normalize paths for comparison
          const normalizedPayloadDir = payload.directory.replace(/\/$/, "");
          const normalizedCurrentDir = currentDirectory.replace(/\/$/, "");

          if (normalizedPayloadDir !== normalizedCurrentDir) {
            return;
          }

          fire();
        });

        // Only fire on initial mount if directory hasn't changed
        // This prevents unnecessary fires when directory changes rapidly
        if (fireOnMount && directoryRef.current === currentDirectory) {
          fire();
        }
      } catch (err) {
        console.error("Failed to start directory watch:", err);
      }
    })();

    return () => {
      stopped = true;
      if (t) {
        clearTimeout(t);
        t = null;
      }
      if (unsub) {
        unsub();
        unsub = null;
      }
      window.watch.stop(currentDirectory).catch(() => {
        // Ignore stop errors
      });
    };
  }, [directory, debounceMs, disabled, fireOnMount]);
}
