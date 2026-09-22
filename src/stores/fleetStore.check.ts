// npx esbuild src/stores/fleetStore.check.ts --bundle --platform=node --banner:js="globalThis.window={};" --outfile=/tmp/fleet.cjs && node /tmp/fleet.cjs
import { createStore } from "jotai";
import { columnsStateAtom, liveColumnsDirAtom, terminalStatusAtom, FLEET_DIR, type TermInfo } from "./editorStore";
import { pendingSendsAtom } from "./terminalSendStore";
import { fleetPagesAtom, mentionHandles, openFleetPageAtom, parseMentions, sendToPageAtom } from "./fleetStore";

const writes: Array<[string, string]> = [];
(globalThis as any).window = {
  pty: { write: (id: string, data: string) => { writes.push([id, data]); return Promise.resolve(); } },
  store: { write: () => Promise.resolve() },
};

const info = (o: Partial<TermInfo>): TermInfo => ({
  status: "idle",
  label: "",
  needsInput: false,
  claudePid: null,
  lastOutputAt: 0,
  ...o,
});

let failed = 0;
const is = (what: string, got: unknown, want: unknown) => {
  if (got !== want) {
    console.error(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    failed += 1;
  }
};

const store = createStore();
store.set(liveColumnsDirAtom, "/repo/a");
store.set(terminalStatusAtom, { ready: info({ status: "idle" }), busy: info({ status: "claude" }) });

const first = store.set(openFleetPageAtom, { prompt: "run the tests", sessionIds: ["ready", "busy"] });

is("opening a page takes over the columns", store.get(liveColumnsDirAtom), FLEET_DIR);
is("the page is one tab", store.get(columnsStateAtom).groups[0].tabs.length, 1);
is("the tab is the page", store.get(columnsStateAtom).groups[0].tabs[0].id, first);
is("the prompt is the first message", store.get(fleetPagesAtom)[first].messages.join(), "run the tests");

// Every submit is its own page -- unlike the panel modes, there is no singleton to reveal.
const second = store.set(openFleetPageAtom, { prompt: "and again", sessionIds: ["ready"] });
is("a second submit adds a second page", store.get(columnsStateAtom).groups[0].tabs.length, 2);
is("the first page is untouched", store.get(fleetPagesAtom)[first].sessionIds.length, 2);
is("a second switch does not re-park the fleet", store.get(liveColumnsDirAtom), FLEET_DIR);

// --- @mentions ---

const terms = [
  { sessionId: "ready", cwd: "/src/bolt" },
  { sessionId: "busy", cwd: "/src/bolt" },
  { sessionId: "third", cwd: "/src/api", name: "Deploy Box" },
];
const handles = mentionHandles(terms, { "/src/bolt": "bolt", "/src/api": "api" });

is("the repo names the terminal", handles.ready, "bolt");
// Two terminals in one repo would otherwise share a handle and become unaddressable.
is("a second in the same repo is numbered", handles.busy, "bolt-2");
is("a given name wins over the repo", handles.third, "deploy-box");

is("a mention picks its terminal", parseMentions("@bolt-2 ls", handles).sessionIds.join(), "busy");
is("...and comes back out of the text", parseMentions("@bolt-2 ls", handles).body, "ls");
is("two mentions pick two", parseMentions("@bolt @deploy-box hi", handles).sessionIds.join(), "ready,third");
is("...leaving just the message", parseMentions("@bolt @deploy-box hi", handles).body, "hi");
is("no mention means no narrowing", parseMentions("ls -la", handles).sessionIds.length, 0);
// Prose and email addresses have to survive: only a known handle is addressing.
is("an unknown @word is content", parseMentions("mail @nobody now", handles).body, "mail @nobody now");
is("...and narrows nothing", parseMentions("mail @nobody now", handles).sessionIds.length, 0);
is("a mention mid-sentence still counts", parseMentions("run @bolt now", handles).body, "run now");
is("newlines survive the strip", parseMentions("@bolt one\ntwo", handles).body, "one\ntwo");

// --- sending ---

writes.length = 0;
store.set(sendToPageAtom, { pageId: first, text: "status?" });

// queueWrite chains onto a promise per session, so the write lands a microtask later.
const settled = () => new Promise((r) => setTimeout(r, 0));

void (async () => {
  await settled();

  is("a follow-up reaches the ready terminal now", writes.length, 1);
  is("...as a line", writes[0]?.join(" "), "ready status?\r");
  is("the busy one queues instead", store.get(pendingSendsAtom).busy?.join(), "status?");
  is("the follow-up joins the page log", store.get(fleetPagesAtom)[first].messages.length, 2);

  // A mention narrows the send to one terminal instead of the whole page.
  writes.length = 0;
  store.set(pendingSendsAtom, {});
  store.set(sendToPageAtom, { pageId: first, text: "just you", sessionIds: ["ready"] });
  await settled();
  is("a mentioned send reaches only that terminal", writes.length, 1);
  is("...the mentioned one", writes[0]?.[0], "ready");
  is("the unmentioned one queues nothing", store.get(pendingSendsAtom).busy, undefined);

  // A page whose tab was closed keeps no record, and a send to it must not throw.
  writes.length = 0;
  store.set(sendToPageAtom, { pageId: "fleet:gone", text: "nobody" });
  await settled();
  is("a send to a dead page writes nothing", writes.length, 0);

  is("the other page stayed out of it", store.get(fleetPagesAtom)[second].messages.length, 1);

  console.log(failed === 0 ? "PASS" : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
