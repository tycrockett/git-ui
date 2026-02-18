import clsx from "clsx";
import React, { useState } from "react";

interface CommandInputProps {
  cmd: string;
  loading: boolean;
  directory?: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  inputRef: React.RefObject<HTMLInputElement>;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}

export const CommandInput: React.FC<CommandInputProps> = ({
  cmd,
  loading,
  directory,
  onChange,
  onSubmit,
  inputRef,
  onKeyDown,
}) => {
  const [focused, setFocused] = useState(false);
  return (
    <form
      onSubmit={onSubmit}
      className="relative"
      style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
    >
      {!cmd && (
        <div className="absolute inset-0 z-10 flex items-center justify-between px-2 pointer-events-none" style={{ fontFamily: '"JetBrains Mono", monospace', color: "var(--theme-fg-muted)" }}>
          <span className="truncate" style={{ opacity: 0.55, direction: "rtl" }}>
            <bdo dir="ltr">{directory ? directory.replace(/^\/Users\/[^/]+/, "~") : ""}</bdo>
          </span>
          <span className="flex-shrink-0 ml-6">{"\u2318T"}</span>
        </div>
      )}
      <input
        ref={inputRef}
        disabled={loading}
        value={cmd}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className={clsx(
          "cursor-text w-full rounded-md px-2 py-0.5 backdrop-blur-sm outline-none disabled:cursor-not-allowed transition-all duration-200 disabled:animate-pulse",
          loading ? "animate-pulse" : ""
        )}
        style={
          {
            fontFamily: '"JetBrains Mono", monospace',
            caretColor: "var(--theme-accent)",
            caretShape: "block",
            background: "var(--theme-bg-input)",
            color: "var(--theme-fg)",
            border: `1px solid ${focused ? "var(--theme-accent)" : "var(--theme-border)"}`,
            boxShadow: focused ? "0 2px 12px rgba(0, 0, 0, 0.25)" : "none",
            transform: focused ? "translateY(-1px)" : "none",
          } as React.CSSProperties
        }
      />
    </form>
  );
};
