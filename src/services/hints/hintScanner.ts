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

function isVisible(el: HTMLElement): boolean {
  if (el.offsetParent === null && getComputedStyle(el).position !== "fixed") return false;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  if (rect.bottom < 0 || rect.top > window.innerHeight) return false;
  if (rect.right < 0 || rect.left > window.innerWidth) return false;
  return true;
}

export function scanInteractiveElements(): HTMLElement[] {
  const all = document.querySelectorAll<HTMLElement>(SELECTOR);
  const results: HTMLElement[] = [];

  for (const el of all) {
    if (el.closest(".monaco-editor") || el.closest(".xterm")) continue;
    if (!isVisible(el)) continue;
    results.push(el);
  }

  return results;
}
