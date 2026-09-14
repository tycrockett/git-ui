export type Block =
  | { type: "p" | "h" | "li" | "quote"; text: string }
  | { type: "code"; text: string }
  | { type: "hr"; text: "" };

export type Span =
  | { kind: "text" | "code" | "strong" | "em"; text: string }
  | { kind: "link"; text: string; href: string };

// GitHub bodies carry workflow bookkeeping in HTML comments; nobody wants to read it.
const stripHtmlComments = (src: string): string => src.replace(/<!--[\s\S]*?-->/g, "");

export const parseMarkdown = (src: string): Block[] => {
  const blocks: Block[] = [];
  const lines = stripHtmlComments(src).split("\n");
  let fence: string[] | null = null;
  let broke = true;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (fence) {
        blocks.push({ type: "code", text: fence.join("\n") });
        fence = null;
      } else fence = [];
      continue;
    }
    if (fence) {
      fence.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      broke = true;
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) blocks.push({ type: "hr", text: "" });
    else if (/^#{1,6}\s/.test(trimmed))
      blocks.push({ type: "h", text: trimmed.replace(/^#{1,6}\s*/, "") });
    else if (/^>\s?/.test(trimmed)) blocks.push({ type: "quote", text: trimmed.replace(/^>\s?/, "") });
    else if (/^([-*+]|\d+\.)\s+/.test(trimmed))
      blocks.push({ type: "li", text: trimmed.replace(/^([-*+]|\d+\.)\s+/, "") });
    else {
      // A hard-wrapped paragraph is one block, matching how the comment was written.
      const prev = blocks[blocks.length - 1];
      if (!broke && prev?.type === "p") prev.text += ` ${trimmed}`;
      else blocks.push({ type: "p", text: trimmed });
    }
    broke = false;
  }
  if (fence) blocks.push({ type: "code", text: fence.join("\n") });
  return blocks;
};

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*|_[^_]+_)|(\[[^\]]+\]\([^)]+\))|(https?:\/\/\S+)/;

export const inlineSpans = (text: string): Span[] => {
  const spans: Span[] = [];
  let rest = text;

  while (rest) {
    const m = INLINE.exec(rest);
    if (!m || m.index === undefined) break;
    if (m.index > 0) spans.push({ kind: "text", text: rest.slice(0, m.index) });
    const tok = m[0];
    if (tok.startsWith("`")) spans.push({ kind: "code", text: tok.slice(1, -1) });
    else if (tok.startsWith("**")) spans.push({ kind: "strong", text: tok.slice(2, -2) });
    else if (tok.startsWith("[")) {
      const cut = tok.indexOf("](");
      spans.push({ kind: "link", text: tok.slice(1, cut), href: tok.slice(cut + 2, -1) });
    } else if (tok.startsWith("http")) spans.push({ kind: "link", text: tok, href: tok });
    else spans.push({ kind: "em", text: tok.slice(1, -1) });
    rest = rest.slice(m.index + tok.length);
  }

  if (rest) spans.push({ kind: "text", text: rest });
  return spans;
};
