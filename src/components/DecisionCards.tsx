import React from "react";
import { useAtomValue } from "jotai";
import { terminalStatusAtom, terminalsByWorkspaceAtom } from "../stores/editorStore";
import { TerminalSubCard } from "./TerminalSubCard";

interface DecisionCardsProps {
  // Workspaces already drawn as sub-cards inside a card; showing them twice is noise.
  covered: Set<string>;
  onOpenTerminal: (workspacePath: string, tabId: string) => void;
}

// A terminal blocked on a dialog that no card is watching. Without this a session
// could sit waiting with nothing on screen saying so.
export const DecisionCards: React.FC<DecisionCardsProps> = ({ covered, onOpenTerminal }) => {
  const status = useAtomValue(terminalStatusAtom);
  const byWorkspace = useAtomValue(terminalsByWorkspaceAtom);

  const stranded = Object.entries(byWorkspace).filter(
    ([cwd, terms]) =>
      !covered.has(cwd) && (terms as any[]).some((t) => status[t.sessionId]?.needsInput),
  );

  if (!stranded.length) return null;

  return (
    <div className="mb-3 flex max-w-[400px] flex-col gap-1.5">
      {stranded.map(([cwd]) => (
        <TerminalSubCard
          key={cwd}
          target={{ path: cwd, name: cwd.split("/").pop() || cwd }}
          onOpenTerminal={onOpenTerminal}
        />
      ))}
    </div>
  );
};
