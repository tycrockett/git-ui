import { codeSegments, proseLines } from "../../services/ontology/text";

// Summary, highlight and fact text, with the identifiers in it drawn as code so
// the eye finds them without the sentence turning into a code block.
function Segments({ text }: { text: string }) {
  return (
    <>
      {codeSegments(text).map((seg, i) =>
        seg.code ? (
          <code
            key={i}
            className="font-mono text-[0.92em] rounded px-[2px]"
            style={{ color: "var(--theme-fg)", background: "var(--theme-bg-hover)" }}
          >
            {seg.text}
          </code>
        ) : (
          seg.text
        ),
      )}
    </>
  );
}

// A branch mapping is written as rows -- the condition, then one line per edge --
// and rows are how it has to read. One line is the common case and stays inline, so
// nothing already drawn moves. Spans, not divs: Prose is used inside one.
export function Prose({ text }: { text: string }) {
  const lines = proseLines(text);
  if (lines.length < 2) return <Segments text={lines[0]?.text ?? text} />;
  return (
    <>
      {lines.map((line, i) => (
        <span key={i} className={line.bullet ? "flex gap-1 pl-1" : "block"}>
          {line.bullet && (
            <span className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
              -
            </span>
          )}
          <span>
            <Segments text={line.text} />
          </span>
        </span>
      ))}
    </>
  );
}
