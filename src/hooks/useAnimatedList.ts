import { useEffect, useRef, useState } from "react";

export type ListPhase = "enter" | "shown" | "exit";

export interface AnimatedEntry<T> {
  item: T;
  phase: ListPhase;
}

// Keeps removed items mounted through their exit transition. Live entries follow
// `source` order; an exiting entry stays right after the entry it followed.
export function useAnimatedList<T extends { id: string }>(
  source: T[],
  duration = 200
) {
  // Seed as "shown" so nothing animates on first mount (panel switch, app resume).
  const [entries, setEntries] = useState<AnimatedEntry<T>[]>(() =>
    source.map((item) => ({ item, phase: "shown" }))
  );
  const [animating, setAnimating] = useState(false);
  const mounted = useRef(false);

  // Keyed on the id signature, not the array ref, so status-poll re-renders don't refire.
  const sig = source.map((s) => s.id).join("|");
  useEffect(() => {
    setEntries((prev) => {
      const incoming = new Set(source.map((s) => s.id));
      const before = new Map(prev.map((e) => [e.item.id, e]));
      // Exiting entries keyed by the last surviving entry above them (null = top).
      const exitsAfter = new Map<string | null, AnimatedEntry<T>[]>();
      let anchor: string | null = null;
      for (const e of prev) {
        if (incoming.has(e.item.id)) {
          anchor = e.item.id;
          continue;
        }
        const exiting: AnimatedEntry<T> = { item: e.item, phase: "exit" };
        exitsAfter.set(anchor, [...(exitsAfter.get(anchor) ?? []), exiting]);
      }
      const next: AnimatedEntry<T>[] = [...(exitsAfter.get(null) ?? [])];
      for (const s of source) {
        const old = before.get(s.id);
        next.push({ item: s, phase: !old || old.phase === "exit" ? "enter" : old.phase });
        next.push(...(exitsAfter.get(s.id) ?? []));
      }
      return next;
    });
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    setAnimating(true);
    const id = setTimeout(() => setAnimating(false), duration + 50);
    return () => clearTimeout(id);
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!entries.some((e) => e.phase === "enter")) return;
    const id = requestAnimationFrame(() =>
      setEntries((prev) =>
        prev.map((e) => (e.phase === "enter" ? { ...e, phase: "shown" } : e))
      )
    );
    return () => cancelAnimationFrame(id);
  }, [entries]);

  // A row that exits before it ever opened goes 0fr→0fr and fires no transitionend.
  useEffect(() => {
    if (!entries.some((e) => e.phase === "exit")) return;
    const id = setTimeout(
      () => setEntries((prev) => prev.filter((e) => e.phase !== "exit")),
      duration + 100
    );
    return () => clearTimeout(id);
  }, [entries]);

  const remove = (id: string) =>
    setEntries((prev) => prev.filter((e) => e.item.id !== id));

  const hasLive = entries.some((e) => e.phase !== "exit");

  return { entries, animating, hasLive, remove };
}
