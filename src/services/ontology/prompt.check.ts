// npx esbuild src/services/ontology/prompt.check.ts --bundle --platform=node --outfile=/tmp/op.cjs && node /tmp/op.cjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { bracketedPaste, buildAskPrompt, forkCommand, shellQuote } from "./prompt";
import { emptyRecord, relationshipId, type OntologyRecord } from "./types";

const record: OntologyRecord = {
  ...emptyRecord(),
  containers: {
    "carrier-submission": {
      id: "carrier-submission",
      name: "Carrier Submission",
      purpose: "Get a quote to a carrier",
      reasoning: "One outcome, one change surface",
      parentId: null,
      componentIds: ["submitquote"],
      ports: [
        { id: "p1", direction: "in", name: "Quote Request", state: "discovered", componentIds: [] },
        { id: "p2", direction: "out", name: "Quote Received", state: "discovered", componentIds: [] },
      ],
      state: "hardened",
      sessionId: null,
      updatedAt: 0,
    },
  },
  components: {
    submitquote: {
      id: "submitquote",
      type: "function",
      name: "submitQuote()",
      description: "Posts the quote",
      state: "implemented",
      parentId: null,
      codeReferences: [{ path: "src/quote.ts", line: 42 }],
      metadata: { owner: "quoting" },
      sessionId: null,
      updatedAt: 0,
    },
    carrier_quotes: {
      id: "carrier_quotes",
      type: "db_table",
      name: "carrier_quotes",
      state: "discovered",
      parentId: null,
      codeReferences: [],
      metadata: {},
      sessionId: null,
      updatedAt: 0,
    },
  },
  relationships: {
    [relationshipId("submitquote", "writes", "carrier_quotes")]: {
      id: relationshipId("submitquote", "writes", "carrier_quotes"),
      source: "submitquote",
      target: "carrier_quotes",
      type: "writes",
      state: "discovered",
      sessionId: null,
    },
  },
};

const one = buildAskPrompt(record, ["submitquote"], "  why does this retry?  ");
// The id is what a later tool call has to name, so it travels with the name.
assert.match(one, /Component: submitQuote\(\) \(submitquote\) \[implemented\] -- Function/);
assert.match(one, /Code: src\/quote\.ts:42/);
assert.match(one, /Wired: writes carrier_quotes/);
assert.match(one, /Metadata: owner=quoting/);
// The question is last and on its own, or it reads as more background.
assert.ok(one.trimEnd().endsWith("Question:\nwhy does this retry?"));
assert.match(one, /selected one thing/);
assert.match(one, /leave the graph as it is/);

const both = buildAskPrompt(record, ["carrier-submission", "submitquote"], "how do these two meet?");
assert.match(both, /selected 2 things/);
assert.match(both, /Container: Carrier Submission \(carrier-submission\) \[hardened\]/);
assert.match(both, /Purpose: Get a quote to a carrier/);
assert.match(both, /In: Quote Request/);
assert.match(both, /Out: Quote Received/);
assert.match(both, /Holds: submitQuote\(\) \(Function\)/);
// An incoming relationship reads from the selection's side, not the other way round.
assert.match(buildAskPrompt(record, ["carrier_quotes"], "q"), /Wired: submitquote writes this/);

// An id that is not in the graph cannot add context, so the question stands alone.
assert.equal(buildAskPrompt(record, ["ghost"], "q"), "q");

// The quoting is handed to a real shell, so a real shell decides whether it is right.
for (const nasty of ["it's fine", "`whoami`", '$(echo hi) "q"', "a\nb"]) {
  const out = execFileSync("/bin/sh", ["-c", `printf %s ${shellQuote(nasty)}`], { encoding: "utf8" });
  assert.equal(out, nasty);
}
assert.match(forkCommand("abc", "hi"), /^claude --resume 'abc' --fork-session 'hi'$/);
assert.equal(bracketedPaste("x"), "\x1b[200~x\x1b[201~");

console.log("prompt.check ok");
