import type { FlowStep } from "../stores/callgraphStore";

// The prompt a step question carries. It has to survive a long session, so it
// names where it came from, which step by id and position, and keeps the question
// visibly separate from the context -- otherwise it reads as background and gets
// answered vaguely, or not about the step at all.
export function buildStepPrompt(
  steps: FlowStep[],
  question: string,
  numbers?: number[],
  total?: number,
): string {
  const q = question.trim();
  if (steps.length === 0) return q;

  const at = (i: number) => {
    const n = numbers?.[i];
    if (!n) return "";
    return total ? ` (step ${n} of ${total})` : ` (step ${n})`;
  };

  const lines: string[] = [
    steps.length === 1
      ? `[Bolt flow] The user selected a step in Bolt's flow view${at(0)} and is asking about it.`
      : `[Bolt flow] The user selected ${steps.length} steps in Bolt's flow view and is asking about them.`,
  ];

  steps.forEach((step, i) => {
    lines.push("", `Step id: ${step.id}${steps.length > 1 ? at(i) : ""}`);
    lines.push(`Label: ${step.label}`);
    if (step.description) lines.push(`What it does: ${step.description}`);
    if (step.files.length > 0) {
      lines.push("Files:");
      for (const file of step.files) lines.push(`  ${file}`);
    }
  });

  lines.push("", "Question:", q);
  return lines.join("\n");
}

// POSIX single-quoting: everything inside is literal, and the only character
// needing care is the quote itself. Prompts routinely carry backticks, $(), and
// double quotes, and this string is handed straight to the user's shell.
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
