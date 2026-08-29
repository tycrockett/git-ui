const SELECTOR = [
  "button",
  "a[href]",
  "input",
  "textarea",
  '[role="button"]',
  '[role="tab"]',
  // tabindex="-1" is programmatic-focus-only, never a hint target.
  '[tabindex]:not([tabindex="-1"])',
  "[data-selectable]",
  ".cursor-pointer",
].join(", ");

export type HintTarget = {
  element: HTMLElement;
  group: string;
};

// Collapsed sections (grid-rows-[0fr] + overflow-hidden) and scrolled-away rows
// keep full-size rects — only an ancestor's clip box says they're out of sight.
function isClipped(el: HTMLElement, rect: DOMRect): boolean {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const style = getComputedStyle(p);
    const box = p.getBoundingClientRect();
    if (style.overflowY !== "visible" && (rect.bottom <= box.top || rect.top >= box.bottom)) return true;
    if (style.overflowX !== "visible" && (rect.right <= box.left || rect.left >= box.right)) return true;
    // ponytail: a fixed ancestor escapes everything above it, and no clipping
    // container in this app carries transform/filter, so stopping here is enough.
    // Add the real containing-block walk if one ever does.
    if (style.position === "fixed") break;
  }
  return false;
}

function isVisible(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  const fixed = style.position === "fixed";
  if (el.offsetParent === null && !fixed) return false;
  // Inactive web tabs stay mounted behind visibility:hidden, not display:none.
  if (style.visibility === "hidden") return false;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  if (rect.bottom < 0 || rect.top > window.innerHeight) return false;
  if (rect.right < 0 || rect.left > window.innerWidth) return false;
  if (!fixed && isClipped(el, rect)) return false;
  return true;
}

export function scanInteractiveElements(): HintTarget[] {
  const all = document.querySelectorAll<HTMLElement>(SELECTOR);
  const results: HintTarget[] = [];

  for (const el of all) {
    if (el.closest(".monaco-editor") || el.closest(".xterm")) continue;
    if (!isVisible(el)) continue;
    // closest() matches el itself, so a marked child overrides its container.
    const group = el.closest<HTMLElement>("[data-hint-group]")?.dataset.hintGroup || "other";
    results.push({ element: el, group });
  }

  return results;
}
