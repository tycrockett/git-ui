import React, { useEffect, useRef } from "react";
import { useAtom } from "jotai";
import { PushPinIcon, XIcon } from "@phosphor-icons/react";
import { pinnedMenuOpenAtom } from "../../stores/directoryStore";
import type { Tab } from "../../types/app";

interface PinnedDirectoriesProps {
  pinned: Tab[];
  currentDirectory: string;
  onOpen: (tab: Tab) => void;
  onUnpin: (tab: Tab) => void;
}

export const PinnedDirectories: React.FC<PinnedDirectoriesProps> = ({
  pinned,
  currentDirectory,
  onOpen,
  onUnpin,
}) => {
  const [open, setOpen] = useAtom(pinnedMenuOpenAtom);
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
  }, [open, setOpen]);

  return (
    <div className="relative [-webkit-app-region:no-drag]" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        title="Pinned directories (⌘0)"
        className="flex items-center justify-center w-6 h-6 rounded-md cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
        style={{ color: open ? "var(--theme-accent)" : "var(--theme-fg-muted)" }}
      >
        <PushPinIcon size={16} weight={open ? "fill" : "regular"} />
      </button>
      {open && (
        <div
          className="absolute left-0 top-full z-50 mt-1 min-w-[220px] max-w-[340px] rounded-md shadow-lg py-1 dropdown-animate-in"
          style={{ background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}
        >
          <div
            className="px-2 py-1 text-[10px] uppercase tracking-wide"
            style={{ color: "var(--theme-fg-faint)" }}
          >
            Pinned
          </div>
          {pinned.length === 0 ? (
            <div className="px-2 py-2 text-xs" style={{ color: "var(--theme-fg-faint)" }}>
              No pinned directories. Right-click a tab to pin it.
            </div>
          ) : (
            <div className="max-h-[60vh] overflow-y-auto">
              {pinned.map((p) => {
                const isActive = currentDirectory === p.path;
                return (
                  <div
                    key={p.path}
                    className="group flex w-full items-center gap-2 px-2 py-1 transition-colors hover:bg-[var(--theme-bg-hover)]"
                  >
                    <button
                      onClick={() => {
                        onOpen(p);
                        setOpen(false);
                      }}
                      title={p.path}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                    >
                      <span
                        className="inline-block rounded-full flex-shrink-0"
                        style={{ width: 8, height: 8, background: p.color || "var(--theme-fg-faint)" }}
                      />
                      <span
                        className="truncate text-sm"
                        style={{
                          color: isActive ? "var(--theme-accent)" : "var(--theme-fg)",
                          fontWeight: isActive ? 600 : 400,
                        }}
                      >
                        {p.name}
                      </span>
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onUnpin(p);
                      }}
                      title={`Unpin ${p.name}`}
                      className="flex-shrink-0 rounded p-0.5 opacity-0 transition-all cursor-pointer group-hover:opacity-100 hover:bg-[var(--theme-bg-surface)]"
                      style={{ color: "var(--theme-fg-muted)" }}
                    >
                      <XIcon size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
