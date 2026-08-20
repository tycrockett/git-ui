import React, { useEffect, useRef, useState, useCallback } from "react";
import { getDefaultStore } from "jotai";
import { Results } from "../SwitchResults";
import { CommandInput } from "./CommandInput";
import { commandHistoryAtom, recallAt, clampIndex } from "../../stores/commandHistoryStore";

interface ResultsDropdownProps {
  open: boolean;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
  cmd: string;
  loading: boolean;
  directory?: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onRecall: (value: string) => void;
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
  triggerRef,
  cmd,
  loading,
  directory,
  onChange,
  onSubmit,
  onRecall,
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
  const [inputFocused, setInputFocused] = useState(false);

  // Terminal-style history walk. -1 is the draft line the user was typing; the
  // prefix is locked when the walk starts so recalling doesn't narrow it further.
  const cmdRef = useRef(cmd);
  cmdRef.current = cmd;
  const historyIndexRef = useRef(-1);
  const draftRef = useRef("");
  const prefixRef = useRef("");
  const recalledRef = useRef<string | null>(null);

  // Any edit that isn't ours ends the walk
  useEffect(() => {
    if (cmd !== recalledRef.current) historyIndexRef.current = -1;
  }, [cmd]);

  // The component returns null when closed but keeps its refs, so reset by hand
  useEffect(() => {
    historyIndexRef.current = -1;
    recalledRef.current = null;
  }, [open]);

  // Reset selection when results change
  useEffect(() => {
    setSelectedIndex(-1);
  }, [results]);

  // Focus the input when the dropdown opens
  useEffect(() => {
    if (open) {
      const id = requestAnimationFrame(() => inputRef.current?.focus());
      return () => cancelAnimationFrame(id);
    }
  }, [open, inputRef]);

  // Result cards flash on mount; stamped on open so reopening with stale
  // results doesn't re-flash them. A ref, not state — reading it must not render.
  // ponytail: 100ms backdate, not a per-result "is new" flag. The palette often
  // opens *because* a result arrived (reportError stamps its id, then onError
  // opens us), so that id lands a hair before this stamp and would never flash.
  // Ceiling: reopening within 100ms of a result re-flashes it — not hand-reachable.
  const openedAt = useRef(0);
  if (!open) openedAt.current = 0;
  else if (!openedAt.current) openedAt.current = Date.now() - 100;

  // Track input focus so the container can mirror the focused border style
  useEffect(() => {
    if (!open) return;
    const input = inputRef.current;
    if (!input) return;
    const onFocus = () => setInputFocused(true);
    const onBlur = () => setInputFocused(false);
    setInputFocused(document.activeElement === input);
    input.addEventListener("focus", onFocus);
    input.addEventListener("blur", onBlur);
    return () => {
      input.removeEventListener("focus", onFocus);
      input.removeEventListener("blur", onBlur);
    };
  }, [open, inputRef]);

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
        triggerRef?.current?.contains(target)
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

      // No rows to navigate — the arrows belong to command history instead
      if (items.length === 0) {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        const history = getDefaultStore().get(commandHistoryAtom);
        if (history.length === 0) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (historyIndexRef.current === -1) {
          draftRef.current = cmdRef.current;
          prefixRef.current = cmdRef.current;
        }
        const step = e.key === "ArrowUp" ? 1 : -1;
        const next = clampIndex(history, prefixRef.current, historyIndexRef.current + step);
        historyIndexRef.current = next;
        const value =
          next === -1 ? draftRef.current : recallAt(history, prefixRef.current, next) ?? draftRef.current;
        recalledRef.current = value;
        onRecall(value);
        return;
      }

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
  }, [open, onClose, triggerRef, getSelectableElements, onRecall]);

  // Reset selection on mouse movement inside dropdown
  useEffect(() => {
    if (!open) return;
    const el = dropdownRef.current;
    if (!el) return;
    const handleMouseMove = () => setSelectedIndex(-1);
    el.addEventListener("mousemove", handleMouseMove);
    return () => el.removeEventListener("mousemove", handleMouseMove);
  }, [open]);

  if (!open) return null;

  return (
    <div
      ref={dropdownRef}
      data-hint-group="palette"
      className="fixed left-1/2 z-50 flex flex-col rounded-md transition-all duration-200"
      style={{
        width: 450,
        top: "10vh",
        maxHeight: "80vh",
        background: "var(--theme-bg)",
        border: `1px solid ${inputFocused ? "var(--theme-accent)" : "var(--theme-border)"}`,
        boxShadow: inputFocused
          ? "0 12px 40px rgba(0, 0, 0, 0.7), 0 2px 12px rgba(0, 0, 0, 0.25)"
          : "0 8px 30px rgba(0, 0, 0, 0.6)",
        transform: inputFocused
          ? "translateX(-50%) translateY(-1px)"
          : "translateX(-50%)",
        WebkitAppRegion: "no-drag",
      } as React.CSSProperties}
    >
      {loading && <span aria-hidden className="charge-sweep" />}
      <div className="p-2 flex-shrink-0">
        <CommandInput
          cmd={cmd}
          loading={loading}
          directory={directory}
          onChange={onChange}
          onSubmit={onSubmit}
          inputRef={inputRef}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              onClose();
            }
          }}
        />
      </div>
      {results.length > 0 && (
        <div className="flex-1 overflow-y-auto p-2 pt-0">
          <Results
            since={openedAt.current}
            query={query}
            settings={settings}
            status={status}
            results={results}
            metadata={metadata}
            onRunCommand={onRunCommand}
          />
        </div>
      )}
    </div>
  );
};
