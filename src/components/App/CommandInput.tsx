import clsx from "clsx";
import React from "react";

interface CommandInputProps {
  cmd: string;
  loading: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  inputRef: React.RefObject<HTMLInputElement>;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}

export const CommandInput: React.FC<CommandInputProps> = ({
  cmd,
  loading,
  onChange,
  onSubmit,
  inputRef,
  onKeyDown,
}) => {
  return (
    <form
      onSubmit={onSubmit}
      style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
    >
      <input
        ref={inputRef}
        disabled={loading}
        value={cmd}
        onChange={onChange}
        onKeyDown={onKeyDown}
        className={clsx(
          "cursor-text w-full rounded-md p-2 py-1 backdrop-blur-sm outline-none disabled:cursor-not-allowed transition-all duration-200 disabled:animate-pulse",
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
