import clsx from "clsx";
import React from "react";

interface CommandInputProps {
  cmd: string;
  loading: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  inputRef: React.RefObject<HTMLInputElement>;
}

export const CommandInput: React.FC<CommandInputProps> = ({
  cmd,
  loading,
  onChange,
  onSubmit,
  inputRef,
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
        className={clsx(
          "cursor-text w-full rounded-md p-2 py-1 bg-neutral-500/50 backdrop-blur-sm text-white outline-none disabled:bg-neutral-600 disabled:cursor-not-allowed transition-all duration-200 disabled:animate-pulse border border-neutral-600",
          loading ? "animate-pulse" : ""
        )}
        style={
          {
            fontFamily: '"Share Tech Mono", monospace',
            caretColor: "#00ffff",
            caretShape: "block",
          } as React.CSSProperties
        }
      />
    </form>
  );
};
