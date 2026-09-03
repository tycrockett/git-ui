// npx esbuild src/services/ontology/role.check.ts --bundle --platform=node --outfile=/tmp/role.cjs && node /tmp/role.cjs
import assert from "node:assert/strict";
import { ROLES, ROLE_OF_TYPE, buildRoles, isRole, transitiveMembers } from "./role";
import {
  ONTOLOGY_TYPES,
  emptyRecord,
  relationshipId,
  type Component,
  type Container,
  type OntologyRecord,
  type OntologyType,
  type Relationship,
  type RelationshipType,
} from "./types";

const comp = (
  id: string,
  type: OntologyType,
  extra: Partial<Component> = {},
): Component => ({
  id,
  type,
  name: id,
  state: "discovered",
  parentId: null,
  codeReferences: [],
  metadata: {},
  sessionId: null,
  updatedAt: 0,
  ...extra,
});

const cont = (id: string, componentIds: string[], parentId: string | null = null): Container => ({
  id,
  name: id,
  parentId,
  componentIds,
  ports: [],
  state: "discovered",
  sessionId: null,
  updatedAt: 0,
});

const rel = (source: string, type: RelationshipType, target: string): Relationship => ({
  id: relationshipId(source, type, target),
  source,
  target,
  type,
  state: "discovered",
  sessionId: null,
});

const record = (components: Component[], relationships: Relationship[] = [], containers: Container[] = []): OntologyRecord => {
  const r = emptyRecord();
  for (const c of components) r.components[c.id] = c;
  for (const x of relationships) r.relationships[x.id] = x;
  for (const c of containers) r.containers[c.id] = c;
  return r;
};

const roleOf = (r: OntologyRecord, id: string) => buildRoles(r).component.get(id);

// ROLE_OF_TYPE must stay total: the day a type is added without a role, this fails
// rather than the map silently returning undefined at render time.
for (const type of ONTOLOGY_TYPES) {
  assert.ok(ROLE_OF_TYPE[type], `no role for ${type}`);
  assert.ok(isRole(ROLE_OF_TYPE[type]), `${type} maps to a non-role`);
}
assert.equal(Object.keys(ROLE_OF_TYPE).length, ONTOLOGY_TYPES.length);

// GATEWAY: integrates_with promotes a service to the boundary; without it the same
// service is ordinary compute.
{
  const c = [comp("client", "service"), comp("vendor", "external_vendor")];
  assert.equal(roleOf(record(c, [rel("client", "integrates_with", "vendor")]), "client"), "edge");
  assert.equal(roleOf(record(c), "client"), "compute");
}

// GATEWAY via the target's role: calling something that lives outside is the same
// evidence, whatever the relationship is called.
{
  const c = [comp("client", "service"), comp("api", "external_api")];
  assert.equal(roleOf(record(c, [rel("client", "calls", "api")]), "client"), "edge");
  // Calling something inside is not.
  const inside = [comp("client", "service"), comp("other", "service")];
  assert.equal(roleOf(record(inside, [rel("client", "calls", "other")]), "client"), "compute");
}

// VALIDATOR: a function that only judges is policy; one that also does work is not.
{
  const c = [comp("check", "function"), comp("quote", "business_entity"), comp("t", "db_table")];
  assert.equal(roleOf(record(c, [rel("check", "validates", "quote")]), "check"), "policy");
  assert.equal(
    roleOf(record(c, [rel("check", "validates", "quote"), rel("check", "writes", "t")]), "check"),
    "compute",
  );
}

// Only service/function/worker are ambiguous. A db_table that validates something is
// still data.
{
  const c = [comp("t", "db_table"), comp("q", "business_entity")];
  assert.equal(roleOf(record(c, [rel("t", "validates", "q")]), "t"), "data");
}

// The override wins over every rule, and an unparseable one is ignored rather than
// throwing or blanking the role.
{
  const c = [comp("client", "service", { metadata: { role: "data" } }), comp("v", "external_vendor")];
  assert.equal(roleOf(record(c, [rel("client", "integrates_with", "v")]), "client"), "data");

  const junk = [comp("client", "service", { metadata: { role: "repository" } }), comp("v", "external_vendor")];
  assert.equal(roleOf(record(junk, [rel("client", "integrates_with", "v")]), "client"), "edge");
}

// An override can settle `outside`, and pass B must see it: a plain service marked
// outside makes its caller a gateway.
{
  const c = [comp("client", "service"), comp("thirdparty", "service", { metadata: { role: "outside" } })];
  assert.equal(roleOf(record(c, [rel("client", "calls", "thirdparty")]), "client"), "edge");
}

// transitiveMembers reaches through child containers and component nesting alike.
{
  const c = [
    comp("table", "db_table"),
    comp("col", "db_column", { parentId: "table" }),
    comp("svc", "service"),
  ];
  const r = record(c, [], [cont("root", ["table"], null), cont("child", ["svc"], "root")]);
  assert.deepEqual(transitiveMembers(r, "root").sort(), ["col", "svc", "table"]);
  assert.deepEqual(transitiveMembers(r, "child"), ["svc"]);
}

// Region role: a clear majority names the region.
{
  const c = [
    comp("t1", "db_table"), comp("t2", "db_table"), comp("t3", "db_table"),
    comp("s1", "service"), comp("r1", "business_rule"),
  ];
  const r = record(c, [], [cont("store", ["t1", "t2", "t3", "s1", "r1"])]);
  assert.equal(buildRoles(r).region.get("store"), "data");
}

// An even split is mixed rather than a coin toss.
{
  const c = [comp("a", "db_table"), comp("b", "db_table"), comp("c", "service"), comp("d", "service"),
             comp("e", "business_rule"), comp("f", "business_rule")];
  const r = record(c, [], [cont("even", ["a", "b", "c", "d", "e", "f"])]);
  assert.equal(buildRoles(r).region.get("even"), "mixed");
}

// A plurality that is still under the dominance floor is mixed too.
{
  const c = [comp("a", "db_table"), comp("b", "db_table"), comp("c", "service"),
             comp("d", "business_rule"), comp("e", "scheduled_job"), comp("f", "api_endpoint"),
             comp("g", "ui_surface")];
  const r = record(c, [], [cont("thin", ["a", "b", "c", "d", "e", "f", "g"])]);
  assert.equal(buildRoles(r).region.get("thin"), "mixed");
}

// An empty container has no character to report.
{
  assert.equal(buildRoles(record([], [], [cont("hollow", [])])).region.get("hollow"), "mixed");
}

// Ties break on ROLES order, so the same histogram always names the same winner.
{
  const c = [comp("v", "external_vendor"), comp("s", "service")];
  const r = record(c, [], [cont("pair", ["v", "s"])]);
  // outside and compute tie at 1 each -- margin fails, so mixed, not a coin toss.
  assert.equal(buildRoles(r).region.get("pair"), "mixed");
}

// Determinism: same record in, same maps out.
{
  const c = [comp("client", "service"), comp("v", "external_vendor"), comp("t", "db_table")];
  const r = record(c, [rel("client", "integrates_with", "v"), rel("client", "writes", "t")], [cont("k", ["client", "v", "t"])]);
  const a = buildRoles(r);
  const b = buildRoles(r);
  assert.deepEqual([...a.component.entries()].sort(), [...b.component.entries()].sort());
  assert.deepEqual([...a.region.entries()].sort(), [...b.region.entries()].sort());
}

assert.equal(new Set(ROLES).size, ROLES.length, "ROLES must be unique");
assert.equal(buildRoles(null).component.size, 0);

console.log("role.check ok");
