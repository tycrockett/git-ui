import React, { useEffect, useRef, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import { PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { boltCommandsAtom } from "../../stores/boltCommandStore";
import { enterFleetAtom } from "../../stores/fleetStore";
import { newId, type BoltCommand } from "../../services/boltCommands/types";
import { ScriptEditor } from "./ScriptEditor";

const inputCls = "w-full px-2 py-1 rounded text-xs outline-none";
const inputStyle = { background: "var(--theme-bg-surface)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" };

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="flex flex-col gap-0.5 min-w-0 flex-1">
    <span className="text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
      {label}
    </span>
    {children}
  </label>
);

const Text: React.FC<{ value: string; onChange: (v: string) => void; placeholder?: string }> = ({ value, onChange, placeholder }) => (
  <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={inputCls} style={inputStyle} />
);

// Edited as text and parsed on blur, so a half-typed ", " is not eaten mid-keystroke.
const TargetsInput: React.FC<{ value: string[]; onChange: (v: string[]) => void }> = ({ value, onChange }) => {
  const [text, setText] = useState(value.join(", "));
  useEffect(() => setText(value.join(", ")), [value]);
  return (
    <input
      value={text}
      placeholder="t1, t2"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onChange(text.split(/[,\s]+/).map((s) => s.replace(/[^\w-]/g, "")).filter(Boolean))}
      className={inputCls}
      style={inputStyle}
    />
  );
};

const Editor: React.FC<{ cmd: BoltCommand; set: (c: BoltCommand) => void; remove: () => void }> = ({ cmd, set, remove }) => (
  <div className="mx-auto w-full max-w-[760px] px-4 py-4 flex flex-col gap-3">
    <div className="flex gap-2 items-end">
      <Field label="Name">
        <Text value={cmd.name} onChange={(name) => set({ ...cmd, name })} />
      </Field>
      <Field label="Keyword">
        <Text value={cmd.keyword} placeholder="do-thing" onChange={(k) => set({ ...cmd, keyword: k.toLowerCase().replace(/[^a-z0-9-]/g, "") })} />
      </Field>
      <Field label="Targets">
        <TargetsInput value={cmd.targets} onChange={(targets) => set({ ...cmd, targets })} />
      </Field>
      <button title="Delete command" onClick={remove} className="p-1.5 rounded cursor-pointer hover:bg-[var(--theme-bg-hover)]" style={{ color: "var(--theme-fg-muted)" }}>
        <TrashIcon size={14} />
      </button>
    </div>
    <div className="text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
      Run it from the Board as <span style={{ color: "var(--theme-accent)" }}>{cmd.keyword || "keyword"} {cmd.targets.map((t) => `@${t}`).join(" ")}</span>. One
      node per line: type # for the list, {"{"} for a var, $name:type to save an answer, two spaces to nest under #for-each / #if.
    </div>
    <ScriptEditor value={cmd.script ?? ""} targets={cmd.targets} onChange={(script) => set({ ...cmd, script })} />
  </div>
);

export const BoltManagerPage: React.FC<{ visible: boolean }> = ({ visible }) => {
  const [commands, setCommands] = useAtom(boltCommandsAtom);
  const [picked, setPicked] = useState<string | null>(null);
  const cmd = commands.find((c) => c.id === picked) ?? commands[0] ?? null;

  const add = () => {
    const c: BoltCommand = { id: newId("cmd"), name: "New command", keyword: "", targets: ["t1"], script: "" };
    setCommands([...commands, c]);
    setPicked(c.id);
  };

  return (
    <div className="absolute inset-0 flex" style={{ display: visible ? "flex" : "none", background: "var(--theme-bg)" }}>
      <div className="flex-shrink-0 flex flex-col gap-0.5 overflow-y-auto py-3 px-2" style={{ width: 200, borderRight: "1px solid var(--theme-border)" }}>
        <span className="px-1 pb-1 text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
          Bolt commands
        </span>
        {commands.map((c) => (
          <div
            key={c.id}
            onClick={() => setPicked(c.id)}
            className="flex flex-col px-2 py-1 rounded-[3px] cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ background: cmd?.id === c.id ? "var(--theme-bg-surface)" : undefined }}
          >
            <span className="text-xs truncate" style={{ color: "var(--theme-fg)" }}>
              {c.name || "Untitled"}
            </span>
            <span className="text-[10px] truncate" style={{ color: "var(--theme-accent)" }}>
              {c.keyword || "no keyword"}
            </span>
          </div>
        ))}
        <button onClick={add} className="mt-1 flex items-center gap-1 px-2 py-1 rounded text-xs cursor-pointer hover:bg-[var(--theme-bg-hover)]" style={{ color: "var(--theme-fg-muted)" }}>
          <PlusIcon size={11} /> New command
        </button>
      </div>
      <div className="flex-1 min-w-0 overflow-y-auto">
        {cmd ? (
          <Editor
            key={cmd.id}
            cmd={cmd}
            set={(c) => setCommands(commands.map((x) => (x.id === c.id ? c : x)))}
            remove={() => setCommands(commands.filter((x) => x.id !== cmd.id))}
          />
        ) : (
          <div className="p-4 text-xs" style={{ color: "var(--theme-fg-faint)" }}>
            No Bolt commands yet. Create one, give it a keyword, and run it from the Board.
          </div>
        )}
      </div>
    </div>
  );
};

export const BoltPageMenu: React.FC = () => {
  const [open, setOpen] = useState(false);
  const enter = useSetAtom(enterFleetAtom);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={ref} className="relative flex items-center px-1 flex-shrink-0">
      <button title="Add a page" onClick={() => setOpen(!open)} className="p-1 rounded cursor-pointer hover:bg-[var(--theme-bg-hover)]" style={{ color: "var(--theme-fg-muted)" }}>
        <PlusIcon size={14} />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 rounded-md shadow-lg py-1 min-w-[140px]" style={{ background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}>
          {([["fleet", "Board"], ["boltManager", "Bolt manager"]] as const).map(([page, name]) => (
            <button
              key={page}
              onClick={() => {
                enter(page);
                setOpen(false);
              }}
              className="w-full px-3 py-1.5 text-left text-xs cursor-pointer hover:bg-[var(--theme-bg-hover)]"
              style={{ color: "var(--theme-fg)" }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
