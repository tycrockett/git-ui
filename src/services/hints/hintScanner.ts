const SELECTOR = [
  "button",
  "a[href]",
  "input",
  '[role="button"]',
  '[role="tab"]',
  "[tabindex]",
  "[data-selectable]",
  "[data-tab-hint]",
  ".cursor-pointer",
].join(", ");

export type HintTarget = {
  element: HTMLElement;
  group: string;
};

function isVisible(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  if (el.offsetParent === null && style.position !== "fixed") return false;
  // Inactive web tabs stay mounted behind visibility:hidden, not display:none.
  if (style.visibility === "hidden") return false;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  if (rect.bottom < 0 || rect.top > window.innerHeight) return false;
  if (rect.right < 0 || rect.left > window.innerWidth) return false;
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
