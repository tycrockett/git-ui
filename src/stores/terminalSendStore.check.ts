// npx esbuild src/stores/terminalSendStore.check.ts --bundle --platform=node --banner:js="globalThis.window={};" --outfile=/tmp/send.cjs && node /tmp/send.cjs
import { readiness } from "./terminalSendStore";
import type { TermInfo } from "./editorStore";

const info = (o: Partial<TermInfo>): TermInfo => ({
  status: "idle",
  label: "",
  needsInput: false,
  claudePid: null,
  claudeSessionId: null,
  lastOutputAt: 0,
  ...o,
});

let failed = 0;
const is = (what: string, got: unknown, want: unknown) => {
  if (got !== want) {
    console.error(`FAIL ${what}: got ${got}, want ${want}`);
    failed += 1;
  }
};

is("bare shell at a prompt", readiness(info({ status: "idle" })), "ready");

// The surprising one, and the whole reason a queue is possible: pty:status reports
// claude parked at its own prompt as `working` with a claudePid.
is("claude parked at its prompt", readiness(info({ status: "working", claudePid: 42 })), "ready");

is("claude streaming", readiness(info({ status: "claude", claudePid: 42 })), "busy");
is("some other foreground job", readiness(info({ status: "working", claudePid: null })), "busy");

// needsInput outranks everything: a blocked claude looks idle-ish but a typed line
// would answer its dialog by accident.
is("blocked on a dialog", readiness(info({ status: "working", claudePid: 42, needsInput: true })), "blocked");
is("blocked outranks idle", readiness(info({ status: "idle", needsInput: true })), "blocked");

// A terminal that closed drops out of terminalStatusAtom; its queue must not wait forever.
is("terminal gone", readiness(undefined), "gone");

console.log(failed === 0 ? "terminalSend: ok" : `terminalSend: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
