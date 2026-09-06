// npx esbuild src/services/world/naming.check.ts --bundle --platform=node --outfile=/tmp/nm.cjs && node /tmp/nm.cjs
import assert from "node:assert/strict";
import { clip, displayName, naming, wrap } from "./naming";
import type { Component, OntologyType } from "../ontology/types";

const component = (name: string, type: OntologyType, symbol?: string): Pick<Component, "name" | "type" | "codeReferences"> => ({
  name,
  type,
  codeReferences: symbol ? [{ path: "src/x.ts", symbol }] : [],
});

// ---- The map name is what the thing is, not where it lives ----

assert.equal(displayName("CanopyWebhookHandler.handleWebhook"), "Handle Webhook");
assert.equal(displayName("CanopyService.updateOrCreatePull"), "Update/Create Pull");
assert.equal(displayName("QuoteProcessor.resetProcessingItems"), "Reset Processing Items");
assert.equal(displayName("attributeQuoteMember"), "Attribute Quote Member");
assert.equal(displayName("insurance.canopy_pull"), "Canopy Pull");
assert.equal(displayName("insurance.member_insurance_quote"), "Member Insurance Quote");
assert.equal(displayName("employer_launch.external_source"), "External Source");
assert.equal(displayName("sync-canopy-pulls"), "Sync Canopy Pulls");
assert.equal(displayName("canopy_pull.status"), "Status");

// An endpoint is named by its path, not its method and not its parameters.
assert.equal(displayName("POST /webhooks/insurance/canopy/events"), "Canopy Events");
assert.equal(displayName("GET /quotes/:id/status"), "Quotes Status");

// Over budget, the connective words go before any meaning does.
assert.equal(displayName("push-canopy-pulls-to-ezlynx"), "Push Canopy Pulls Ezlynx");
for (const name of [
  "CanopyWebhookHandler.handleWebhook",
  "QuoteProcessor.resetProcessingItems",
  "push-canopy-pulls-to-ezlynx",
  "insurance.member_insurance_quote",
  "reconcileOutstandingCarrierSubmissionAttempts",
])
  assert.ok(displayName(name).split(" ").length <= 4, `${name} -> "${displayName(name)}" is too long`);

// Acronyms and deliberate casing survive; nothing else is invented.
assert.equal(displayName("apiKey"), "API Key");
assert.equal(displayName("EZLynxClient.submit"), "Submit");
assert.equal(displayName("HTTPClient"), "HTTP Client", "an acronym run is split from the word after it");
assert.equal(displayName("mcp_request_ipc"), "MCP Request IPC");
assert.equal(displayName("member_id"), "Member ID");
assert.equal(displayName("ide websocket"), "IDE Websocket");

// A source file is named by its stem, never by its extension.
assert.equal(displayName("tiers.ts"), "Tiers");
assert.equal(displayName("src/services/world/capacity.ts"), "Capacity");
assert.equal(displayName("lib/canopy_service.dart"), "Canopy Service");
assert.equal(displayName("insurance.canopy_pull"), "Canopy Pull", "a namespace is not an extension");
assert.equal(displayName("canopy_pull.status"), "Status");

// Nothing sensible left to shorten: give the name back rather than an empty label.
assert.equal(displayName(""), "");
assert.equal(displayName("x"), "X");
assert.equal(displayName("Model Normaliser"), "Model Normaliser");

// Same input, same label. The map may not rename itself between builds.
assert.equal(displayName("CanopyService.updateOrCreatePull"), displayName("CanopyService.updateOrCreatePull"));

// ---- The three levels ----

const fn = naming(component("updateOrCreatePull()", "function", "CanopyService.updateOrCreatePull"));
assert.equal(fn.display, "Update/Create Pull");
assert.equal(fn.technical, "updateOrCreatePull()");
assert.equal(fn.canonical, "CanopyService.updateOrCreatePull");

const table = naming(component("canopy_pull", "db_table", "insurance.canopy_pull"));
assert.equal(table.display, "Canopy Pull");
assert.equal(table.technical, "canopy_pull");
assert.equal(table.canonical, "insurance.canopy_pull");

// With no code reference the ontology name is the exact identity.
const plain = naming(component("Pending Request Queue", "queue"));
assert.equal(plain.display, "Pending Request Queue");
assert.equal(plain.canonical, "Pending Request Queue");
assert.equal(plain.technical, null, "a technical name that only repeats the display name is not shown");

// A function always reads as one, even when its ontology name omitted the parentheses.
assert.equal(naming(component("handleWebhook", "function")).technical, "handleWebhook()");

// ---- A label stays inside its own parcel ----

assert.equal(clip("Handle Webhook", 40), "Handle Webhook");
assert.equal(clip("Update/Create Pull", 10), "Update/Cr\u2026");
assert.equal(clip("Member Insurance Quote", 8), "Member\u2026", "the cut does not leave a trailing space");
assert.equal(clip("anything", 1), "");
assert.equal(clip("anything", 0), "");
for (const max of [2, 5, 12, 30])
  assert.ok(clip("CanopyService.updateOrCreatePull", max).length <= max, `clip overran ${max}`);

// ---- A name is written across its own parcel, never wider ----

for (const [text, perLine, maxLines] of [
  ["Reusable Contractor Documents", 14, 3],
  ["Jurisdiction + Permit Type", 12, 2],
  ["City Requested Information", 10, 3],
  ["Insurance Policy Ezlynx Transaction", 16, 2],
  ["updateOrCreatePull", 8, 2],
  ["", 10, 2],
] as [string, number, number][]) {
  const lines = wrap(text, perLine, maxLines);
  assert.ok(lines.length <= maxLines, `"${text}" wrapped to ${lines.length} lines`);
  for (const line of lines)
    assert.ok(line.length <= perLine, `"${line}" is ${line.length} wide, over ${perLine}`);
  if (text) assert.ok(lines.length >= 1, `"${text}" wrapped to nothing`);
}

// Whole words survive when they fit; only a word longer than the ground is cut.
assert.deepEqual(wrap("Missing Field or Document", 9, 3), ["Missing", "Field or", "Document"]);
assert.deepEqual(wrap("Jurisdiction", 6, 2), [clip("Jurisdiction", 6)]);

console.log("naming.check ok");
