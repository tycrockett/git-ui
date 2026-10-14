export type BoardIntent = "ask" | "compare" | "plan";

const INTENT: Record<BoardIntent, string> = {
  ask: "Answer the question. If you would change the drawing, show it with whiteboard_proposeChanges so the user can review it on the canvas; don't describe a redraw in prose alone.",
  compare:
    "Compare this sketch with the code that exists in the repo. Use whiteboard_getCodeReferences, getOntology if this repo has a Bolt model, and read the code. Say what matches, what the code has that the sketch doesn't, and what the sketch plans that isn't built. Link shapes to the code you find with whiteboard_attachCodeReference, and propose fixes to the drawing with whiteboard_proposeChanges.",
  plan:
    "Turn this design into an ordered implementation plan for this repo: tasks, what each depends on, and how to know each is done. Reference shape ids in each task. Record the chosen design, alternatives and status with whiteboard_annotate decisions keyed by the shape or group id. Then wait for the user's go-ahead; once they agree, /cut is the next step.",
};

export function buildBoardPrompt(p: {
  intent: BoardIntent;
  dir: string;
  boardId: string;
  boardName: string;
  ids: string[];
  question?: string;
}): string {
  const what = p.ids.length ? `${p.ids.length} shape(s) on` : "";
  const lines = [
    `[Bolt whiteboard] The user ${what ? `selected ${what}` : "is looking at"} the whiteboard "${p.boardName}".`,
    `Call mcp__bolt__whiteboard_getContext with cwd "${p.dir}" and boardId "${p.boardId}" first: it returns a picture and every shape's id, label, kind, arrows and groups.`,
  ];
  if (p.ids.length) lines.push(`Selected ids: ${p.ids.join(", ")}`);
  lines.push("", INTENT[p.intent]);
  if (p.question?.trim()) lines.push("", `Question: ${p.question.trim()}`);
  return lines.join("\n");
}
