import { TYPE_LABELS, type OntologyRecord } from "./types";
import type { Sites } from "../world/site";

// The prompt a question carries. It has to survive a long session, so it names what
// the user picked by id as well as by name, and keeps the question visibly apart
// from the context -- otherwise the context reads as background and gets answered
// vaguely, or not about the selection at all.
export function buildAskPrompt(
  record: OntologyRecord,
  ids: string[],
  question: string,
  sites?: Sites | null,
): string {
  const q = question.trim();
  const picked = ids.filter((id) => record.containers[id] || record.components[id]);
  if (!picked.length) return q;

  const lines: string[] = [
    picked.length === 1
      ? "[Bolt] The user selected one thing in Bolt's ontology graph and is asking about it. Answer the question and leave the graph as it is -- a question is not a request to redraw it."
      : `[Bolt] The user selected ${picked.length} things in Bolt's ontology graph and is asking about them. Answer the question and leave the graph as it is -- a question is not a request to redraw it.`,
  ];

  for (const id of picked) {
    const container = record.containers[id];
    if (container) {
      lines.push("", `Container: ${container.name} (${id}) [${container.state}]`);
      if (container.purpose) lines.push(`Purpose: ${container.purpose}`);
      if (container.description) lines.push(`Description: ${container.description}`);
      if (container.reasoning) lines.push(`Clustered because: ${container.reasoning}`);
      const ports = (dir: "in" | "out") =>
        container.ports.filter((p) => p.direction === dir).map((p) => p.name).join(", ");
      if (ports("in")) lines.push(`In: ${ports("in")}`);
      if (ports("out")) lines.push(`Out: ${ports("out")}`);
      const members = container.componentIds
        .map((m) => record.components[m])
        .filter(Boolean)
        .map((m) => `${m.name} (${TYPE_LABELS[m.type]})`);
      if (members.length) lines.push(`Holds: ${members.join(", ")}`);
      continue;
    }

    const component = record.components[id]!;
    lines.push("", `Component: ${component.name} (${id}) [${component.state}] -- ${TYPE_LABELS[component.type]}`);
    if (component.description) lines.push(`Description: ${component.description}`);
    const refs = component.codeReferences.map((r) =>
      [r.path, r.line ? `:${r.line}` : "", r.symbol ? ` ${r.symbol}` : ""].join(""),
    );
    if (refs.length) lines.push(`Code: ${refs.join(", ")}`);
    const wired = Object.values(record.relationships)
      .filter((r) => r.source === id || r.target === id)
      .map((r) => (r.source === id ? `${r.type} ${r.target}` : `${r.source} ${r.type} this`));
    if (wired.length) lines.push(`Wired: ${wired.join("; ")}`);
    const meta = Object.entries(component.metadata).map(([k, v]) => `${k}=${v}`);
    if (meta.length) lines.push(`Metadata: ${meta.join(", ")}`);
    // Which place this is standing in and what that place is about. Without it a question
    // about a satellite reads as a question about a loose object.
    const site = sites?.of.get(id);
    if (site) {
      const anchor = record.components[site.anchorId];
      lines.push(
        `Site: ${anchor ? anchor.name : site.anchorId} -- this is the ${site.role} (${site.reason.summary})`,
      );
    }
    const notDrawn = sites?.unplaced.get(id);
    if (notDrawn) lines.push(`Not on the map: ${notDrawn}`);
  }

  lines.push("", "Question:", q);
  return lines.join("\n");
}

// POSIX single-quoting: everything inside is literal, and the only character needing
// care is the quote itself. Prompts routinely carry backticks, $() and double quotes,
// and this string is handed straight to the user's shell.
export function shellQuote(value: string): string {
  return `'${value.split("'").join(`'\\''`)}'`;
}

export function forkCommand(sessionId: string, prompt: string): string {
  return `claude --resume ${shellQuote(sessionId)} --fork-session ${shellQuote(prompt)}`;
}

// Claude's input submits on Enter, so a multi-line prompt typed raw would fire off
// its first line and leave the rest behind. Bracketed paste makes the terminal
// deliver it as one pasted block, exactly as if you had pasted it yourself.
export function bracketedPaste(text: string): string {
  return `\x1b[200~${text}\x1b[201~`;
}
