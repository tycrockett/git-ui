import { useLayoutEffect, useRef } from "react";

// Slides rows to their new positions after a reorder.
export function useFlipReorder(sig: string, duration = 180) {
  const nodes = useRef(new Map<string, HTMLElement>());
  const tops = useRef(new Map<string, number>());
  const callbacks = useRef(new Map<string, (el: HTMLElement | null) => void>());
  const prevSig = useRef(sig);

  // No dep array on purpose: tops must be re-read every render, because rows
  // change height when a chip opens without the order changing. A stale top
  // would make the next reorder animate a delta it never travelled.
  useLayoutEffect(() => {
    const reordered = sig !== prevSig.current;
    prevSig.current = sig;

    for (const [key, node] of nodes.current) {
      const top = node.getBoundingClientRect().top;
      const prev = tops.current.get(key);
      tops.current.set(key, top);
      if (!reordered || prev === undefined) continue;

      const dy = prev - top;
      if (Math.abs(dy) < 1) continue;
      node.style.transition = "none";
      node.style.transform = `translateY(${dy}px)`;
      requestAnimationFrame(() => {
        node.style.transition = `transform ${duration}ms var(--ease-snap)`;
        node.style.transform = "";
      });
    }

    for (const key of tops.current.keys()) {
      if (!nodes.current.has(key)) tops.current.delete(key);
    }
  });

  // Stable per key — a fresh closure each render would make React detach and
  // reattach every row, clearing the measurements this depends on.
  return (key: string) => {
    let cb = callbacks.current.get(key);
    if (!cb) {
      cb = (el: HTMLElement | null) => {
        if (el) nodes.current.set(key, el);
        else {
          nodes.current.delete(key);
          callbacks.current.delete(key);
        }
      };
      callbacks.current.set(key, cb);
    }
    return cb;
  };
}
