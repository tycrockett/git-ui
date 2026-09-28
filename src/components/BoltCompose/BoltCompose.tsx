import React, { useEffect, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { ArrowUpIcon } from "@phosphor-icons/react";
import { boltComposeTargetAtom, composeRequestAtom, hubTargetsAtom, type HubTarget } from "../../stores/fleetStore";
import { boltCommandsAtom, composeSendAtom, isScript, type ComposeSelf } from "../../stores/boltCommandStore";
import { matchCommand, parseScript, type BoltCommand } from "../../services/boltCommands/types";
import { ScriptEditor, PREFIX_COLORS } from "../Editor/ScriptEditor";

// A tab with one terminal answers only to the workspace handle; with several, each has its own.
const handleFor = (targets: HubTarget[], sessionId: string | null) => {
  if (!sessionId) return null;
  const owns = (t: HubTarget) => t.members.length === 1 && t.members[0].sessionId === sessionId;
  return (targets.find((t) => t.kind === "terminal" && owns(t)) ?? targets.find((t) => t.kind === "workspace" && owns(t)))?.handle ?? null;
};

function plan(text: string, self: ComposeSelf, targets: HubTarget[], commands: BoltCommand[]) {
  const t = text.trim();
  if (!t) return { say: `from @${self.handle} · # for a script, a keyword to run a command`, ok: false };
  if (isScript(t)) {
    const { nodes, errors } = parseScript(t);
    if (errors[0]) return { say: `line ${errors[0].line}: ${errors[0].message}`, ok: false };
    return { say: `script · ${nodes.length} node${nodes.length === 1 ? "" : "s"} · {this}=@${self.handle}`, ok: true };
  }
  const handles = targets.map((x) => x.handle);
  const run = matchCommand(t.startsWith("@") ? t : `@${self.handle} ${t}`, commands, handles);
  if (run) return { say: `runs ${run.command.keyword} · ${run.command.targets.map((s) => `${s}=${run.bound[s] ? `@${run.bound[s]}` : "?"}`).join(" ")}`, ok: true };
  if (t.startsWith("@")) return { say: `to ${t.split(/\s/)[0]}`, ok: true };
  return { say: self.sessionId ? `fork of @${self.handle}` : `to @${self.handle} · starts a terminal`, ok: true };
}

const Composer: React.FC<{ self: ComposeSelf; onClose: () => void }> = ({ self, onClose }) => {
  const targets = useAtomValue(hubTargetsAtom);
  const commands = useAtomValue(boltCommandsAtom);
  const send = useSetAtom(composeSendAtom);
  const [text, setText] = useState("");
  const shown = plan(text, self, targets, commands);
  const keywords = commands
    .filter((c) => c.keyword)
    .map((c) => ({ keyword: c.keyword, hint: [c.name, c.targets.slice(1).map((s) => `@${s}`).join(" ")].filter(Boolean).join(" · ") }));

  const submit = () => {
    if (!shown.ok) return;
    void send({ text, self });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh] px-4" style={{ background: "rgba(0,0,0,0.35)" }} onMouseDown={onClose}>
      <div
        className="w-full max-w-[520px] p-3 rounded-3xl shadow-2xl"
        style={{ background: "var(--theme-accent)", color: "#fff" }}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.defaultPrevented) {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <div className="flex flex-col gap-2 rounded-2xl px-2 pt-2 pb-2.5" style={{ background: "rgba(0,0,0,0.35)" }}>
          <ScriptEditor
            value={text}
            onChange={setText}
            targets={["this"]}
            keywords={keywords}
            onEnter={submit}
            showErrors={false}
            autoFocus
            minHeight={64}
            placeholder={`ask @${self.handle}, run a command, or #script`}
            boxStyle={{ background: "transparent" }}
            fg="#fff"
            nodeColor={PREFIX_COLORS["#"]}
          />
          <div className="flex items-center gap-2 px-2">
            <span className={`flex-1 min-w-0 truncate text-[11px] ${shown.ok || !text.trim() ? "text-white/70" : "text-rose-200"}`}>{shown.say}</span>
            <button
              onClick={submit}
              disabled={!shown.ok}
              className="flex-shrink-0 flex items-center justify-center w-8 h-8 rounded-full cursor-pointer disabled:opacity-40 disabled:cursor-default"
              style={{ background: "#fff", color: "var(--theme-accent)" }}
              aria-label="Send"
            >
              <ArrowUpIcon size={16} weight="bold" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const BoltCompose: React.FC = () => {
  const targets = useAtomValue(hubTargetsAtom);
  const target = useAtomValue(boltComposeTargetAtom);
  const setTarget = useSetAtom(boltComposeTargetAtom);
  const request = useAtomValue(composeRequestAtom);
  const [open, setOpen] = useState<{ n: number; self: ComposeSelf } | null>(null);

  // Capture runs before the terminal's own handler, so a right-click anywhere else clears it.
  useEffect(() => {
    const clear = () => setTarget(null);
    window.addEventListener("contextmenu", clear, true);
    return () => window.removeEventListener("contextmenu", clear, true);
  }, [setTarget]);

  useEffect(
    () =>
      window.lifecycle.onBoltCompose(() => {
        const handle = handleFor(targets, target);
        if (handle) setOpen((o) => ({ n: (o?.n ?? 0) + 1, self: { handle, sessionId: target } }));
      }),
    [targets, target],
  );

  useEffect(() => {
    if (request) setOpen({ n: request.n, self: { handle: request.handle, sessionId: request.sessionId } });
  }, [request]);

  if (!open) return null;
  return <Composer key={open.n} self={open.self} onClose={() => setOpen(null)} />;
};
