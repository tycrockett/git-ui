import { codeSegments } from "../../services/flowText";

// Summary, highlight and fact text, with the identifiers in it drawn as code so
// the eye finds them without the sentence turning into a code block.
export function Prose({ text }: { text: string }) {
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
