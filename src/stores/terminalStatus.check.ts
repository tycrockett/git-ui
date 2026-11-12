// npx esbuild src/stores/terminalStatus.check.ts --bundle --platform=node --banner:js="globalThis.window={};" --outfile=/tmp/status.cjs && node /tmp/status.cjs
import { sameTerminalStatus, type TermInfo } from "./editorStore";

const info = (o: Partial<TermInfo> = {}): TermInfo => ({
  status: "idle",
  label: "",
  prompt: null,
  needsInput: false,
  agent: null,
  agentPid: null,
  agentSessionId: null,
  agentResume: null,
  lastOutputAt: 0,
  ...o,
});

let failed = 0;
const is = (what: string, got: boolean, want: boolean) => {
  if (got !== want) {
    console.error(`FAIL ${what}: got ${got}, want ${want}`);
    failed += 1;
  }
};

is("identical", sameTerminalStatus({ a: info() }, { a: info() }), true);

// The whole point: main stamps lastOutputAt every 1.5s tick, and that alone must
// not re-render the sidebar.
is(
  "only lastOutputAt moved",
  sameTerminalStatus({ a: info({ lastOutputAt: 1 }) }, { a: info({ lastOutputAt: 99 }) }),
  true,
);

is("status changed", sameTerminalStatus({ a: info() }, { a: info({ status: "agent" }) }), false);
is("label changed", sameTerminalStatus({ a: info() }, { a: info({ label: "tests" }) }), false);
is("needsInput changed", sameTerminalStatus({ a: info() }, { a: info({ needsInput: true }) }), false);
is("agentPid changed", sameTerminalStatus({ a: info() }, { a: info({ agent: "claude", agentPid: 42 }) }), false);

is("terminal opened", sameTerminalStatus({ a: info() }, { a: info(), b: info() }), false);
is("terminal closed", sameTerminalStatus({ a: info(), b: info() }, { a: info() }), false);

// Same count, different sessions — a length check alone would call these equal.
is("session swapped", sameTerminalStatus({ a: info() }, { b: info() }), false);

console.log(failed === 0 ? "terminalStatus: ok" : `terminalStatus: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
