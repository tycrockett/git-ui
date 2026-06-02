// TEMPORARY focus diagnostic. Remove once the focus-loss bug is pinpointed.
// Logs every focus()/blur() call (with JS stack) and every focusin/focusout
// (with where focus went), so we can see what steals focus after opening a file.

function describe(el: EventTarget | null): string {
  if (!el || !(el instanceof Element)) return String(el);
  const tag = el.tagName.toLowerCase();
  const id = el.id ? `#${el.id}` : "";
  const cls =
    typeof el.className === "string" && el.className
      ? "." + el.className.trim().split(/\s+/).slice(0, 3).join(".")
      : "";
  const data = el.getAttribute("data-tab-hint");
  return `${tag}${id}${cls}${data ? `[data-tab-hint=${data}]` : ""}`;
}

function shortStack(): string {
  const raw = new Error().stack || "";
  return raw
    .split("\n")
    .slice(3, 7) // drop Error + this fn + the patched focus/blur frame
    .map((l) => l.trim())
    .join("  <-  ");
}

let installed = false;

export function installFocusTrace() {
  if (installed) return;
  installed = true;

  const origFocus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function patchedFocus(this: HTMLElement, ...args: any[]) {
    console.log(`%c[focus] .focus() -> ${describe(this)}`, "color:#4ec9b0", shortStack());
    return origFocus.apply(this, args as any);
  };

  const origBlur = HTMLElement.prototype.blur;
  HTMLElement.prototype.blur = function patchedBlur(this: HTMLElement, ...args: any[]) {
    console.log(`%c[focus] .blur()  -> ${describe(this)}`, "color:#ce9178", shortStack());
    return origBlur.apply(this, args as any);
  };

  document.addEventListener(
    "focusout",
    (e) => {
      const fe = e as FocusEvent;
      console.log(
        `%c[focus] focusout  from=${describe(e.target)}  to=${describe(fe.relatedTarget)}`,
        "color:#c586c0",
      );
      // activeElement right after the event settles
      queueMicrotask(() =>
        console.log(`%c[focus]   -> activeElement now: ${describe(document.activeElement)}`, "color:#808080"),
      );
    },
    true,
  );

  document.addEventListener(
    "focusin",
    (e) => {
      console.log(`%c[focus] focusin   to=${describe(e.target)}`, "color:#569cd6");
    },
    true,
  );

  console.log("%c[focus] focus tracer installed", "color:#dcdcaa;font-weight:bold");
}
