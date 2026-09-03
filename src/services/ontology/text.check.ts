// npx esbuild src/services/ontology/text.check.ts --bundle --platform=node --outfile=/tmp/text.cjs && node /tmp/text.cjs
import assert from "node:assert/strict";
import { humanise, looksLikeCode, nodeText } from "./text";

// What counts as an identifier rather than a phrase.
assert.ok(looksLikeCode("insurance.canopy_pull_event"));
assert.ok(looksLikeCode("CanopyWebhookHandler.handleWebhook"));
assert.ok(looksLikeCode("POST /webhooks/insurance/canopy/events"));
assert.ok(looksLikeCode("_findOrCreateMemberAndQuote"));
assert.ok(looksLikeCode("AutoLobQuoter"));
assert.ok(!looksLikeCode("Pull Intake & Audit"));
assert.ok(!looksLikeCode("Canopy Auto Quoting"));
assert.ok(!looksLikeCode(""));

// The readable half.
assert.equal(humanise("insurance.canopy_pull_event"), "Canopy Pull Event");
assert.equal(humanise("POST /webhooks/insurance/canopy/events"), "Canopy Events");
assert.equal(humanise("CanopyWebhookHandler.handleWebhook"), "Handle Webhook");
assert.equal(humanise("_findOrCreateMemberAndQuote"), "Find Or Create Member And Quote");
assert.equal(humanise("AutoLobQuoter"), "Auto Lob Quoter");
assert.equal(humanise("quote-processing-queue"), "Quote Processing Queue");

// A human name with a symbol behind it: meaning on top, exact identity below.
{
  const t = nodeText({
    name: "Handle Canopy Webhook",
    description: "Audits delivery and decides whether the pull should continue.",
    codeReferences: [{ path: "src/insurance/canopy.ts", line: 42, symbol: "CanopyWebhookHandler.handleWebhook" }],
  });
  assert.equal(t.title, "Handle Canopy Webhook");
  assert.equal(t.identity, "CanopyWebhookHandler.handleWebhook");
  assert.equal(t.purpose, "Audits delivery and decides whether the pull should continue.");
}

// A name that is itself the identifier: it moves down and the title is spelled out.
{
  const t = nodeText({ name: "insurance.canopy_pull_event" });
  assert.equal(t.title, "Canopy Pull Event");
  assert.equal(t.identity, "insurance.canopy_pull_event");
  assert.equal(t.purpose, null);
}

// The model's own name beats a symbol from a code reference.
{
  const t = nodeText({
    name: "insurance.canopy_pull_event",
    codeReferences: [{ path: "db/schema.sql", symbol: "canopy_pull_event" }],
  });
  assert.equal(t.identity, "insurance.canopy_pull_event");
}

// metadata.identifier beats everything.
{
  const t = nodeText({
    name: "Handle Canopy Webhook",
    metadata: { identifier: "POST /webhooks/insurance/canopy/events" },
    codeReferences: [{ path: "a.ts", symbol: "Handler.handle" }],
  });
  assert.equal(t.identity, "POST /webhooks/insurance/canopy/events");
  assert.equal(t.title, "Handle Canopy Webhook");
}

// Nothing but a name: no placeholder, no dash, no empty line.
{
  const t = nodeText({ name: "Quote Attribution" });
  assert.equal(t.title, "Quote Attribution");
  assert.equal(t.identity, null);
  assert.equal(t.purpose, null);
}

// A file reference is the last resort, and it names the file rather than the path.
{
  const t = nodeText({ name: "Quote Attribution", codeReferences: [{ path: "src/deep/nested/quote.ts", line: 9 }] });
  assert.equal(t.identity, "quote.ts:9");
}

// The identity line never repeats the title.
{
  const t = nodeText({ name: "Canopy Pull Event", metadata: { identifier: "Canopy Pull Event" } });
  assert.equal(t.identity, null);
}

console.log("text.check ok");
