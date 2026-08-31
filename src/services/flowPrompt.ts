import type { Draft, Flow, FlowStep } from "../stores/flowStore";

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
      ? `[Bolt flow] The user selected a step in Bolt's flow view${at(0)} and is asking about it. Answer the question and leave the flow as it is -- a question is not a request to redraw it.`
      : `[Bolt flow] The user selected ${steps.length} steps in Bolt's flow view and is asking about them. Answer the question and leave the flow as it is -- a question is not a request to redraw it.`,
  ];

  steps.forEach((step, i) => {
    lines.push("", `Step id: ${step.id}${steps.length > 1 ? at(i) : ""}`);
    lines.push(`Label: ${step.label}`);
    if (step.tags?.length) lines.push(`Tags: ${step.tags.join(", ")}`);
    if (step.summary) lines.push(`What it does: ${step.summary}`);
    if (step.highlights?.length) {
      lines.push("Worth knowing:");
      for (const highlight of step.highlights) lines.push(`  ${highlight}`);
    }
    if (step.anchors?.length) {
      lines.push("Code anchors:");
      for (const anchor of step.anchors) lines.push(`  ${anchor}`);
    }
    if (step.facts?.length) {
      lines.push("Details:");
      for (const fact of step.facts) lines.push(`  ${fact}`);
    }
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

// A redraw the session never sees: a headless fork inherits its whole transcript,
// so it already knows the flow. The fork is its own session with its own id, so it
// has to name the parent's or the flow lands under a session nobody is watching.
// Read-only tools only.
export function headlessRedrawCommand(sessionId: string, cwd: string): string {
  const prompt = [
    "Redraw Bolt's flow for what this session is working on.",
    `Call mcp__bolt__setFlow with cwd ${cwd} and sessionId ${sessionId}, sending the whole flow.`,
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

  const label = (id: string) => nodes.get(id)?.label ?? id;
  const key = (e: { source: string; target: string }) => `${e.source}->${e.target}`;

  // Neighbours come from the intended wiring, not the drawn one: what the user
  // says a step sits between is the part claude cannot look up for itself.
  const before = new Map<string, string[]>();
  const after = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, k: string, v: string) => {
    const list = m.get(k);
    if (list) list.push(v);
    else m.set(k, [v]);
  };
  for (const e of draft.edges) {
    if (!nodes.has(e.source) || !nodes.has(e.target)) continue;
    push(after, e.source, e.target);
    push(before, e.target, e.source);
  }
  const neighbours = (id: string): string[] => {
    const out: string[] = [];
    const b = before.get(id) ?? [];
    const a = after.get(id) ?? [];
    if (b.length) out.push(`   after: ${b.map(label).join(", ")}`);
    if (a.length) out.push(`   before: ${a.map(label).join(", ")}`);
    if (!b.length && !a.length) out.push("   not wired to anything yet");
    return out;
  };

  const prompts = draft.prompts ?? {};
  const edited = (flow?.steps ?? []).filter((s) => prompts[s.id]?.trim());

  const drawn = flow?.edges ?? [];
  const kept = new Set(draft.edges.map(key));
  const wasDrawn = new Set(drawn.map(key));
  const wiring = [
    ...drawn
      .filter((e) => !kept.has(key(e)))
      .map((e) => `  ${label(e.source)} -> ${label(e.target)}   (removed)`),
    ...draft.edges
      .filter((e) => !wasDrawn.has(key(e)))
      .map((e) => `  ${label(e.source)} -> ${label(e.target)}   (added)`),
  ];

  const lines: string[] = [
    "Enter plan mode, then plan the work below.",
    "",
    "[Bolt flow] The user marked up the flow on Bolt's canvas. Only what they changed is below.",
  ];

  if (draft.steps.length > 0) {
    lines.push("", "New steps to build:");
    for (const s of draft.steps) {
      const n = nodes.get(s.id)!;
      lines.push("", `  NEW -- ${n.label}`);
      lines.push(`   ${n.prompt || "(no prompt given)"}`);
      lines.push(...neighbours(s.id));
    }
  }

  if (edited.length > 0) {
    lines.push("", "Changes asked for on existing steps:");
    for (const s of edited) {
      lines.push("", `  ${s.label}`);
      lines.push(`   ${prompts[s.id].trim()}`);
      if (s.files.length) lines.push(`   files: ${s.files.join(", ")}`);
    }
  }

  if (wiring.length > 0) lines.push("", "Wiring changes:", ...wiring);

  lines.push(
    "",
    "Every other step in the flow is unchanged and deliberately not repeated here. Call",
    "getSelectedFlow when you need the rest of the flow -- their labels, what they do, and",
    "the files behind them.",
    "",
    "Once the code changes are made, call setFlow with the updated flow so Bolt's flow view",
    "matches what you actually built.",
  );
  return lines.join("\n");
}
