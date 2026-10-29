// webviewPreload.js — runs inside every <webview> guest page.
const { ipcRenderer } = require("electron");

let shift = false;
let hovered = null;
let prevOutline = "";

const paint = (el) => {
  if (hovered === el) return;
  if (hovered) hovered.style.outline = prevOutline;
  hovered = el;
  if (!el) return;
  prevOutline = el.style.outline;
  el.style.outline = "2px solid #4f9cf9";
};

const clear = () => {
  shift = false;
  paint(null);
};

// nth-of-type at every level: unique without depending on ids or classes the
// page may reuse.
const selectorFor = (el) => {
  const parts = [];
  for (let n = el; n && n.nodeType === 1 && n !== document.body; n = n.parentElement) {
    const tag = n.tagName.toLowerCase();
    const siblings = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [];
    parts.unshift(siblings.length > 1 ? `${tag}:nth-of-type(${siblings.indexOf(n) + 1})` : tag);
  }
  return parts.join(" > ");
};

const describe = (el) => {
  const r = el.getBoundingClientRect();
  const attrs = {};
  for (const a of el.attributes) if (a.name.startsWith("data-")) attrs[a.name] = a.value;
  return {
    selector: selectorFor(el),
    tag: el.tagName.toLowerCase(),
    id: el.id || null,
    classes: el.className && typeof el.className === "string" ? el.className : null,
    text: (el.innerText || el.textContent || "").trim().slice(0, 300),
    attrs,
    rect: { x: r.x, y: r.y, width: r.width, height: r.height },
    url: location.href,
    outerHTML: el.outerHTML.slice(0, 2000),
  };
};

addEventListener("keydown", (e) => {
  if (e.key === "Shift") shift = true;
});
addEventListener("keyup", (e) => {
  if (e.key === "Shift") clear();
});
addEventListener("blur", clear);

addEventListener("mousemove", (e) => {
  if (!shift) return paint(null);
  if (e.target && e.target.nodeType === 1) paint(e.target);
});

// Capture phase on both: preventDefault alone leaves the page's own handlers
// running, and shift-drag range selection anchors on mousedown, not click.
const swallow = (e) => {
  if (!shift) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.type === "click" && e.target && e.target.nodeType === 1) {
    ipcRenderer.sendToHost("bolt:inspect", describe(e.target));
    clear();
  }
};
addEventListener("mousedown", swallow, true);
addEventListener("click", swallow, true);

// WebTab moves Claude's drawings with the page by this offset.
let scrollQueued = false;
addEventListener(
  "scroll",
  () => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => {
      scrollQueued = false;
      ipcRenderer.sendToHost("bolt:scroll", { x: scrollX, y: scrollY });
    });
  },
  { passive: true }
);
