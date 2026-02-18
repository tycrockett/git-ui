import { useEffect, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";

interface InteractiveTerminalProps {
  sessionId: string;
}

export const InteractiveTerminal = ({ sessionId }: InteractiveTerminalProps) => {
  const [output, setOutput] = useState<string>("");
  const [input, setInput] = useState<string>("");
  const [isActive, setIsActive] = useState<boolean>(true);
  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Set up output listener
    const removeOutputListener = window.cli.interactive.onOutput(
      (data: { sessionId: string; data: string; type: string }) => {
        if (data.sessionId === sessionId) {
          setOutput((prev) => prev + data.data);
        }
      }
    );

    // Set up closed listener
    const removeClosedListener = window.cli.interactive.onClosed(
      (data: { sessionId: string; code: number }) => {
        if (data.sessionId === sessionId) {
          setIsActive(false);
        }
      }
    );

    // Auto-focus input
    inputRef.current?.focus();

    // Cleanup on unmount
    return () => {
      removeOutputListener();
      removeClosedListener();
      // Kill the process if component unmounts
      window.cli.interactive.kill(sessionId).catch(() => {
        // Ignore errors if process already terminated
      });
    };
  }, [sessionId]);

  // Auto-scroll to bottom when output changes
  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [output]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isActive || !input.trim()) return;

    const inputToSend = input + "\n";
    setInput("");
    try {
      await window.cli.interactive.input(sessionId, inputToSend);
    } catch (error: any) {
      setOutput((prev) => prev + `\nError sending input: ${error.message}\n`);
    }
  };

  const handleKill = async () => {
    try {
      await window.cli.interactive.kill(sessionId);
      setIsActive(false);
    } catch (error: any) {
      setOutput((prev) => prev + `\nError killing process: ${error.message}\n`);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-[300px] max-h-[500px]">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div
            className={`w-2 h-2 rounded-full ${
              isActive ? "bg-green-500" : "bg-red-500"
            }`}
          />
          <span className="text-xs text-neutral-400">
            {isActive ? "Active" : "Terminated"}
          </span>
        </div>
        <button
          onClick={handleKill}
          className="text-neutral-400 hover:text-neutral-200 hover:bg-[var(--theme-bg-hover)] p-0.5 cursor-pointer transition-colors"
          style={{ borderRadius: 4 }}
          title="Kill process"
        >
          <X size={16} />
        </button>
      </div>
      <div
        ref={outputRef}
        className="flex-1 bg-zinc-900 rounded-md p-3 overflow-y-auto font-mono text-sm text-neutral-200 whitespace-pre-wrap mb-2 border border-zinc-700"
      >
        {output || (
          <span className="text-neutral-500">Waiting for output...</span>
        )}
      </div>
      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={!isActive}
          placeholder={isActive ? "Type command and press Enter..." : "Process terminated"}
          className="flex-1 bg-zinc-900 border border-zinc-700 rounded-md px-3 py-2 text-sm text-neutral-200 placeholder-neutral-500 focus:outline-none focus:border-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <button
          type="submit"
          disabled={!isActive || !input.trim()}
          className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 disabled:bg-zinc-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm rounded-md transition-colors"
        >
          Send
        </button>
      </form>
    </div>
  );
};
