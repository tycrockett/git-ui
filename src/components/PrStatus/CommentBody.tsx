import React from "react";
import { useSetAtom } from "jotai";
import { openWebAtom } from "../../stores/editorStore";
import { inlineSpans, parseMarkdown } from "../../utils/markdownBlocks";

const CODE_BG = {
  background: "var(--theme-bg-surface)",
  border: "1px solid var(--theme-border-subtle)",
  borderRadius: 4,
};

export const CommentBody: React.FC<{ text: string }> = ({ text }) => {
  const openWeb = useSetAtom(openWebAtom);

  const inline = (line: string) =>
    inlineSpans(line).map((s, i) => {
      if (s.kind === "code")
        return (
          <code key={i} style={{ ...CODE_BG, padding: "0 3px" }}>
            {s.text}
          </code>
        );
      if (s.kind === "strong")
        return (
          <strong key={i} style={{ color: "var(--theme-fg)" }}>
            {s.text}
          </strong>
        );
      if (s.kind === "em") return <em key={i}>{s.text}</em>;
      if (s.kind === "link")
        return (
          <a
            key={i}
            onClick={() => openWeb(s.href)}
            title={s.href}
            className="cursor-pointer underline"
            style={{ color: "var(--theme-accent)" }}
          >
            {s.text}
          </a>
        );
      return <span key={i}>{s.text}</span>;
    });

  return (
    <div className="flex flex-col gap-1.5" style={{ color: "var(--theme-fg-muted)" }}>
      {parseMarkdown(text).map((b, i) => {
        if (b.type === "hr")
          return <hr key={i} style={{ border: 0, borderTop: "1px solid var(--theme-border)" }} />;
        if (b.type === "code")
          return (
            <pre
              key={i}
              className="overflow-x-auto"
              style={{ ...CODE_BG, padding: "6px 8px", fontSize: 11 }}
            >
              {b.text}
            </pre>
          );
        if (b.type === "h")
          return (
            <div key={i} className="leading-snug" style={{ color: "var(--theme-fg)", fontWeight: 700 }}>
              {inline(b.text)}
            </div>
          );
        if (b.type === "quote")
          return (
            <div
              key={i}
              className="leading-snug pl-2"
              style={{ borderLeft: "2px solid var(--theme-border)", color: "var(--theme-fg-faint)" }}
            >
              {inline(b.text)}
            </div>
          );
        if (b.type === "li")
          return (
            <div key={i} className="leading-snug flex gap-1.5">
              <span style={{ color: "var(--theme-fg-faint)" }}>•</span>
              <span className="flex-1 min-w-0">{inline(b.text)}</span>
            </div>
          );
        return (
          <div key={i} className="leading-snug">
            {inline(b.text)}
          </div>
        );
      })}
    </div>
  );
};
