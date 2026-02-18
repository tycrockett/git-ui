import React, { useEffect, useRef, useState, useCallback } from "react";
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
  onRunCommand?: (cmd: string) => void;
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
  onRunCommand,
}) => {
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const selectedIndexRef = useRef(selectedIndex);
  selectedIndexRef.current = selectedIndex;

  // Reset selection when results change
  useEffect(() => {
    setSelectedIndex(-1);
  }, [results]);

  const getSelectableElements = useCallback(() => {
    if (!dropdownRef.current) return [];
    return Array.from(dropdownRef.current.querySelectorAll<HTMLElement>("[data-selectable]"));
  }, []);

  // Apply/remove highlight styling
  useEffect(() => {
    const items = getSelectableElements();
    items.forEach((el, i) => {
      if (i === selectedIndex) {
        el.style.background = "rgba(0,0,0,0.3)";
        el.scrollIntoView({ block: "nearest" });
      } else {
        el.style.background = "";
      }
    });
  }, [selectedIndex, getSelectableElements]);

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
        return;
      }

      const items = getSelectableElements();
      if (items.length === 0) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setSelectedIndex((prev) => (prev < items.length - 1 ? prev + 1 : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setSelectedIndex((prev) => (prev > 0 ? prev - 1 : items.length - 1));
      } else if (e.key === "Enter" && selectedIndexRef.current >= 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const idx = selectedIndexRef.current;
        items[idx]?.click();
      }
    };

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open, onClose, inputRef, getSelectableElements]);

  // Reset selection on mouse movement inside dropdown
  useEffect(() => {
    if (!open) return;
    const el = dropdownRef.current;
    if (!el) return;
    const handleMouseMove = () => setSelectedIndex(-1);
    el.addEventListener("mousemove", handleMouseMove);
    return () => el.removeEventListener("mousemove", handleMouseMove);
  }, [open]);

  if (!open || results.length === 0) return null;

  return (
    <div
      ref={dropdownRef}
      className="fixed right-2 z-50 max-h-[60vh] overflow-y-auto backdrop-blur-sm shadow-2xl rounded-md"
      style={{ width: 450, background: "var(--theme-bg)", boxShadow: "0 8px 30px rgba(0,0,0,0.6)", border: "1px solid var(--theme-border)", WebkitAppRegion: "no-drag" } as React.CSSProperties}
    >
      <div className="p-2">
        <Results
          query={query}
          settings={settings}
          status={status}
          results={results}
          key={results[0]?.id}
          metadata={metadata}
          onRunCommand={onRunCommand}
        />
      </div>
    </div>
  );
};
