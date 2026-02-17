import React, { useEffect, useRef } from "react";
import { Results } from "../SwitchResults";

interface ResultsDropdownProps {
  open: boolean;
  onClose: () => void;
  inputRef: React.RefObject<HTMLInputElement>;
  query: string;
  settings: any;
  status: any;
  results: any[];
  metadata: any;
}

export const ResultsDropdown: React.FC<ResultsDropdownProps> = ({
  open,
  onClose,
  inputRef,
  query,
  settings,
  status,
  results,
  metadata,
}) => {
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        dropdownRef.current?.contains(target) ||
        inputRef.current?.contains(target)
      ) {
        return;
      }
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose, inputRef]);

  if (!open || results.length === 0) return null;

  return (
    <div
      ref={dropdownRef}
      className="absolute top-full right-0 z-50 max-h-[60vh] overflow-y-auto backdrop-blur-sm shadow-2xl rounded-md"
      style={{ width: 450, background: "color-mix(in srgb, var(--theme-bg-widget), black 20%)", boxShadow: "0 8px 30px rgba(0,0,0,0.4)", WebkitAppRegion: "no-drag" } as React.CSSProperties}
    >
      <div className="p-2">
        <Results
          query={query}
          settings={settings}
          status={status}
          results={results}
          key={results[0]?.id}
          metadata={metadata}
        />
      </div>
    </div>
  );
};
