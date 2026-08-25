import type { FlowStep } from "../stores/callgraphStore";

// The prompt a step question carries: which steps, what they do, and the files
// behind them, so the forked session does not have to be told any of it again.
export function buildStepPrompt(steps: FlowStep[], question: string): string {
  const q = question.trim();
  if (steps.length === 0) return q;

  const lines: string[] = [
    steps.length === 1
      ? "About this step of the flow:"
      : `About these ${steps.length} steps of the flow:`,
  ];
  for (const step of steps) {
    lines.push("", step.description ? `${step.label} — ${step.description}` : step.label);
    for (const file of step.files) lines.push(`  ${file}`);
  }
  return `${lines.join("\n")}\n\n${q}`;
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
