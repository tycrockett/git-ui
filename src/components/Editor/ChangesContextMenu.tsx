import { useEffect, useRef, useState } from "react";

export type ChangesMenuItem = {
  label: string;
  action: () => void;
  confirm?: string;
};

export function ChangesContextMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: ChangesMenuItem[];
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [armed, setArmed] = useState<string | null>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      className="fixed z-50 dropdown-animate-in"
      style={{ left: x, top: y, minWidth: 180, maxWidth: 420 }}
    >
      <div
        className="rounded-md py-1 shadow-lg max-h-96 overflow-y-auto"
        style={{
          background: "var(--theme-bg-surface)",
          border: "1px solid var(--theme-border)",
        }}
      >
        {items.map((item) => {
          const isArmed = armed === item.label;
          return (
            <button
              key={item.label}
              className="w-full text-left px-3 py-1.5 text-xs cursor-pointer truncate transition-colors hover:bg-[var(--theme-bg-hover)]"
              style={{ color: isArmed ? "var(--theme-error, #e06c75)" : "var(--theme-fg-muted)" }}
              onClick={() => {
                if (item.confirm && !isArmed) {
                  setArmed(item.label);
                  return;
                }
                item.action();
                onClose();
              }}
            >
              {isArmed ? item.confirm : item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
