import { useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { boardsByDirAtom, sendBoardPromptAtom, type LiveBoard } from "../../stores/whiteboardStore";
import { buildBoardPrompt, type BoardIntent } from "../../services/whiteboard/prompt";

export function AgentBar({ live, selected }: { live: LiveBoard; selected: string[] }) {
  const [question, setQuestion] = useState("");
  const send = useSetAtom(sendBoardPromptAtom);
  const name = useAtomValue(boardsByDirAtom)[live.dir]?.find((b) => b.id === live.id)?.name ?? live.id;

  const go = (intent: BoardIntent) => {
    if (intent === "ask" && !question.trim()) return;
    const prompt = buildBoardPrompt({ intent, dir: live.dir, boardId: live.id, boardName: name, ids: selected, question });
    void send({ dir: live.dir, prompt }).then((where) => {
      live.api.setToast({ message: where === "session" ? "Sent to the running agent" : "Started an agent in a new terminal", duration: 3000 });
    });
    setQuestion("");
  };

  const button = "rounded px-2 py-0.5 whitespace-nowrap hover:bg-[var(--theme-bg-hover)]";
  return (
    <div
      className="absolute z-10 flex items-center gap-1 rounded-md p-1 text-xs shadow"
      style={{ left: 12, bottom: 64, width: 420, background: "var(--theme-bg-lighter)", border: "1px solid var(--theme-border)", color: "var(--theme-fg)" }}
    >
      <input
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") go("ask");
        }}
        placeholder={selected.length ? `Ask about ${selected.length} selected…` : "Ask about what's on screen…"}
        className="flex-1 min-w-0 rounded px-1.5 py-0.5 outline-none"
        style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}
      />
      <button className={button} onClick={() => go("compare")}>Compare to code</button>
      <button className={button} onClick={() => go("plan")}>Plan</button>
    </div>
  );
}
