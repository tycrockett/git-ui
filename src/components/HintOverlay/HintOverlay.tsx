import { useEffect, useState, useRef } from "react";
import { useAtomValue } from "jotai";
import { getDefaultStore } from "jotai";
import { hintModeActiveAtom, hintFilterAtom, hintScopeAtom, deactivateHintsAtom } from "../../stores/hintStore";
import { scanInteractiveElements } from "../../services/hints/hintScanner";
import { labelsForGroup, generateLabels, GROUP_PREFIXES, FALLBACK_PREFIX, BANNED_PREFIXES } from "../../services/hints/hintLabels";

type HintEntry = {
  label: string;
  element: HTMLElement;
  rect: DOMRect;
  group: string;
};

export function HintOverlay() {
  const active = useAtomValue(hintModeActiveAtom);
  const filter = useAtomValue(hintFilterAtom);
  const scope = useAtomValue(hintScopeAtom);
  const [hints, setHints] = useState<HintEntry[]>([]);
  const store = useRef(getDefaultStore()).current;
  const guestRef = useRef<HTMLElement | null>(null);

  // Scan DOM when activated
  useEffect(() => {
    if (!active) {
      setHints([]);
      return;
    }

    // ponytail: a focused <webview> keeps unmodified keys in the guest process, so hint letters never reach the host listener.
    const focused = document.activeElement as HTMLElement | null;
    guestRef.current = focused?.tagName === "WEBVIEW" ? focused : null;
    guestRef.current?.blur();

    const buckets = new Map<string, HTMLElement[]>();
    for (const { element, group } of scanInteractiveElements()) {
      if (scope && !scope.includes(group)) continue;
      const bucket = buckets.get(group);
      if (bucket) bucket.push(element);
      else buckets.set(group, [element]);
    }

    // Everything but the first scoped group keeps its prefix, so the bare labels
    // have to steer clear of those letters.
    const bareGroup = scope?.[0];
    const taken = [...BANNED_PREFIXES, ...(scope ?? []).slice(1).map((g) => GROUP_PREFIXES[g] ?? FALLBACK_PREFIX)];

    const entries: HintEntry[] = [];
    for (const [group, elements] of buckets) {
      // Primary rows claim the first labels, so nested controls can't shift the
      // label of the row below them. sort() is stable, so DOM order survives.
      const ordered = elements.sort(
        (a, b) =>
          Number(b.hasAttribute("data-hint-primary")) -
          Number(a.hasAttribute("data-hint-primary"))
      );
      const labels =
        group === bareGroup ? generateLabels(ordered.length, taken) : labelsForGroup(group, ordered.length);
      ordered.forEach((el, i) => {
        entries.push({ label: labels[i], element: el, rect: el.getBoundingClientRect(), group });
      });
    }
    // Nothing to label: staying active would swallow every key until Escape.
    if (entries.length === 0) {
      store.set(deactivateHintsAtom);
      return;
    }
    setHints(entries);
  }, [active, scope, store]);

  // Keyboard capture
  useEffect(() => {
    if (!active) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        guestRef.current?.focus();
        store.set(deactivateHintsAtom);
        return;
      }

      if (e.key === "Backspace") {
        const current = store.get(hintFilterAtom);
        if (current.length > 0) {
          store.set(hintFilterAtom, current.slice(0, -1));
        }
        return;
      }

      const char = e.key.toUpperCase();
      if (!/^[A-Z0-9]$/.test(char)) return;

      const next = store.get(hintFilterAtom) + char;
      store.set(hintFilterAtom, next);

      // Check if exactly one hint matches
      const matches = hints.filter((h) => h.label.startsWith(next));
      if (matches.length === 1 && matches[0].label === next) {
        const el = matches[0].element;
        el.click();
        // If the click already moved focus into el, leave it alone — otherwise
        // explicitly focus el so keyboard users land somewhere predictable.
        const active = document.activeElement;
        if (active !== el && !el.contains(active)) {
          el.focus();
        }
        if (matches[0].group === "editor-tabs" || matches[0].group === "editor-column") {
          const view = el
            .closest("[data-editor-group]")
            ?.querySelector<HTMLElement>('[data-hint-group="editor-view"]');
          // rAF lands after React's effects, so Monaco/xterm have already grabbed
          // focus themselves — clicking again would blur them.
          if (view) requestAnimationFrame(() => {
            if (!view.contains(document.activeElement)) view.click();
          });
        }
        store.set(deactivateHintsAtom);
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [active, hints, store]);

  if (!active || hints.length === 0) return null;

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9999, pointerEvents: "none" }}>
      {hints.map((hint, i) => {
        const matches = hint.label.startsWith(filter);
        return (
          <div
            key={hint.label}
            className="animate-hint-pop"
            style={{
              position: "fixed",
              left: hint.rect.left,
              top: hint.rect.top,
              transform: hint.group === "editor-column" ? "translate(-50%, -50%)" : undefined,
              animationDelay: `${Math.min(i, 20) * 8}ms`,
              opacity: matches ? 1 : 0.15,
              background: "#ff8c1a",
              color: "#1a0d00",
              fontSize: 11,
              fontWeight: 700,
              fontFamily: "monospace",
              lineHeight: 1,
              padding: "2px 4px",
              borderRadius: 3,
              pointerEvents: "none",
              transition: "opacity 0.1s",
            }}
          >
            {hint.label.split("").map((char, i) => (
              <span
                key={i}
                style={{
                  opacity: i < filter.length && matches ? 0.5 : 1,
                }}
              >
                {char}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}
