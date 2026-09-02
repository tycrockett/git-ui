import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { error: Error | null };

// Without this, one throwing panel unmounts the whole React tree and leaves a white
// window with no clue as to which panel did it.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Panel crashed:", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-8 text-center">
        <div className="text-[12px]" style={{ color: "var(--theme-error)" }}>
          {error.message || "This panel crashed."}
        </div>
        <button
          onClick={() => this.setState({ error: null })}
          className="text-[11px] px-2 py-1 rounded cursor-pointer"
          style={{ color: "var(--theme-fg-muted)", border: "1px solid var(--theme-border)" }}
        >
          Try again
        </button>
      </div>
    );
  }
}
