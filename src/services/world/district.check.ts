// npx esbuild src/services/world/district.check.ts --bundle --platform=node --outfile=/tmp/district.cjs && node /tmp/district.cjs
import assert from "node:assert/strict";
import { ARCHITECTURAL_ROLES, rolesOf } from "./district";
import {
  ONTOLOGY_TYPES,
  emptyRecord,
  relationshipId,
  type Component,
  type OntologyRecord,
  type OntologyType,
  type RelationshipType,
} from "../ontology/types";

const made = (
  id: string,
  type: OntologyType,
  name = id,
  paths: string[] = [],
): Component => ({
  id,
  type,
  name,
  state: "discovered",
  parentId: null,
  codeReferences: paths.map((path) => ({ path })),
  metadata: {},
  sessionId: null,
  updatedAt: 0,
});

const of = (...components: Component[]): OntologyRecord => {
  const record = emptyRecord();
  for (const c of components) record.components[c.id] = c;
  return record;
};

const roleOf = (record: OntologyRecord, id: string) => rolesOf(record).get(id);

// ---- Every type has an answer ----

const every = of(...ONTOLOGY_TYPES.map((type) => made(type, type)));
const all = rolesOf(every);
for (const type of ONTOLOGY_TYPES)
  assert.ok(
    ARCHITECTURAL_ROLES.includes(all.get(type)!),
    `${type} has no architectural role`,
  );

// ---- Type is the guess, not the answer ----

// The case the whole classification exists for: two things the model calls a service, one
// of which is domain logic and one of which is somebody's SDK.
assert.equal(
  roleOf(of(made("a", "service", "QuotePricing")), "a"),
  "logic",
  "a service is application logic until something says otherwise",
);
assert.equal(
  roleOf(of(made("b", "service", "SendGridClient")), "b"),
  "integration",
  "and a client is a client whatever the type field says",
);

// ---- What the repository says through its folders ----

assert.equal(
  roleOf(of(made("c", "function", "notifyPortFailure", ["lib/src/graphql_handlers/notify.ts"])), "c"),
  "entry",
  "a handler is a way in",
);
assert.equal(
  roleOf(of(made("d", "function", "submit", ["src/clients/ezlynx.ts"])), "d"),
  "integration",
  "and something filed under clients reaches outward",
);
assert.equal(
  roleOf(of(made("e", "function", "priceQuote", ["src/services/pricing.ts"])), "e"),
  "logic",
);

// A monorepo root called data is not the persistence layer. Reading it as one files most
// of the repository under storage, which is the whole map wrong.
assert.equal(
  roleOf(of(made("f", "function", "runQuote", ["data/mobile/lib/src/quote.ts"])), "f"),
  "logic",
  "a directory called data is not evidence of anything",
);

// The filename is the thing itself, not what it is filed under.
assert.equal(
  roleOf(of(made("g", "function", "helper", ["src/routes.ts"])), "g"),
  "logic",
  "a file named routes.ts does not make its contents a route",
);

// ---- Somebody else's system, and the code that reaches it ----

const reaching = of(
  made("adapter", "function", "pushQuote"),
  made("EZLynx", "external_vendor", "EZLynx"),
  made("inside", "function", "priceIt"),
);
const rel = (source: string, type: RelationshipType, target: string) => ({
  id: relationshipId(source, type, target),
  source,
  target,
  type,
  state: "discovered" as const,
  sessionId: null,
});
reaching.relationships[relationshipId("adapter", "integrates_with", "EZLynx")] = rel(
  "adapter",
  "integrates_with",
  "EZLynx",
);
reaching.relationships[relationshipId("inside", "calls", "adapter")] = rel("inside", "calls", "adapter");

const reached = rolesOf(reaching);
assert.equal(reached.get("EZLynx"), "external", "somebody else's system is outside ours");
assert.equal(
  reached.get("adapter"),
  "integration",
  "talking straight to it is what makes a function an adapter",
);
assert.equal(
  reached.get("inside"),
  "logic",
  "and the function calling that adapter stays inside",
);

// Wiring outranks the folder: a client filed under services is still a client.
const misfiled = of(made("h", "function", "callVendor", ["src/services/vendor.ts"]), made("V", "external_vendor", "V"));
misfiled.relationships[relationshipId("h", "calls", "V")] = rel("h", "calls", "V");
assert.equal(roleOf(misfiled, "h"), "integration", "what it reaches beats where it is filed");

// ---- The type outranks the folder for the things it is sure about ----

// The case that was wrong: a table's only code reference is the handler that queries it,
// so the folder would file storage under the interface that reads it.
assert.equal(
  roleOf(of(made("n", "db_table", "member", ["lib/src/graphql_handlers/graphql_mobile.dart"])), "n"),
  "data",
  "a table is state wherever it is read from",
);
assert.equal(
  roleOf(of(made("o", "api_endpoint", "notifyPortFailure", ["src/services/notify.ts"])), "o"),
  "entry",
  "and an endpoint is a way in wherever it is declared",
);

// A door that calls outward is still the door, not the wrapper.
const calling = of(made("p", "api_endpoint", "proxyQuote"), made("W", "external_vendor", "W"));
calling.relationships[relationshipId("p", "calls", "W")] = rel("p", "calls", "W");
assert.equal(roleOf(calling, "p"), "entry", "reaching out does not stop it being the way in");

// Nor does state that somebody else's data lands in.
const landing = of(made("q", "db_table", "quotes"), made("X", "external_vendor", "X"));
landing.relationships[relationshipId("X", "writes", "q")] = rel("X", "writes", "q");
assert.equal(roleOf(landing, "q"), "data", "a table fed from outside is still a table");

// ---- State is state however it is named ----

assert.equal(roleOf(of(made("i", "db_table", "member")), "i"), "data");
assert.equal(roleOf(of(made("j", "config", "portFailureEmailTemplateId")), "j"), "data");
assert.equal(roleOf(of(made("k", "ui_surface", "CheckoutScreen")), "k"), "entry");
assert.equal(roleOf(of(made("l", "worker", "intercom_send CLI")), "l"), "entry");
assert.equal(roleOf(of(made("m", "function", "useCheckout")), "m"), "logic", "a hook is behaviour");

console.log("district.check ok");
