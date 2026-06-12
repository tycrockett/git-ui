import React, { useEffect, useRef, useState } from "react";
import { StackIcon } from "@phosphor-icons/react";

export interface OrphanedWorkspace {
  path: string;
  name: string;
  count: number;
}

interface OrphanedWorkspacesProps {
  orphans: OrphanedWorkspace[];
  onOpen: (path: string, name: string) => void;
}

export const OrphanedWorkspaces: React.FC<OrphanedWorkspacesProps> = ({ orphans, onOpen }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (orphans.length === 0) return null;

  return (
    <div className="relative [-webkit-app-region:no-drag]" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        title={`${orphans.length} hidden ${orphans.length === 1 ? "directory" : "directories"} with open files or terminals`}
        className="flex items-center gap-1 rounded-md px-1.5 py-0.5 cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
        style={{ color: "var(--theme-fg-muted)" }}
      >
        <StackIcon size={16} />
        <span className="text-[11px]">{orphans.length}</span>
      </button>
      {open && (
        <div
          className="absolute left-0 top-full z-50 mt-1 min-w-[200px] max-w-[340px] rounded-md shadow-lg py-1 dropdown-animate-in"
          style={{ background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}
        >
          <div
            className="px-2 py-1 text-[10px] uppercase tracking-wide"
            style={{ color: "var(--theme-fg-faint)" }}
          >
            Hidden directories
          </div>
          {orphans.map((o) => (
            <button
              key={o.path}
              onClick={() => {
                onOpen(o.path, o.name);
                setOpen(false);
              }}
              title={o.path}
              className="flex w-full items-center gap-2 px-2 py-1 text-left cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
            >
              <span
                className="flex h-4 min-w-4 items-center justify-center rounded px-1 text-[10px] font-medium flex-shrink-0"
                style={{
                  background: "var(--theme-bg-surface)",
                  border: "1px solid var(--theme-border)",
                  color: "var(--theme-fg-muted)",
                }}
              >
                {o.count}
              </span>
              <span className="truncate text-sm" style={{ color: "var(--theme-fg)" }}>
                {o.name}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
