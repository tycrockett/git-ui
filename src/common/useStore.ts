import { useEffect, useState, useCallback } from "react";

export function useStore(path, defaultValue) {
  const [value, setValue] = useState(defaultValue);

  // Load on mount
  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const raw = await window.api.readFile(path);
        if (!cancelled && raw) {
          setValue(JSON.parse(raw));
        }
      } catch {
        /* ignore missing or corrupted file */
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [path]);

  // Persist whenever value changes
  const updateValue = useCallback(
    async (next) => {
      setValue(next);
      const serialized = JSON.stringify(next);
      await window.api.writeFile(path, serialized);
    },
    [path]
  );

  return [value, updateValue];
}
