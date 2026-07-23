export function BuildSdkTab() {
  return (
    <div
      className="flex flex-col items-center justify-center h-full w-full select-none"
      style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}
    >
      <div className="text-2xl font-semibold tracking-wide">The Forge</div>
      <div className="mt-1 text-sm" style={{ color: "var(--theme-fg-faint)" }}>
        Build a Claude agent from your tools, skills, and subagents.
      </div>
    </div>
  );
}
