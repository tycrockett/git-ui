import {
  type CodeReference,
  type Component,
  type Container,
  type LifecycleState,
  type OntologyRecord,
  type Port,
  type PortDirection,
  type Relationship,
  type RelationshipType,
  ONTOLOGY_TYPES,
  RELATIONSHIP_TYPES,
  isLifecycleState,
  isLayer,
  isOntologyType,
  isSpatialRole,
  isRelationshipType,
  portId,
  relationshipId,
} from "./types";
import { pin } from "../world/place";
import { CENTRE, LAND_TYPES } from "../world/capacity";
import { EXTERNAL_TERRITORY, type World } from "../world/types";

// Everything here arrives from a tool call, so nothing is trusted. One cleaner per
// shape, a batch that validates before it writes, and every mutation ending in
// sweep() so no cascade can be forgotten in one of the six entry points.

export const trimSlash = (p: unknown) =>
  typeof p === "string" ? p.trim().replace(/\/+$/, "") : "";

const strings = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [])
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim())
    .filter(Boolean);

const text = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

// Code references are shown repo-relative; claude sends absolute paths.
export function toRepoRelative(raw: string, dir: string): string {
  let p = String(raw ?? "").trim();
  if (p.startsWith("file://")) p = p.slice("file://".length);
  const prefix = dir.endsWith("/") ? dir : dir + "/";
  if (dir && p.startsWith(prefix)) p = p.slice(prefix.length);
  if (p.startsWith("./")) p = p.slice(2);
  return p;
}

export function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "item"
  );
}

function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  let n = 2;
  while (taken.has(id)) id = `${base}-${n++}`;
  return id;
}

const REF_AT_LINE = /^(.+?):(\d+)$/;

function codeRefs(v: unknown, dir: string): CodeReference[] {
  const out: CodeReference[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(v) ? v : []) {
    let ref: CodeReference | null = null;
    if (typeof raw === "string") {
      const hit = REF_AT_LINE.exec(raw.trim());
      const path = toRepoRelative(hit ? hit[1] : raw, dir);
      if (path) ref = hit ? { path, line: Number(hit[2]) } : { path };
    } else if (raw && typeof raw === "object") {
      const path = toRepoRelative((raw as any).path ?? "", dir);
      const line = Number((raw as any).line);
      const symbol = text((raw as any).symbol);
      if (path) {
        ref = { path };
        if (Number.isFinite(line) && line > 0) ref.line = line;
        if (symbol) ref.symbol = symbol;
      }
    }
    if (!ref) continue;
    const key = `${ref.path}:${ref.line ?? ""}:${ref.symbol ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}

function metadata(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    const key = k.trim();
    if (!key || val === null || val === undefined || typeof val === "object") continue;
    out[key] = String(val);
  }
  return out;
}

const state = (v: unknown, fallback: LifecycleState): LifecycleState =>
  isLifecycleState(v) ? v : fallback;

// A capped, quotable list: a rejection has to be actionable without dumping a
// four-hundred-id graph back into the caller's context.
function nameSome(ids: Iterable<string>, cap = 20): string {
  const all = [...ids];
  const shown = all.slice(0, cap).join(", ");
  return all.length > cap ? `${shown} (+${all.length - cap} more)` : shown || "none";
}

// ---- Integrity sweep ----

function breakCycles(parentOf: Map<string, string | null>) {
  for (const start of parentOf.keys()) {
    const seen = new Set<string>([start]);
    let at = parentOf.get(start) ?? null;
    while (at) {
      if (seen.has(at) || !parentOf.has(at)) {
        parentOf.set(start, null);
        break;
      }
      seen.add(at);
      at = parentOf.get(at) ?? null;
    }
  }
}

// The one guarantee: after this, nothing in the record points at anything missing.
// Cheaper and safer than getting six separate cascades individually right.
export function sweep(record: OntologyRecord): OntologyRecord {
  const components = { ...record.components };
  const containers = { ...record.containers };

  const componentIds = new Set(Object.keys(components));
  const containerIds = new Set(Object.keys(containers));

  const claimed = new Set<string>();
  for (const c of Object.values(containers)) {
    // First container to claim a component keeps it: one component, one owner.
    const members = c.componentIds.filter(
      (id) => componentIds.has(id) && !claimed.has(id) && (claimed.add(id), true),
    );
    const ports = c.ports.map((p) => ({
      ...p,
      componentIds: p.componentIds.filter((id) => componentIds.has(id)),
    }));
    containers[c.id] = { ...c, componentIds: members, ports };
  }

  const containerParents = new Map<string, string | null>();
  for (const c of Object.values(containers))
    containerParents.set(c.id, c.parentId && containerIds.has(c.parentId) && c.parentId !== c.id ? c.parentId : null);
  breakCycles(containerParents);
  for (const c of Object.values(containers))
    containers[c.id] = { ...c, parentId: containerParents.get(c.id) ?? null };

  const componentParents = new Map<string, string | null>();
  for (const c of Object.values(components))
    componentParents.set(c.id, c.parentId && componentIds.has(c.parentId) && c.parentId !== c.id ? c.parentId : null);
  breakCycles(componentParents);
  for (const c of Object.values(components))
    components[c.id] = { ...c, parentId: componentParents.get(c.id) ?? null };

  const alive = (id: string) => componentIds.has(id) || containerIds.has(id);
  const relationships: Record<string, Relationship> = {};
  for (const r of Object.values(record.relationships)) {
    if (r.type === "contains" || r.source === r.target) continue;
    if (!alive(r.source) || !alive(r.target)) continue;
    relationships[r.id] = r;
  }

  const positions = record.positions
    ? Object.fromEntries(Object.entries(record.positions).filter(([id]) => alive(id)))
    : null;

  // Land a dead territory held is released, but a parcel is never taken back from a
  // territory that still exists: empty ground is what keeps the map recognisable.
  const world = record.world
    ? {
        version: record.world.version,
        placements: Object.fromEntries(
          Object.entries(record.world.placements).filter(([id]) => componentIds.has(id)),
        ),
        owners: Object.fromEntries(
          Object.entries(record.world.owners).filter(([, t]) => alive(t) || t === EXTERNAL_TERRITORY),
        ),
        homes: Object.fromEntries(
          Object.entries(record.world.homes).filter(([t]) => alive(t) || t === EXTERNAL_TERRITORY),
        ),
        pinned: record.world.pinned.filter((id) => componentIds.has(id)),
        // A site is named after its anchor, so a site whose anchor is gone is a name for
        // nothing. The parcel stays owned; what it was about does not.
        sites: Object.fromEntries(
          Object.entries(record.world.sites ?? {}).filter(([, siteId]) =>
            componentIds.has(siteId.replace(/^site:/, "")),
          ),
        ),
      }
    : null;

  return {
    containers,
    components,
    relationships,
    // Components are expandable too, for the detail nested under them.
    expanded: record.expanded.filter((id) => containerIds.has(id) || !!components[id]),
    positions: positions && Object.keys(positions).length ? positions : null,
    viewport: record.viewport,
    selected: record.selected.filter(alive),
    world,
  };
}

// ---- Results ----

export type ApplyOk = { record: OntologyRecord; applied: number; notes: string[] };
export type Applied = { error: string } | ApplyOk;

const ok = (record: OntologyRecord, applied: number, notes: string[] = []): ApplyOk => ({
  record: sweep(record),
  applied,
  notes,
});

// ---- Containers ----

export type RawContainer = {
  id?: unknown;
  name?: unknown;
  description?: unknown;
  purpose?: unknown;
  reasoning?: unknown;
  parentId?: unknown;
  componentIds?: unknown;
  ports?: unknown;
  inputPorts?: unknown;
  outputPorts?: unknown;
  state?: unknown;
};

function readPorts(raw: RawContainer, containerId: string): Port[] | undefined {
  const lists: Array<[unknown, PortDirection | null]> = [
    [raw.ports, null],
    [raw.inputPorts, "in"],
    [raw.outputPorts, "out"],
  ];
  if (lists.every(([v]) => v === undefined)) return undefined;

  const out: Port[] = [];
  const taken = new Set<string>();
  for (const [list, forced] of lists) {
    for (const entry of Array.isArray(list) ? list : []) {
      const name = typeof entry === "string" ? entry.trim() : text((entry as any)?.name);
      if (!name) continue;
      const dir: PortDirection =
        forced ?? ((entry as any)?.direction === "out" ? "out" : "in");
      const id = uniqueId(portId(containerId, dir, slug(name)), taken);
      taken.add(id);
      const port: Port = {
        id,
        direction: dir,
        name,
        state: state((entry as any)?.state, "discovered"),
        componentIds: strings((entry as any)?.componentIds),
      };
      const description = text((entry as any)?.description);
      if (description) port.description = description;
      out.push(port);
    }
  }
  return out;
}

// One piece of architecture the user proposed, on the parcel they chose for it. Three
// things have to be true at once -- the component exists, the region owns it, and the
// parcel is pinned -- because site formation reads the pin to decide the thing is its own
// anchor, and a rebuild between any two of them would place it somewhere else first.
export function applyDraft(
  record: OntologyRecord,
  draft: { type: unknown; name: unknown; q: number; r: number },
  dir: string,
  world: World,
): Applied {
  // A domain, a capability or a service is land: it would become a region of its own
  // rather than stand on one, so no parcel could be the answer to where it goes.
  if (LAND_TYPES.has(draft.type as never))
    return { error: `a ${String(draft.type)} is a place, not something that stands on one.` };
  const territory = world.owners[`${draft.q},${draft.r}`];
  // Ground nobody owns names no feature to belong to, and geography is the only thing
  // here that could answer that. Refuse rather than guess at one.
  if (!territory) return { error: "that parcel is not part of any region yet." };
  const made = applyComponents(
    record,
    [{ name: draft.name, type: draft.type, state: "proposed" }],
    dir,
    null,
  );
  if ("error" in made) return made;
  const id = Object.keys(made.record.components).find((key) => !record.components[key]);
  if (!id) return { error: `${String(draft.name)} is already on the map.` };
  const held = applyRelationships(made.record, [{ source: territory, target: id, type: "contains" }], null);
  if ("error" in held) return held;
  return { ...held, record: { ...held.record, world: pin(world, id, draft.q, draft.r, CENTRE) } };
}

export function applyContainers(
  record: OntologyRecord,
  raw: unknown,
  sessionId: string | null,
): Applied {
  const entries = (Array.isArray(raw) ? raw : []) as RawContainer[];
  if (!entries.length) return { error: "containers is required: a non-empty list." };

  const containers = { ...record.containers };
  const taken = new Set(Object.keys(containers));
  const ids: string[] = [];

  for (const entry of entries) {
    const given = text(entry.id);
    const name = text(entry.name);
    if (!given && !name) return { error: "Every new container needs a name." };
    if (given) {
      ids.push(given);
      taken.add(given);
      continue;
    }
    const id = uniqueId(slug(name!), taken);
    taken.add(id);
    ids.push(id);
  }

  const known = new Set([...Object.keys(containers), ...ids]);
  const componentIds = new Set(Object.keys(record.components));
  const notes: string[] = [];

  // Validate the whole batch before touching anything: a half-applied re-cluster is
  // worse than a rejected one.
  const claimedHere = new Map<string, string>();
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const id = ids[i];
    const isNew = !containers[id];
    if (isNew && !text(entry.name)) return { error: `Container ${id} does not exist yet, so it needs a name.` };

    if ("parentId" in entry && entry.parentId !== null && entry.parentId !== undefined) {
      const parent = text(entry.parentId);
      if (!parent || !known.has(parent))
        return { error: `No such container to be the parent of ${id}: ${String(entry.parentId)}. Containers: ${nameSome(known)}` };
      if (parent === id) return { error: `A container cannot contain itself: ${id}.` };
    }

    if ("componentIds" in entry) {
      const members = strings(entry.componentIds);
      const missing = members.filter((m) => !componentIds.has(m));
      if (missing.length)
        return { error: `No such component: ${missing.join(", ")}. Create it with upsertComponents first. Components: ${nameSome(componentIds)}` };
      for (const m of members) {
        const other = claimedHere.get(m);
        if (other && other !== id)
          return { error: `${m} is claimed by both ${other} and ${id} in one call -- a component belongs to one container.` };
        claimedHere.set(m, id);
      }
    }

    const ports = readPorts(entry, id);
    for (const port of ports ?? []) {
      const missing = port.componentIds.filter((m) => !componentIds.has(m));
      if (missing.length)
        return { error: `Port ${port.name} on ${id} names a component that does not exist: ${missing.join(", ")}` };
    }
  }

  const ownerBefore = new Map<string, string>();
  for (const c of Object.values(containers)) for (const m of c.componentIds) ownerBefore.set(m, c.id);

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const id = ids[i];
    const prev = containers[id];
    const now = Date.now();

    const next: Container = prev
      ? { ...prev, updatedAt: now, sessionId: sessionId ?? prev.sessionId }
      : {
          id,
          name: text(entry.name)!,
          parentId: null,
          componentIds: [],
          ports: [],
          state: "discovered",
          sessionId,
          updatedAt: now,
        };

    if (text(entry.name)) next.name = text(entry.name)!;
    for (const key of ["description", "purpose", "reasoning"] as const) {
      if (key in entry) {
        const value = text(entry[key]);
        if (value) next[key] = value;
        else delete next[key];
      }
    }
    // parentId is the one field where null is a real value, so presence of the key
    // is the gesture -- truthiness would make "make this a root" unreachable.
    if ("parentId" in entry) next.parentId = text(entry.parentId) ?? null;
    if ("state" in entry) next.state = state(entry.state, next.state);
    if ("componentIds" in entry) {
      const members = strings(entry.componentIds);
      for (const m of members) {
        const from = ownerBefore.get(m);
        if (from && from !== id) {
          notes.push(`${m} moved from ${from} to ${id}`);
          containers[from] = {
            ...containers[from],
            componentIds: containers[from].componentIds.filter((x) => x !== m),
          };
        }
        ownerBefore.set(m, id);
      }
      next.componentIds = [...new Set(members)];
    }
    const ports = readPorts(entry, id);
    if (ports) next.ports = ports;

    containers[id] = next;
  }

  return ok({ ...record, containers }, entries.length, notes);
}

// ---- Components ----

export type RawComponent = {
  id?: unknown;
  type?: unknown;
  name?: unknown;
  description?: unknown;
  state?: unknown;
  parentId?: unknown;
  codeReferences?: unknown;
  metadata?: unknown;
  spatialRole?: unknown;
  anchorReason?: unknown;
  layer?: unknown;
};

export function applyComponents(
  record: OntologyRecord,
  raw: unknown,
  dir: string,
  sessionId: string | null,
): Applied {
  const entries = (Array.isArray(raw) ? raw : []) as RawComponent[];
  if (!entries.length) return { error: "components is required: a non-empty list." };

  const components = { ...record.components };
  const taken = new Set(Object.keys(components));
  const ids: string[] = [];

  for (const entry of entries) {
    const given = text(entry.id);
    const name = text(entry.name);
    if (!given && !name) return { error: "Every new component needs a name." };
    if (given) {
      ids.push(given);
      taken.add(given);
      continue;
    }
    const id = uniqueId(slug(name!), taken);
    taken.add(id);
    ids.push(id);
  }

  const known = new Set([...Object.keys(components), ...ids]);

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const id = ids[i];
    if (entry.type !== undefined && !isOntologyType(entry.type))
      return { error: `No such ontology type: ${String(entry.type)}. Valid types: ${ONTOLOGY_TYPES.join(", ")}` };
    if (!components[id]) {
      if (!text(entry.name)) return { error: `Component ${id} does not exist yet, so it needs a name.` };
      if (entry.type === undefined)
        return { error: `Component ${id} needs a type. Valid types: ${ONTOLOGY_TYPES.join(", ")}` };
    }
    if ("parentId" in entry && entry.parentId !== null && entry.parentId !== undefined) {
      const parent = text(entry.parentId);
      if (!parent || !known.has(parent))
        return { error: `No such component to be the parent of ${id}: ${String(entry.parentId)}. Components: ${nameSome(known)}` };
      if (parent === id) return { error: `A component cannot be its own parent: ${id}.` };
    }
  }

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const id = ids[i];
    const prev = components[id];
    const now = Date.now();

    const next: Component = prev
      ? { ...prev, updatedAt: now, sessionId: sessionId ?? prev.sessionId }
      : {
          id,
          type: entry.type as Component["type"],
          name: text(entry.name)!,
          state: "discovered",
          parentId: null,
          codeReferences: [],
          metadata: {},
          sessionId,
          updatedAt: now,
        };

    if (isOntologyType(entry.type)) next.type = entry.type;
    if (text(entry.name)) next.name = text(entry.name)!;
    if ("description" in entry) {
      const value = text(entry.description);
      if (value) next.description = value;
      else delete next.description;
    }
    if ("state" in entry) next.state = state(entry.state, next.state);
    if ("parentId" in entry) next.parentId = text(entry.parentId) ?? null;
    if ("codeReferences" in entry) next.codeReferences = codeRefs(entry.codeReferences, dir);
    if ("metadata" in entry) next.metadata = metadata(entry.metadata);
    // The narrow override. A role the layout does not recognise is dropped rather than
    // guessed at: a wrong anchor is worse than a derived one.
    if ("spatialRole" in entry) {
      if (isSpatialRole(entry.spatialRole)) next.spatialRole = entry.spatialRole;
      else delete next.spatialRole;
    }
    if ("anchorReason" in entry) {
      const value = text(entry.anchorReason);
      if (value) next.anchorReason = value;
      else delete next.anchorReason;
    }
    if ("layer" in entry) {
      if (isLayer(entry.layer)) next.layer = entry.layer;
      else delete next.layer;
    }

    components[id] = next;
  }

  return ok({ ...record, components }, entries.length);
}

// ---- Relationships ----

export type RawRelationship = {
  source?: unknown;
  target?: unknown;
  type?: unknown;
  state?: unknown;
  description?: unknown;
};

// `contains` is hierarchy, and hierarchy is stored once -- on parentId and on a
// container's componentIds. Accepting it as a relationship too would mean two
// representations of one fact, so it is translated here and synthesised back on read.
function applyContains(
  record: OntologyRecord,
  source: string,
  target: string,
): { record: OntologyRecord; note: string } | { error: string } {
  const containers = { ...record.containers };
  const components = { ...record.components };

  if (containers[source] && components[target]) {
    const from = Object.values(containers).find((c) => c.componentIds.includes(target));
    if (from && from.id !== source)
      containers[from.id] = {
        ...containers[from.id],
        componentIds: containers[from.id].componentIds.filter((x) => x !== target),
      };
    containers[source] = {
      ...containers[source],
      componentIds: [...new Set([...containers[source].componentIds, target])],
    };
    return {
      record: { ...record, containers },
      note: from && from.id !== source ? `${target} moved from ${from.id} to ${source}` : `${source} contains ${target}`,
    };
  }
  if (containers[source] && containers[target]) {
    containers[target] = { ...containers[target], parentId: source };
    return { record: { ...record, containers }, note: `${target} nested under ${source}` };
  }
  if (components[source] && components[target]) {
    components[target] = { ...components[target], parentId: source };
    return { record: { ...record, components }, note: `${target} nested under ${source}` };
  }
  return {
    error: `contains needs a container containing a container or a component, or a component containing a component: ${source} -> ${target}`,
  };
}

export function applyRelationships(
  record: OntologyRecord,
  raw: unknown,
  sessionId: string | null,
): Applied {
  const entries = (Array.isArray(raw) ? raw : []) as RawRelationship[];
  if (!entries.length) return { error: "relationships is required: a non-empty list." };

  let next = record;
  const relationships = { ...record.relationships };
  const notes: string[] = [];
  let applied = 0;

  const alive = (id: string) => !!record.components[id] || !!record.containers[id];

  for (const entry of entries) {
    const source = text(entry.source);
    const target = text(entry.target);
    if (!source || !target) return { error: "Every relationship needs a source and a target." };
    if (!isRelationshipType(entry.type))
      return { error: `No such relationship type: ${String(entry.type)}. Valid types: ${RELATIONSHIP_TYPES.join(", ")}` };
    if (!alive(source) || !alive(target))
      return { error: `A relationship names something that does not exist: ${[source, target].filter((id) => !alive(id)).join(", ")}` };
    if (source === target) return { error: `A relationship cannot point at itself: ${source}` };

    if (entry.type === "contains") {
      const result = applyContains(next, source, target);
      if ("error" in result) return result;
      next = result.record;
      notes.push(result.note);
      applied++;
      continue;
    }

    const id = relationshipId(source, entry.type, target);
    const prev = relationships[id];
    const rel: Relationship = {
      id,
      source,
      target,
      type: entry.type as RelationshipType,
      state: state(entry.state, prev?.state ?? "discovered"),
      sessionId: sessionId ?? prev?.sessionId ?? null,
    };
    const description = "description" in entry ? text(entry.description) : prev?.description;
    if (description) rel.description = description;
    relationships[id] = rel;
    applied++;
  }

  return ok({ ...next, relationships }, applied, notes);
}

// ---- Removal ----

export function removeComponentsFrom(record: OntologyRecord, raw: unknown): Applied {
  const ids = strings(raw);
  if (!ids.length) return { error: "ids is required: the component ids to remove." };

  const doomed = new Set(ids.filter((id) => record.components[id]));
  if (!doomed.size)
    return { error: `No such component: ${ids.join(", ")}. Components: ${nameSome(Object.keys(record.components))}` };

  const components: Record<string, Component> = {};
  for (const c of Object.values(record.components)) {
    if (doomed.has(c.id)) continue;
    // A child of a removed component is reparented rather than orphaned: an
    // unreachable parentId makes it neither a root nor a child, so it disappears.
    let parentId = c.parentId;
    while (parentId && doomed.has(parentId)) parentId = record.components[parentId]?.parentId ?? null;
    components[c.id] = { ...c, parentId };
  }

  return ok({ ...record, components }, doomed.size);
}

export function removeContainersFrom(
  record: OntologyRecord,
  raw: unknown,
  withComponents: boolean,
): Applied {
  const ids = strings(raw);
  if (!ids.length) return { error: "ids is required: the container ids to remove." };

  const doomed = new Set(ids.filter((id) => record.containers[id]));
  if (!doomed.size)
    return { error: `No such container: ${ids.join(", ")}. Containers: ${nameSome(Object.keys(record.containers))}` };

  const containers: Record<string, Container> = {};
  for (const c of Object.values(record.containers)) {
    if (doomed.has(c.id)) continue;
    let parentId = c.parentId;
    while (parentId && doomed.has(parentId)) parentId = record.containers[parentId]?.parentId ?? null;
    containers[c.id] = { ...c, parentId };
  }

  let next: OntologyRecord = { ...record, containers };
  if (withComponents) {
    const members = [...doomed].flatMap((id) => record.containers[id].componentIds);
    const nested = new Set(members);
    // A dissolved container takes its components' children with it, or a db_column
    // outlives the db_table it described.
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of Object.values(record.components))
        if (c.parentId && nested.has(c.parentId) && !nested.has(c.id)) {
          nested.add(c.id);
          grew = true;
        }
    }
    const components = Object.fromEntries(
      Object.entries(next.components).filter(([id]) => !nested.has(id)),
    );
    next = { ...next, components };
  }

  return ok(next, doomed.size);
}

export function removeRelationshipsFrom(record: OntologyRecord, raw: unknown): Applied {
  const entries = (Array.isArray(raw) ? raw : []) as RawRelationship[];
  if (!entries.length) return { error: "relationships is required: the triples to remove." };

  let next = record;
  const relationships = { ...record.relationships };
  let applied = 0;

  for (const entry of entries) {
    const source = text(entry.source);
    const target = text(entry.target);
    const type = entry.type;
    if (!source || !target || !isRelationshipType(type))
      return { error: "Every entry needs a source, a target and a type." };

    // `contains` never made it into relationships, so removing one means cutting the
    // hierarchy link it stood for -- the alternative is an id the caller can build
    // and can never delete.
    if (type === "contains") {
      const container = next.containers[source];
      if (container?.componentIds.includes(target)) {
        next = {
          ...next,
          containers: {
            ...next.containers,
            [source]: {
              ...container,
              componentIds: container.componentIds.filter((x) => x !== target),
            },
          },
        };
        applied++;
      } else if (next.containers[target]?.parentId === source) {
        next = {
          ...next,
          containers: { ...next.containers, [target]: { ...next.containers[target], parentId: null } },
        };
        applied++;
      } else if (next.components[target]?.parentId === source) {
        next = {
          ...next,
          components: { ...next.components, [target]: { ...next.components[target], parentId: null } },
        };
        applied++;
      }
      continue;
    }

    const id = relationshipId(source, type, target);
    if (relationships[id]) {
      delete relationships[id];
      applied++;
    }
  }

  if (!applied) return { error: "None of those relationships were there." };
  return ok({ ...next, relationships }, applied);
}

// ---- Reviving what was saved ----

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// bolt.json is a file on disk: it can be hand-edited, half-written or left by an
// older shape. Fields are filled in here and dangling references die in sweep(), so
// a corrupt record degrades to a smaller graph rather than a blank page.
export function reviveRecord(raw: unknown): OntologyRecord {
  const src = (raw ?? {}) as Record<string, any>;

  const containers: Record<string, Container> = {};
  for (const [id, value] of Object.entries((src.containers ?? {}) as Record<string, any>)) {
    const name = text(value?.name) ?? text(id);
    if (!name) continue;
    const container: Container = {
      id,
      name,
      parentId: text(value?.parentId) ?? null,
      componentIds: strings(value?.componentIds),
      ports: (Array.isArray(value?.ports) ? value.ports : [])
        .filter((p: any) => text(p?.name))
        .map((p: any, i: number): Port => {
          const direction: PortDirection = p?.direction === "out" ? "out" : "in";
          const port: Port = {
            id: text(p?.id) ?? portId(id, direction, `${slug(String(p.name))}-${i}`),
            direction,
            name: text(p.name)!,
            state: state(p?.state, "discovered"),
            componentIds: strings(p?.componentIds),
          };
          const description = text(p?.description);
          if (description) port.description = description;
          return port;
        }),
      state: state(value?.state, "discovered"),
      sessionId: text(value?.sessionId) ?? null,
      updatedAt: num(value?.updatedAt) ?? 0,
    };
    for (const key of ["description", "purpose", "reasoning"] as const) {
      const v = text(value?.[key]);
      if (v) container[key] = v;
    }
    containers[id] = container;
  }

  const components: Record<string, Component> = {};
  for (const [id, value] of Object.entries((src.components ?? {}) as Record<string, any>)) {
    const name = text(value?.name) ?? text(id);
    // A component with no ontology type cannot be drawn and cannot be reclassified
    // without one, so it was never really a component.
    if (!name || !isOntologyType(value?.type)) continue;
    const component: Component = {
      id,
      type: value.type,
      name,
      state: state(value?.state, "discovered"),
      parentId: text(value?.parentId) ?? null,
      codeReferences: codeRefs(value?.codeReferences, ""),
      metadata: metadata(value?.metadata),
      sessionId: text(value?.sessionId) ?? null,
      updatedAt: num(value?.updatedAt) ?? 0,
    };
    const description = text(value?.description);
    if (description) component.description = description;
    if (isSpatialRole(value?.spatialRole)) component.spatialRole = value.spatialRole;
    const anchorReason = text(value?.anchorReason);
    if (anchorReason) component.anchorReason = anchorReason;
    if (isLayer(value?.layer)) component.layer = value.layer;
    components[id] = component;
  }

  const relationships: Record<string, Relationship> = {};
  for (const value of Object.values((src.relationships ?? {}) as Record<string, any>)) {
    const source = text(value?.source);
    const target = text(value?.target);
    if (!source || !target || !isRelationshipType(value?.type)) continue;
    const id = relationshipId(source, value.type, target);
    const rel: Relationship = {
      id,
      source,
      target,
      type: value.type,
      state: state(value?.state, "discovered"),
      sessionId: text(value?.sessionId) ?? null,
    };
    const description = text(value?.description);
    if (description) rel.description = description;
    relationships[id] = rel;
  }

  const positions: Record<string, { x: number; y: number }> = {};
  for (const [id, xy] of Object.entries((src.positions ?? {}) as Record<string, any>)) {
    const x = num(xy?.x);
    const y = num(xy?.y);
    if (x !== null && y !== null) positions[id] = { x, y };
  }

  const vx = num(src.viewport?.x);
  const vy = num(src.viewport?.y);
  const zoom = num(src.viewport?.zoom);

  return sweep({
    world: reviveWorld(src.world),
    containers,
    components,
    relationships,
    expanded: strings(src.expanded),
    positions: Object.keys(positions).length ? positions : null,
    viewport: vx !== null && vy !== null && zoom !== null ? { x: vx, y: vy, zoom } : null,
    selected: strings(src.selected),
  });
}

// ---- Reading ----

// The hierarchy the store keeps on parentId and componentIds, handed back as the
// `contains` rows the caller wrote, so a caller that diffs its writes against a
// read sees no phantom difference.
// A world read back off disk. A parcel with a bad coordinate is dropped rather than
// trusted: the allocator will hand that component a real one on the next build.
function reviveWorld(src: any): World | null {
  if (!src || typeof src !== "object") return null;
  const placements: Record<string, { q: number; r: number; slot: number }> = {};
  for (const [id, at] of Object.entries((src.placements ?? {}) as Record<string, any>)) {
    const q = num(at?.q);
    const r = num(at?.r);
    const slot = num(at?.slot);
    if (q === null || r === null || slot === null) continue;
    placements[id] = { q: Math.round(q), r: Math.round(r), slot: Math.round(slot) };
  }
  const owners: Record<string, string> = {};
  for (const [hex, t] of Object.entries((src.owners ?? {}) as Record<string, any>)) {
    const owner = text(t);
    if (owner) owners[hex] = owner;
  }
  const homes: Record<string, string> = {};
  for (const [t, hex] of Object.entries((src.homes ?? {}) as Record<string, any>)) {
    const at = text(hex);
    if (at) homes[t] = at;
  }
  const sites: Record<string, string> = {};
  for (const [hex, siteId] of Object.entries((src.sites ?? {}) as Record<string, any>)) {
    const site = text(siteId);
    if (site) sites[hex] = site;
  }
  return {
    version: num(src.version) ?? 0,
    placements,
    owners,
    homes,
    pinned: strings(src.pinned),
    sites,
  };
}

export function containsRows(record: OntologyRecord): Relationship[] {
  const out: Relationship[] = [];
  const row = (source: string, target: string): Relationship => ({
    id: relationshipId(source, "contains", target),
    source,
    target,
    type: "contains",
    state: record.containers[target]?.state ?? record.components[target]?.state ?? "discovered",
    sessionId: null,
  });
  for (const c of Object.values(record.containers)) {
    if (c.parentId) out.push(row(c.parentId, c.id));
    for (const m of c.componentIds) out.push(row(c.id, m));
  }
  for (const c of Object.values(record.components)) if (c.parentId) out.push(row(c.parentId, c.id));
  return out;
}

export function ownerOf(record: OntologyRecord, componentId: string): string | null {
  let at: string | null = componentId;
  const seen = new Set<string>();
  while (at && !seen.has(at)) {
    seen.add(at);
    const owner = Object.values(record.containers).find((c) => c.componentIds.includes(at!));
    if (owner) return owner.id;
    at = record.components[at]?.parentId ?? null;
  }
  return null;
}
