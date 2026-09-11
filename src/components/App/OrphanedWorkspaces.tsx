import React, { useEffect, useRef, useState } from "react";
import { XIcon } from "@phosphor-icons/react";
import { StackCaret } from "../StackCaret";

export interface OrphanedWorkspace {
  path: string;
  name: string;
  count: number;
}

interface OrphanedWorkspacesProps {
  orphans: OrphanedWorkspace[];
  onOpen: (path: string, name: string) => void;
  onClose: (path: string, name: string) => void;
}

export const OrphanedWorkspaces: React.FC<OrphanedWorkspacesProps> = ({ orphans, onOpen, onClose }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Fixed positioning, opening downward from the row: it sits in the scrollable
  // workspace list, whose overflow clip would hide an absolutely-positioned menu.
  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ left: r.left, top: r.bottom + 6 });
    setOpen(true);
  };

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
    <div className="relative mx-1 mb-2 [-webkit-app-region:no-drag]" data-hint-group="sidebar-chrome" ref={ref}>
      <button
        onClick={toggle}
        title={`${orphans.length} open ${orphans.length === 1 ? "directory" : "directories"} not open as a tab`}
        className="group w-full flex items-center gap-2 rounded-md p-2 cursor-pointer transition-colors"
        style={{ background: "rgba(0, 0, 0, 0.22)", color: "var(--theme-fg-muted)" }}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--theme-bg-hover)")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "rgba(0, 0, 0, 0.22)")}
      >
        <StackCaret open={open} size={14} />
        <span className="truncate flex-1 text-left text-sm">Open Directories</span>
        <span
          className="flex h-4 min-w-4 items-center justify-center rounded px-1 text-[10px] font-medium flex-shrink-0"
          style={{ background: "var(--theme-bg-surface)", border: "1px solid var(--theme-border)", color: "var(--theme-fg-muted)" }}
        >
          {orphans.length}
        </span>
      </button>
      {open && pos && (
        <div
          data-hint-group="overlay"
          className="fixed z-50 min-w-[200px] max-w-[340px] rounded-md shadow-lg py-1 dropdown-animate-in"
          style={{ left: pos.left, top: pos.top, background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}
        >
          <div
            className="px-2 py-1 text-[10px] uppercase tracking-wide"
            style={{ color: "var(--theme-fg-faint)" }}
          >
            Open directories
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {orphans.map((o) => (
              <div
                key={o.path}
                className="group flex w-full items-center gap-2 px-2 py-1 transition-colors hover:bg-[var(--theme-bg-hover)]"
              >
                <button
                  onClick={() => {
                    onOpen(o.path, o.name);
                    setOpen(false);
                  }}
                  title={o.path}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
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
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose(o.path, o.name);
                  }}
                  title={`Close all files & terminals in ${o.name}`}
                  className="flex-shrink-0 rounded p-0.5 opacity-0 transition-all cursor-pointer group-hover:opacity-100 hover:bg-[var(--theme-bg-surface)]"
                  style={{ color: "var(--theme-fg-muted)" }}
                >
                  <XIcon size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
