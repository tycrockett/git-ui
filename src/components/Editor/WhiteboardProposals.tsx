import { useState } from "react";
import { useAtomValue } from "jotai";
import { acceptProposal, proposalsAtom, rejectProposal, type LiveBoard } from "../../stores/whiteboardStore";
import type { Op, Proposal } from "../../services/whiteboard/ops";

const describe = (op: Op): string => {
  if (op.op === "create") return `add ${op.shape.kind ?? op.shape.type}${op.shape.text ? ` "${op.shape.text}"` : ""}`;
  if (op.op === "connect") return `connect ${op.connect.from} → ${op.connect.to}${op.connect.label ? ` "${op.connect.label}"` : ""}`;
  if (op.op === "update") return `change ${op.id}: ${Object.keys(op.patch).join(", ")}`;
  if (op.op === "delete") return `delete ${op.id}`;
  return `group ${op.ids.join(", ")}`;
};

function ProposalCard({ live, p }: { live: LiveBoard; p: Proposal }) {
  const [chosen, setChosen] = useState(() => new Set(p.ops.map((_, i) => i)));
  const [open, setOpen] = useState(false);
  const toggle = (i: number) => {
    const next = new Set(chosen);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setChosen(next);
  };
  const accept = async () => {
    const o = await acceptProposal(live, p, chosen);
    if (o.conflicts.length) live.api.setToast({ message: `Skipped ${o.conflicts.length} change(s) you edited meanwhile`, duration: 5000 });
  };
  return (
    <div className="rounded-md p-2 text-xs shadow-lg" style={{ background: "var(--theme-bg-lighter)", border: "1px solid var(--theme-accent)", color: "var(--theme-fg)" }}>
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate font-semibold" title={p.summary}>{p.summary}</span>
        <button className="opacity-70 hover:opacity-100" onClick={() => setOpen(!open)}>{p.ops.length} change{p.ops.length === 1 ? "" : "s"}</button>
        <button className="rounded px-2 py-0.5" style={{ background: "var(--theme-accent)", color: "var(--theme-bg)" }} onClick={accept} disabled={!chosen.size}>
          Accept{chosen.size !== p.ops.length ? ` ${chosen.size}` : ""}
        </button>
        <button className="rounded px-2 py-0.5" style={{ border: "1px solid var(--theme-border)" }} onClick={() => void rejectProposal(live, p)}>Reject</button>
      </div>
      {open && (
        <div className="mt-1 max-h-48 overflow-y-auto">
          {p.ops.map((op, i) => (
            <label key={i} className="flex items-center gap-1.5 py-0.5">
              <input type="checkbox" checked={chosen.has(i)} onChange={() => toggle(i)} />
              <span className="truncate">{describe(op)}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProposalBar({ live }: { live: LiveBoard }) {
  const proposals = useAtomValue(proposalsAtom)[live.id] ?? [];
  if (!proposals.length) return null;
  return (
    <div className="absolute z-20 flex flex-col gap-1" style={{ left: "50%", top: 64, transform: "translateX(-50%)", width: 440 }}>
      {proposals.map((p) => <ProposalCard key={p.id} live={live} p={p} />)}
    </div>
  );
}
