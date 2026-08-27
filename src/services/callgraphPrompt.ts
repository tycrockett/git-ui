import type { Draft, Flow, FlowStep } from "../stores/callgraphStore";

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

// A redraw the connected session never sees: a headless fork inherits its whole
// transcript, so it already knows the flow, and draws it into the same record --
// setFlow keys off cwd, not the caller's session id. Read-only tools only.
export function headlessRedrawCommand(sessionId: string, cwd: string): string {
  const prompt = [
    "Redraw Bolt's flow for what this session is working on.",
    `Call mcp__bolt__setFlow with cwd ${cwd}, sending the whole flow.`,
    "Draw the current understanding, not a history of the conversation.",
    "Reply with nothing else.",
  ].join(" ");
  return [
    // With CLAUDE_CODE_SSE_PORT inherited, the child attaches to the parent's IDE
    // socket and loads no configured MCP servers at all -- so no setFlow to call.
    // Bolt inherits it whenever it was itself launched from a Claude session.
    "env -u CLAUDE_CODE_SSE_PORT claude --resume",
    shellQuote(sessionId),
    // Permission mode is inherited, and plan mode refuses every tool call. Comma-
    // separated tools, not space-separated: --allowedTools is variadic and a bare
    // list swallows the -p that follows it.
    "--fork-session --permission-mode default --allowedTools mcp__bolt__setFlow,Read,Grep,Glob -p",
    shellQuote(prompt),
  ].join(" ");
}

// Claude's input submits on Enter, so a multi-line prompt typed raw would fire off
// its first line and leave the rest behind. Bracketed paste makes the terminal
// deliver it as one pasted block, exactly as if you had pasted it yourself.
export function bracketedPaste(text: string): string {
  return `\x1b[200~${text}\x1b[201~`;
}

// The prompt a draft submission carries: the whole graph regenerated in order,
// existing steps for context and the drafted ones marked NEW. Plan mode is asked
// for in the text -- a session already running has no flag to switch it.
type Emitted = {
  id: string;
  label: string;
  description?: string;
  files?: string[];
  prompt?: string;
  isDraft: boolean;
};

export function buildDraftPrompt(flow: Flow | null, draft: Draft): string {
  const nodes = new Map<string, Emitted>();
  for (const s of flow?.steps ?? []) nodes.set(s.id, { ...s, isDraft: false });
  for (const s of draft.steps) {
    nodes.set(s.id, {
      id: s.id,
      label: s.label.trim() || "New step",
      prompt: s.prompt.trim(),
      isDraft: true,
    });
  }

  const outgoing = new Map<string, string[]>();
  const indeg = new Map<string, number>();
  for (const id of nodes.keys()) {
    outgoing.set(id, []);
    indeg.set(id, 0);
  }
  for (const e of draft.edges) {
    if (!nodes.has(e.source) || !nodes.has(e.target)) continue;
    outgoing.get(e.source)!.push(e.target);
    indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  }

  const ids = [...nodes.keys()];
  const entries = ids.filter((id) => (indeg.get(id) ?? 0) === 0);

  const order: string[] = [];
  const visited = new Set<string>();
  const walk = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    order.push(id);
    for (const k of outgoing.get(id) ?? []) walk(k);
  };
  // Entries first so the flow reads from its start; the second sweep picks up
  // anything unreachable -- a pure cycle, or a node dropped on the canvas unwired.
  for (const r of entries) walk(r);
  for (const id of ids) walk(id);

  const newCount = draft.steps.length;
  const lines: string[] = [
    "Enter plan mode, then plan the work below.",
    "",
    `[Bolt flow] The user drew ${newCount === 1 ? "1 new step" : `${newCount} new steps`} onto Bolt's flow canvas and wired them in.`,
    "Here is the intended flow, in order. Steps marked NEW do not exist yet -- they are what to plan.",
  ];

  order.forEach((id, i) => {
    const n = nodes.get(id)!;
    lines.push("", `${i + 1}. ${n.isDraft ? "NEW -- " : ""}${n.label}`);
    if (n.description) lines.push(`   ${n.description}`);
    if (n.prompt) lines.push(`   ${n.prompt}`);
    for (const f of n.files ?? []) lines.push(`   ${f}`);

    // Only where the wiring is not the plain "and then the next one": a fork, a
    // jump backwards, or a branch that ends. Linear runs stay quiet.
    const kids = outgoing.get(id) ?? [];
    const isPlain = kids.length === 1 && kids[0] === order[i + 1];
    if (kids.length > 0 && !isPlain) {
      lines.push(`   -> feeds: ${kids.map((k) => nodes.get(k)!.label).join(", ")}`);
    }
  });

  lines.push(
    "",
    "Plan how to build the NEW steps in that shape. The existing steps are context; leave them",
    "alone unless the new work forces a change.",
  );
  return lines.join("\n");
}
