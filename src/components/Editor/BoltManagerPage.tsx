import React, { useEffect, useRef, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { boltCommandsAtom } from "../../stores/boltCommandStore";
import { enterFleetAtom } from "../../stores/fleetStore";
import {
  IN_APP_ACTIONS,
  newId,
  newNode,
  type BoltCommand,
  type BoltNode,
  type FetchType,
  type InAppAction,
  type NodeKind,
} from "../../services/boltCommands/types";

const KINDS: NodeKind[] = ["in-app", "fetch", "send", "for-each", "if", "approve"];
const TYPES: FetchType[] = ["string", "string[]", "number", "boolean"];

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

const Text: React.FC<{ value: string; onChange: (v: string) => void; placeholder?: string; area?: boolean }> = ({
  value,
  onChange,
  placeholder,
  area,
}) =>
  area ? (
    <textarea rows={2} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={`${inputCls} resize-y`} style={inputStyle} />
  ) : (
    <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={inputCls} style={inputStyle} />
  );

function Pick<T extends string>({ value, options, onChange, labels }: { value: T; options: T[]; onChange: (v: T) => void; labels?: Record<string, string> }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)} className={inputCls} style={inputStyle}>
      {options.map((o) => (
        <option key={o} value={o}>
          {labels?.[o] ?? o}
        </option>
      ))}
    </select>
  );
}

const NodeFields: React.FC<{ node: BoltNode; set: (n: BoltNode) => void }> = ({ node, set }) => {
  switch (node.kind) {
    case "in-app":
      return (
        <>
          <Field label="Action">
            <Pick<InAppAction>
              value={node.action}
              options={Object.keys(IN_APP_ACTIONS) as InAppAction[]}
              labels={Object.fromEntries(Object.entries(IN_APP_ACTIONS).map(([k, v]) => [k, v.label]))}
              onChange={(action) => set({ ...node, action })}
            />
          </Field>
          <div className="flex gap-2">
            {IN_APP_ACTIONS[node.action].args.map((k) => (
              <Field key={k} label={k}>
                <Text value={node.args[k] ?? ""} placeholder={k === "target" ? "t1" : k === "branches" ? "{names}" : ""} onChange={(v) => set({ ...node, args: { ...node.args, [k]: v } })} />
              </Field>
            ))}
          </div>
        </>
      );
    case "fetch":
      return (
        <>
          <div className="flex gap-2">
            <Field label="Ask">
              <Text value={node.target} placeholder="t1" onChange={(target) => set({ ...node, target })} />
            </Field>
            <Field label="Into var">
              <Text value={node.into} placeholder="names" onChange={(into) => set({ ...node, into: into.replace(/[^\w.-]/g, "") })} />
            </Field>
            <Field label="As">
              <Pick value={node.as} options={TYPES} onChange={(as) => set({ ...node, as })} />
            </Field>
            <Field label="Mode">
              <Pick value={node.mode} options={["fork", "live"]} labels={{ fork: "fork (off-screen)", live: "live session" }} onChange={(mode) => set({ ...node, mode })} />
            </Field>
          </div>
          <Field label="Question">
            <Text area value={node.prompt} placeholder="get the worktree names" onChange={(prompt) => set({ ...node, prompt })} />
          </Field>
        </>
      );
    case "send":
      return (
        <div className="flex gap-2">
          <Field label="To">
            <Text value={node.target} placeholder="t1" onChange={(target) => set({ ...node, target })} />
          </Field>
          <Field label="Text">
            <Text value={node.text} placeholder="/implement all" onChange={(text) => set({ ...node, text })} />
          </Field>
        </div>
      );
    case "for-each":
      return (
        <>
          <div className="flex gap-2">
            <Field label="Over (string[] var)">
              <Text value={node.over} placeholder="names" onChange={(over) => set({ ...node, over })} />
            </Field>
            <Field label="Item var">
              <Text value={node.item} placeholder="item" onChange={(item) => set({ ...node, item: item.replace(/[^\w.-]/g, "") })} />
            </Field>
          </div>
          <NodeList nodes={node.body} set={(body) => set({ ...node, body })} title="Each" />
        </>
      );
    case "if":
      return (
        <>
          <div className="flex gap-2">
            <Field label="Var">
              <Text value={node.var} placeholder="blocker" onChange={(v) => set({ ...node, var: v })} />
            </Field>
            <Field label="Is">
              <Pick value={node.op} options={["not-empty", "empty", "equals"]} onChange={(op) => set({ ...node, op })} />
            </Field>
            {node.op === "equals" && (
              <Field label="Value">
                <Text value={node.value} onChange={(value) => set({ ...node, value })} />
              </Field>
            )}
          </div>
          <NodeList nodes={node.then} set={(then) => set({ ...node, then })} title="Then" />
          <NodeList nodes={node.else} set={(els) => set({ ...node, else: els })} title="Else" />
        </>
      );
    case "approve":
      return (
        <Field label="Say">
          <Text value={node.say} placeholder="Merge the PR, then continue." onChange={(say) => set({ ...node, say })} />
        </Field>
      );
  }
};

const NodeList: React.FC<{ nodes: BoltNode[]; set: (n: BoltNode[]) => void; title?: string }> = ({ nodes, set, title }) => {
  const [adding, setAdding] = useState<NodeKind>("fetch");
  const move = (i: number, d: number) => {
    const next = [...nodes];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    set(next);
  };
  return (
    <div className={`flex flex-col gap-2 ${title ? "pl-3" : ""}`} style={title ? { borderLeft: "2px solid var(--theme-border)" } : undefined}>
      {title && (
        <span className="text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
          {title}
        </span>
      )}
      {nodes.map((node, i) => (
        <div key={node.id} className="flex flex-col gap-2 rounded-md p-2" style={{ border: "1px solid var(--theme-border)" }}>
          <div className="flex items-center gap-2">
            <span className="text-[10px] w-4 text-right" style={{ color: "var(--theme-fg-faint)" }}>
              {i + 1}
            </span>
            <div className="w-32">
              <Pick value={node.kind} options={KINDS} onChange={(k) => set(nodes.map((n) => (n.id === node.id ? { ...newNode(k), id: node.id } : n)))} />
            </div>
            <span className="flex-1" />
            {[
              { Icon: ArrowUpIcon, on: () => move(i, -1), off: i === 0, t: "Move up" },
              { Icon: ArrowDownIcon, on: () => move(i, 1), off: i === nodes.length - 1, t: "Move down" },
              { Icon: TrashIcon, on: () => set(nodes.filter((n) => n.id !== node.id)), off: false, t: "Remove" },
            ].map(({ Icon, on, off, t }) => (
              <button key={t} title={t} disabled={off} onClick={on} className="p-1 rounded cursor-pointer disabled:opacity-30 disabled:cursor-default hover:bg-[var(--theme-bg-hover)]" style={{ color: "var(--theme-fg-muted)" }}>
                <Icon size={12} />
              </button>
            ))}
          </div>
          <NodeFields node={node} set={(n) => set(nodes.map((x) => (x.id === node.id ? n : x)))} />
        </div>
      ))}
      <div className="flex items-center gap-2">
        <div className="w-32">
          <Pick value={adding} options={KINDS} onChange={setAdding} />
        </div>
        <button onClick={() => set([...nodes, newNode(adding)])} className="flex items-center gap-1 px-2 py-1 rounded text-xs cursor-pointer hover:bg-[var(--theme-bg-hover)]" style={{ color: "var(--theme-fg-muted)", border: "1px dashed var(--theme-border)" }}>
          <PlusIcon size={11} /> Add node
        </button>
      </div>
    </div>
  );
};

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
      Run it from the Board as <span style={{ color: "var(--theme-accent)" }}>{cmd.keyword || "keyword"} {cmd.targets.map((t) => `@${t}`).join(" ")}</span>. Use{" "}
      {"{var}"} in any text: {[...cmd.targets, "input"].map((t) => `{${t}}`).join(", ")} and every fetch's var.
    </div>
    <NodeList nodes={cmd.nodes} set={(nodes) => set({ ...cmd, nodes })} />
  </div>
);

export const BoltManagerPage: React.FC<{ visible: boolean }> = ({ visible }) => {
  const [commands, setCommands] = useAtom(boltCommandsAtom);
  const [picked, setPicked] = useState<string | null>(null);
  const cmd = commands.find((c) => c.id === picked) ?? commands[0] ?? null;

  const add = () => {
    const c: BoltCommand = { id: newId("cmd"), name: "New command", keyword: "", targets: ["t1"], nodes: [] };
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
