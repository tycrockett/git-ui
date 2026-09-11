import clsx from "clsx";
import React from "react";
import { useAtomValue } from "jotai";
import { commandHistoryAtom } from "../../stores/commandHistoryStore";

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
  const history = useAtomValue(commandHistoryAtom);
  const suggestion = cmd ? history.find((c) => c.startsWith(cmd) && c !== cmd) : undefined;

  // ArrowRight accepts only from the end of the line, so it still moves the
  // caret when you're editing mid-string.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      suggestion &&
      e.key === "ArrowRight" &&
      e.currentTarget.selectionStart === cmd.length &&
      e.currentTarget.selectionEnd === cmd.length
    ) {
      e.preventDefault();
      onChange({ target: { value: suggestion } } as React.ChangeEvent<HTMLInputElement>);
      return;
    }
    onKeyDown?.(e);
  };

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
      {suggestion && (
        <div
          className="absolute inset-0 z-10 flex items-center px-2 pointer-events-none"
          style={{ fontFamily: '"JetBrains Mono", monospace', whiteSpace: "pre" }}
        >
          <span style={{ visibility: "hidden" }}>{cmd}</span>
          <span style={{ color: "var(--theme-fg-muted)", opacity: 0.55 }}>
            {suggestion.slice(cmd.length)}
          </span>
        </div>
      )}
      <input
        ref={inputRef}
        disabled={loading}
        value={cmd}
        onChange={onChange}
        onKeyDown={handleKeyDown}
        className={clsx(
          "sc-well cursor-text w-full px-2 py-1 outline-none border-none disabled:cursor-not-allowed disabled:animate-pulse",
          loading ? "animate-pulse" : ""
        )}
        style={
          {
            fontFamily: '"JetBrains Mono", monospace',
            caretColor: "var(--theme-accent)",
            caretShape: "block",
            background: "var(--theme-bg-input)",
            color: "var(--theme-fg)",
            textShadow: "1px 1px 0 rgba(0,0,0,0.8)",
          } as React.CSSProperties
        }
      />
    </form>
  );
};
