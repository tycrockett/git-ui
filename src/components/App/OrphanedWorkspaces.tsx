import React, { useEffect, useRef, useState } from "react";
import { FolderOpenIcon, XIcon } from "@phosphor-icons/react";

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
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Fixed, opening upward: the left pane clips overflow, which would hide an absolute menu.
  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 348)), bottom: window.innerHeight - r.top + 6 });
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
    <div className="relative flex-shrink-0 [-webkit-app-region:no-drag]" data-hint-group="sidebar-chrome" ref={ref}>
      <button
        onClick={toggle}
        title={`${orphans.length} open ${orphans.length === 1 ? "directory" : "directories"} not open as a tab`}
        className="relative flex items-center justify-center p-1 transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
        style={{
          color: "var(--theme-fg-muted)",
          background: "var(--theme-bg-surface)",
          border: "1px solid var(--theme-border)",
          borderRadius: 6,
        }}
      >
        <FolderOpenIcon size={14} weight="bold" />
        <span
          className="absolute -top-1.5 -right-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 text-[9px] font-medium leading-none"
          style={{ background: "var(--theme-accent)", color: "var(--theme-bg)" }}
        >
          {orphans.length}
        </span>
      </button>
      {open && pos && (
        <div
          data-hint-group="overlay"
          className="fixed z-50 min-w-[200px] max-w-[340px] rounded-md shadow-lg py-1 dropdown-animate-in"
          style={{ left: pos.left, bottom: pos.bottom, background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}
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
