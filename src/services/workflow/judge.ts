export const judgeTail = (returns: string[]): string =>
  `\n\nAnswer with one JSON object on the last line and nothing after it: ` +
  `{${returns.map((k) => `"${k}": <value>`).join(", ")}}. A list value is a JSON array.`;

// The verdict is the last json object in the reply, not the first: a judge that thinks
// out loud writes examples on the way.
export function parseVerdict(text: string, returns: string[]): Record<string, string | string[]> | null {
  const out: Record<string, string | string[]> = {};
  let found = false;
  for (let i = text.lastIndexOf("{"); i >= 0; i = text.lastIndexOf("{", i - 1)) {
    const end = text.indexOf("}", i);
    if (end === -1) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.slice(i, end + 1));
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    for (const key of returns) {
      const v = (parsed as Record<string, unknown>)[key];
      if (v === undefined) continue;
      out[key] = Array.isArray(v) ? v.map(String) : String(v);
      found = true;
    }
    if (found) return out;
  }
  return null;
}

// The judge reads what the sessions said, not what their screens drew.
export function briefText(label: string, brief: SessionBrief | null): string {
  if (!brief) return `${label}: no transcript.`;
  const lines = brief.messages.map((m) => `${m.role}: ${m.text}`).join("\n");
  const pending = brief.pendingQuestion ? `\n${label} is blocked on: ${brief.pendingQuestion.question}` : "";
  return `--- ${label} ---\n${lines}${pending}`;
}
