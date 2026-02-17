import clsx from "clsx";
import React from "react";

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
  return (
    <form
      onSubmit={onSubmit}
      className="relative"
      style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
    >
      {!cmd && (
        <div className="absolute inset-0 z-10 flex items-center justify-between px-2 pointer-events-none" style={{ fontFamily: '"Share Tech Mono", monospace', color: "var(--theme-fg-muted)" }}>
          <span className="truncate" style={{ opacity: 0.55 }}>
            {directory ? directory.replace(/^\/Users\/[^/]+/, "~") : ""}
          </span>
          <span className="flex-shrink-0 ml-1">{"\u2318T"}</span>
        </div>
      )}
      <input
        ref={inputRef}
        disabled={loading}
        value={cmd}
        onChange={onChange}
        onKeyDown={onKeyDown}
        className={clsx(
          "cursor-text w-full rounded-md px-2 py-0.5 backdrop-blur-sm outline-none disabled:cursor-not-allowed transition-all duration-200 disabled:animate-pulse",
          loading ? "animate-pulse" : ""
        )}
        style={
          {
            fontFamily: '"Share Tech Mono", monospace',
            caretColor: "var(--theme-accent)",
            caretShape: "block",
            background: "var(--theme-bg-input)",
            color: "var(--theme-fg)",
            border: "1px solid var(--theme-border)",
          } as React.CSSProperties
        }
      />
    </form>
  );
};
