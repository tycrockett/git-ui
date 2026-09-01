import type { Flow } from "../stores/flowStore";
import { splitFact, splitInferred, proseLines } from "./flowText";

// A flow leaves Bolt as markdown with a mermaid fence: GitHub renders the fence
// as a diagram in a PR comment, and the sections under it keep every step's id,
// facts and anchors, so a reviewer -- or the claude they ask -- can quote one back
// rather than describe where they mean.

// Mermaid ids are bare tokens and claude names step ids freely, so a dot or a
// slash in one would break the whole fence. The real id survives in the sections.
function mermaidIds(flow: Flow): Map<string, string> {
  const out = new Map<string, string>();
  const taken = new Set<string>();
  for (const step of flow.steps) {
    const base = step.id.replace(/[^A-Za-z0-9_]/g, "_") || "step";
    let id = base;
    let n = 2;
    while (taken.has(id)) id = `${base}_${n++}`;
    taken.add(id);
    out.set(step.id, id);
  }
  return out;
}

// Node labels are quoted, so a quote inside one ends the label early and leaves
// the rest as syntax. `#quot;` is mermaid's entity for it.
const label = (text: string) => text.replace(/"/g, "#quot;");

// A step's text is written for a card, so a newline in it would split the markdown
// into a new block.
const oneLine = (text: string) => text.replace(/\s*\n\s*/g, " ").trim();

const code = (items: string[]) => items.map((i) => `\`${oneLine(i)}\``).join(" · ");

export function buildFlowMarkdown(
  flow: Flow,
  meta: { label?: string | null; directory?: string; date?: Date } = {},
): string {
  const ids = mermaidIds(flow);
  const lines: string[] = [`## Flow${meta.label ? ` — ${meta.label}` : ""}`, ""];

  const context = [
    meta.directory,
    `drawn in Bolt on ${(meta.date ?? new Date()).toISOString().slice(0, 10)}`,
  ].filter(Boolean);
  lines.push(context.join(" · "), "");

  // Every node declared up front, then the wiring. A step nothing points at still
  // gets its line that way, instead of vanishing from the diagram while sitting
  // in the table.
  lines.push("```mermaid", "flowchart TD");
  for (const step of flow.steps) lines.push(`  ${ids.get(step.id)}["${label(step.label)}"]`);
  // flow.edges, not the array order: these already went through cleanEdges, so a
  // fork or a jump survives the export instead of flattening into a line.
  for (const edge of flow.edges) {
    lines.push(`  ${ids.get(edge.source)} --> ${ids.get(edge.target)}`);
  }
  lines.push("```", "");

  // One section per step rather than a table row: a step carries a tag, its facts,
  // its anchors and its files, and none of that survives being squeezed into a cell.
  flow.steps.forEach((step, i) => {
    lines.push(`### ${i + 1}. ${oneLine(step.label)}`, "");

    // The id is what a reader quotes back to ask about this step, so it leads the
    // line whether or not the step has a tag.
    lines.push(
      [`\`${oneLine(step.id)}\``, ...(step.tags ?? []).map(oneLine)].join(" · "),
      "",
    );

    // A branch mapping's rows survive the export: flattened into a paragraph, the
    // condition and the edges it selects run together into one sentence.
    if (step.summary) {
      for (const line of proseLines(step.summary)) {
        lines.push(line.bullet ? `- ${oneLine(line.text)}` : oneLine(line.text));
      }
      lines.push("");
    }

    if (step.highlights?.length) {
      for (const highlight of step.highlights) {
        const [inferred, rest] = splitInferred(oneLine(highlight));
        // The mark survives the export: an inferred reason read as established
        // behaviour is worse in a PR comment than it is on the canvas.
        lines.push(inferred ? `- *Likely:* ${rest}` : `- ${rest}`);
      }
      lines.push("");
    }

    if (step.anchors?.length) lines.push(`**Anchors** ${code(step.anchors)}`, "");
    if (step.files.length) lines.push(`**Files** ${code(step.files)}`, "");

    // The same split the canvas draws: the card above, the detail behind it.
    if (step.facts?.length) {
      lines.push("<details><summary>Details</summary>", "");
      for (const fact of step.facts) {
        const [lead, rest] = splitFact(oneLine(fact));
        lines.push(lead ? `- **${lead}** ${rest}` : `- ${rest}`);
      }
      lines.push("", "</details>", "");
    }
  });

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}
