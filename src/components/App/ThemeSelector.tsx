import React, { useEffect, useRef, useState } from "react";
import { useAtom } from "jotai";
import { PaintBrushIcon, CaretDownIcon } from "@phosphor-icons/react";
import { themeAtom } from "../../stores/themeStore";
import { THEME_REGISTRY } from "../../services/monaco/monacoSetup";

export const ThemeSelector: React.FC = () => {
  const [theme, setTheme] = useAtom(themeAtom);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
        setFilter("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  useEffect(() => {
    if (open) filterRef.current?.focus();
  }, [open]);

  const entries = Object.entries(THEME_REGISTRY);
  const filtered = entries.filter(
    ([key]) => key !== theme && THEME_REGISTRY[key].label.toLowerCase().includes(filter.toLowerCase())
  );

  const currentLabel = THEME_REGISTRY[theme]?.label ?? theme;

  return (
    <div className="flex-shrink-0 flex items-center relative" ref={dropdownRef}>
      <button
        onClick={() => { setOpen(!open); setFilter(""); }}
        className="[-webkit-app-region:no-drag] flex items-center gap-1 text-amber-400 mx-1 px-2 py-0.5 bg-neutral-900 rounded-md hover:bg-neutral-800 transition-colors cursor-pointer"
      >
        <PaintBrushIcon size={12} />
        <span className="text-xs">{currentLabel}</span>
        <CaretDownIcon size={10} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="[-webkit-app-region:no-drag] absolute top-full right-0 mt-1 w-56 bg-zinc-900 border border-zinc-700 rounded-md shadow-xl z-50 overflow-hidden">
          <div className="p-1.5 border-b border-zinc-700">
            <input
              ref={filterRef}
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setOpen(false);
                  setFilter("");
                } else if (e.key === "Enter" && filtered.length > 0) {
                  setTheme(filtered[0][0]);
                  setOpen(false);
                  setFilter("");
                }
              }}
              placeholder="Filter themes..."
              className="w-full bg-zinc-800 text-neutral-200 text-xs px-2 py-1 rounded outline-none placeholder-neutral-500"
            />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-xs text-neutral-500">No themes found</div>
            ) : (
              filtered.map(([key, { label }]) => (
                <button
                  key={key}
                  onClick={() => {
                    setTheme(key);
                    setOpen(false);
                    setFilter("");
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  <span className="text-neutral-200 truncate">{label}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
