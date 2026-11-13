import { useEffect } from "react";
import { getDefaultStore } from "jotai";
import * as monaco from "monaco-editor";
import {
  columnsStateAtom,
  editorStateAtom,
  openFileAtom,
  openFileAtLineAtom,
  openDiffAtom,
  closeTabAtom,
  saveFileAtom,
  openWorkspaceTerminalAtom,
  claudePidOf,
  terminalStatusAtom,
  terminalsByWorkspaceAtom,
  focusedTerminalAtom,
} from "../stores/editorStore";
import { removeFromGraphAtom, termGraphsAtom, upsertGraphAtom } from "../stores/termGraphStore";
import { hubTargetsAtom } from "../stores/fleetStore";
import { boardsAtom, clearFlagsAtom, findBoard, flaggedFor, type Board } from "../stores/boardStore";
import { postToBoardAtom } from "../stores/boardRelay";
import { noteFileName, noteMentions, refreshNotesAtom, splitSignature, writeNote } from "../stores/notesStore";
import {
  applyComponentsAtom,
  applyContainersAtom,
  applyRelationshipsAtom,
  cameraTargetAtom,
  changeExpandedAtom,
  highlightAtom,
  liveSessionsAtom,
  ontologyDirectoryAtom,
  ontologyErrorAtom,
  readOntology,
  removeComponentsAtom,
  removeContainersAtom,
  removeRelationshipsAtom,
  searchQueryAtom,
  selectNodesAtom,
  type WriteResult,
} from "../stores/ontologyStore";
import { mcpRefusal } from "../services/commands";
import { dropTab, normalizeTab, settingsAtom, tabNameFor } from "../stores/directoryStore";
import { byRecency, queueSubmit } from "../stores/terminalSendStore";
import { groupKey, regroup } from "../services/workspaces/workspaceActions";
import { startGroupSessionAtom } from "../stores/groupSessionStore";
import { getBranchStatus, getCurrentBranch, getRepoName } from "../services/git";
import {
  createBranchWithWorktree,
  getWorktreeContext,
  getWorktreeForBranch,
} from "../services/git/gitWorktreeOperations";
import { trimSlash } from "../services/ontology/normalize";
import { shellQuote } from "../services/ontology/prompt";
import { buildRoles, type Role } from "../services/ontology/role";
import { flowGaps, type Flow } from "../services/world/flow";
import { clearSelection, pathOfEditor, pathOfModel, reportSelection } from "../services/mcpSelection";
import { getInspected } from "../services/webviewInspect";
import { getActiveWebview } from "../services/webviewRegistry";
import { drawShapes, clearShapes, type Shape } from "../services/webviewOverlay";
import type { Sites } from "../services/world/site";
import type { Layer } from "../services/ontology/types";
import {
  TYPE_LABELS,
  type Component,
  type Container,
  type OntologyRecord,
  type Relationship,
} from "../services/ontology/types";

const store = getDefaultStore();

type McpContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

type McpToolResult = {
  content: McpContent[];
  isError?: boolean;
};

function textResult(text: string): McpToolResult {
  return { content: [{ type: "text", text }] };
}

function errorResult(message: string): McpToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

export async function handleToolCall(name: string, args: any): Promise<McpToolResult> {
  switch (name) {
    case "openFile":
      return handleOpenFile(args);
    case "getOpenEditors":
      return handleGetOpenEditors();
    case "getWorkspaceTabs":
      return handleGetWorkspaceTabs();
    case "getCurrentSelection":
    case "getLatestSelection":
      return handleGetCurrentSelection();
    case "getDiagnostics":
      return handleGetDiagnostics(args);
    case "saveDocument":
      return handleSaveDocument(args);
    case "checkDocumentDirty":
      return handleCheckDocumentDirty(args);
    case "openDiff":
      return handleOpenDiff(args);
    case "close_tab":
      return handleCloseTab(args);
    case "closeAllDiffTabs":
      return handleCloseAllDiffTabs();
    case "upsertContainers":
      return handleUpsertContainers(args);
    case "upsertComponents":
      return handleUpsertComponents(args);
    case "setRelationships":
      return handleSetRelationships(args);
    case "removeContainers":
      return handleRemoveContainers(args);
    case "removeComponents":
      return handleRemoveComponents(args);
    case "removeRelationships":
      return handleRemoveRelationships(args);
    case "getOntology":
      return handleGetOntology(args);
    case "getSelection":
      return handleGetSelection(args);
    case "showInBolt":
      return handleShowInBolt(args);
    case "getInspectedElement":
      return handleGetInspectedElement(args);
    case "browse":
      return handleBrowse(args);
    case "runCommand":
      return handleRunCommand(args);
    case "createWorktrees":
      return handleCreateWorktrees(args);
    case "startAgents":
      return handleStartAgents(args);
    case "startGroupSession":
      return handleStartGroupSession(args);
    case "setTabGroup":
      return handleSetTabGroup(args);
    case "closeTabs":
      return handleCloseTabs(args);
    case "sendToTerminals":
      return handleSendToTerminals(args);
    case "readTerminals":
      return handleReadTerminals(args);
    case "readBoard":
      return handleReadBoard(args);
    case "listBoards":
      return handleListBoards(args);
    case "postBoard":
      return handlePostBoard(args);
    case "graphUpsert":
    case "graphRead":
    case "graphRemove":
      return handleGraph(name, args);
    case "saveNote":
      return handleSaveNote(args);
    default:
      return errorResult(`Unknown tool: ${name}`);
  }
}

// Rejections surface on the canvas too -- returning them only to the caller left the
// user staring at an empty graph with no reason for it.
function ontologyRefuse(reason: string): McpToolResult {
  store.set(ontologyErrorAtom, reason);
  return errorResult(reason);
}

// The model belongs to the repo, so cwd is the storage key rather than a way of
// telling one running claude from another. A write for a directory nobody is looking
// at still lands.
const cwdOf = (args: any) => trimSlash(args?.cwd);

const needCwd = "cwd is required: it is which repo's model this is.";

// Attribution is a convenience for the user's own filtering, so it must never cost
// anything on the tool path: the caller's own id when it sent one, the page's
// already-polled session list when it did not, and null when that is ambiguous. A
// write is never refused for want of a session.
function attribution(args: any): string | null {
  const claimed = typeof args?.sessionId === "string" ? args.sessionId.trim() : "";
  if (claimed) return claimed;
  const cwd = cwdOf(args);
  if (!cwd) return null;
  const here = store.get(liveSessionsAtom).filter((s) => trimSlash(s.cwd) === cwd);
  return here.length === 1 ? here[0].sessionId : null;
}

const offscreen = (directory: string) =>
  store.get(ontologyDirectoryAtom) === directory
    ? ""
    : " (not the open workspace, so it is not on screen)";

function report(
  directory: string,
  result: WriteResult,
  said: (applied: number) => string,
): McpToolResult {
  if ("error" in result) return ontologyRefuse(result.error);
  store.set(ontologyErrorAtom, null);
  const notes = result.notes.length ? ` ${result.notes.join("; ")}.` : "";
  return textResult(said(result.applied) + notes + offscreen(directory));
}

function handleUpsertContainers(args: any): McpToolResult {
  const directory = cwdOf(args);
  if (!directory) return ontologyRefuse(needCwd);
  return report(
    directory,
    store.set(applyContainersAtom, {
      directory,
      containers: args?.containers,
      sessionId: attribution(args),
    }),
    (n) => `${n} container(s) written.`,
  );
}

function handleUpsertComponents(args: any): McpToolResult {
  const directory = cwdOf(args);
  if (!directory) return ontologyRefuse(needCwd);
  return report(
    directory,
    store.set(applyComponentsAtom, {
      directory,
      components: args?.components,
      sessionId: attribution(args),
    }),
    (n) => `${n} component(s) written.`,
  );
}

function handleSetRelationships(args: any): McpToolResult {
  const directory = cwdOf(args);
  if (!directory) return ontologyRefuse(needCwd);
  return report(
    directory,
    store.set(applyRelationshipsAtom, {
      directory,
      relationships: args?.relationships,
      sessionId: attribution(args),
    }),
    (n) => `${n} relationship(s) written.`,
  );
}

function handleRemoveContainers(args: any): McpToolResult {
  const directory = cwdOf(args);
  if (!directory) return ontologyRefuse(needCwd);
  return report(
    directory,
    store.set(removeContainersAtom, {
      directory,
      ids: args?.ids,
      withComponents: !!args?.withComponents,
    }),
    (n) =>
      `${n} container(s) removed, ${args?.withComponents ? "with their components" : "their components released"}.`,
  );
}

function handleRemoveComponents(args: any): McpToolResult {
  const directory = cwdOf(args);
  if (!directory) return ontologyRefuse(needCwd);
  return report(
    directory,
    store.set(removeComponentsAtom, { directory, ids: args?.ids }),
    (n) => `${n} component(s) removed.`,
  );
}

function handleRemoveRelationships(args: any): McpToolResult {
  const directory = cwdOf(args);
  if (!directory) return ontologyRefuse(needCwd);
  return report(
    directory,
    store.set(removeRelationshipsAtom, { directory, relationships: args?.relationships }),
    (n) => `${n} relationship(s) removed.`,
  );
}

const containerOut = (c: Container, role: Role | "mixed" | undefined) => ({
  id: c.id,
  name: c.name,
  role: role ?? "mixed",
  purpose: c.purpose ?? null,
  description: c.description ?? null,
  reasoning: c.reasoning ?? null,
  parentId: c.parentId,
  componentIds: c.componentIds,
  ports: c.ports.map((p) => ({
    id: p.id,
    direction: p.direction,
    name: p.name,
    description: p.description ?? null,
    state: p.state,
    componentIds: p.componentIds,
  })),
  state: c.state,
  sessionId: c.sessionId,
});

// Site membership travels with the component, because "why is this object in this site?"
// is a question about the model and not about the renderer. Provenance included: derived
// is the engine's own answer, ai is a nomination that was honoured, manual is the user's.
const componentOut = (
  c: Component,
  sites: Sites | null,
  layers: Map<string, Layer> | null,
  flow: Map<string, Flow> | null,
  role: Role | undefined,
) => {
  const site = sites?.of.get(c.id);
  return {
    id: c.id,
    type: c.type,
    typeLabel: TYPE_LABELS[c.type],
    // Where Bolt has decided this lives on the map. Derived; set metadata.role to
    // overrule it.
    role: role ?? null,
    name: c.name,
    description: c.description ?? null,
    state: c.state,
    parentId: c.parentId,
    codeReferences: c.codeReferences,
    metadata: c.metadata,
    spatialRole: c.spatialRole ?? null,
    // How far from the middle of the world this stands, and whether that was your call
    // or the engine's reading of the evidence.
    layer: layers?.get(c.id) ?? null,
    layerSource: c.layer ? "authored" : "derived",
    // Whether the model can say why this runs and where its result goes. A question here
    // is a relationship the graph is missing, not a rendering problem.
    flow: flow?.get(c.id) ?? null,
    site: site
      ? {
          id: site.siteId,
          anchorId: site.anchorId,
          role: site.role,
          reason: site.reason,
          source: site.source,
        }
      : null,
    // On the map is not the same as in the model. This says which, and why.
    notOnMap: sites?.unplaced.get(c.id) ?? null,
    sessionId: c.sessionId,
  };
};

const relationshipOut = (r: Relationship) => ({
  id: r.id,
  source: r.source,
  target: r.target,
  type: r.type,
  state: r.state,
  description: r.description ?? null,
});

// rootId and depth walk the hierarchy the model actually keeps -- a container's
// child containers and members, and a component's nested components.
function inScope(record: OntologyRecord, rootId: string, depth: number): Set<string> {
  const out = new Set<string>([rootId]);
  let frontier = [rootId];
  for (let level = 0; frontier.length && level < depth; level++) {
    const next: string[] = [];
    for (const id of frontier) {
      const container = record.containers[id];
      if (container) {
        for (const child of Object.values(record.containers))
          if (child.parentId === id && !out.has(child.id)) (out.add(child.id), next.push(child.id));
        for (const member of container.componentIds)
          if (!out.has(member)) (out.add(member), next.push(member));
      }
      for (const component of Object.values(record.components))
        if (component.parentId === id && !out.has(component.id))
          (out.add(component.id), next.push(component.id));
    }
    frontier = next;
  }
  return out;
}

function handleGetOntology(args: any): McpToolResult {
  const directory = cwdOf(args);
  if (!directory) return errorResult(needCwd);

  const { record, containsRows: hierarchy, sites, layers, flow } = readOntology(directory);
  const onScreen = store.get(ontologyDirectoryAtom) === directory;
  if (!record)
    return textResult(
      JSON.stringify({ directory, onScreen, containers: [], components: [], relationships: [] }),
    );

  const rootId = typeof args?.rootId === "string" ? args.rootId.trim() : "";
  if (rootId && !record.containers[rootId] && !record.components[rootId])
    return errorResult(
      `No such container or component: ${rootId}. Containers: ${Object.keys(record.containers).join(", ") || "none"}`,
    );
  const depth = Number.isFinite(args?.depth) ? Math.max(0, Number(args.depth)) : Infinity;
  const scope = rootId ? inScope(record, rootId, depth) : null;

  const types = new Set<string>(Array.isArray(args?.types) ? args.types : []);
  const states = new Set<string>(Array.isArray(args?.states) ? args.states : []);

  const containers = Object.values(record.containers).filter(
    (c) => (!scope || scope.has(c.id)) && (!states.size || states.has(c.state)) && !types.size,
  );
  const components = Object.values(record.components).filter(
    (c) =>
      (!scope || scope.has(c.id)) &&
      (!states.size || states.has(c.state)) &&
      (!types.size || types.has(c.type)),
  );

  const roles = buildRoles(record);
  const kept = new Set([...containers.map((c) => c.id), ...components.map((c) => c.id)]);
  const withRelationships = args?.includeRelationships !== false;
  const relationships = withRelationships
    ? [...Object.values(record.relationships), ...hierarchy].filter(
        (r) => kept.has(r.source) && kept.has(r.target),
      )
    : [];

  return textResult(
    JSON.stringify({
      directory,
      onScreen,
      expanded: record.expanded,
      selected: record.selected,
      containers: containers.map((c) => containerOut(c, roles.region.get(c.id))),
      components: components.map((c) =>
        componentOut(c, sites, layers, flow, roles.component.get(c.id)),
      ),
      relationships: relationships.map(relationshipOut),
      // Sites are the middle level of the model: a region says which area, a site says
      // what this place is about. Read them back rather than guessing at the picture.
      sites: (sites?.sites ?? []).map((site) => ({
        id: site.id,
        territory: site.territory,
        anchorId: site.anchorId,
        anchorSource: site.anchorSource,
        anchorReason: site.anchorReason,
        satellites: site.satellites,
      })),
      // A nomination that named something the map cannot draw. Ignored, and said so.
      refusedAnchors: Object.fromEntries(sites?.refused ?? []),
      // Every component the model cannot yet explain the running of. Answer these by
      // adding the relationship the code shows, or by saying outright that it begins or
      // ends a flow -- never by leaving it floating.
      flowGaps: flow ? flowGaps(flow) : [],
    }),
  );
}

function handleGetSelection(args: any): McpToolResult {
  const directory = cwdOf(args);
  if (!directory) return errorResult(needCwd);

  const { record, sites, layers, flow } = readOntology(directory);
  const onScreen = store.get(ontologyDirectoryAtom) === directory;
  if (!record)
    return textResult(JSON.stringify({ directory, onScreen, selected: [], expanded: [], total: 0 }));

  const roles = buildRoles(record);
  const selected: Array<Record<string, unknown>> = [];
  for (const id of record.selected) {
    const container = record.containers[id];
    if (container) {
      selected.push({ kind: "container", ...containerOut(container, roles.region.get(id)) });
      continue;
    }
    const component = record.components[id];
    if (component)
      selected.push({
        kind: "component",
        ...componentOut(component, sites, layers, flow, roles.component.get(id)),
      });
  }

  return textResult(
    JSON.stringify({
      directory,
      // A selection the user cannot see is not a selection: say so rather than
      // reporting one they are not looking at.
      onScreen,
      selected: onScreen ? selected : [],
      expanded: record.expanded,
      total: Object.keys(record.containers).length + Object.keys(record.components).length,
    }),
  );
}

function handleShowInBolt(args: any): McpToolResult {
  const directory = cwdOf(args);
  if (!directory) return ontologyRefuse(needCwd);

  const { record } = readOntology(directory);
  if (!record) return ontologyRefuse("There is no model for this repo yet -- call upsertContainers first.");
  const known = new Set([...Object.keys(record.containers), ...Object.keys(record.components)]);
  const pick = (v: unknown) =>
    (Array.isArray(v) ? v : []).filter(
      (id): id is string => typeof id === "string" && known.has(id),
    );

  const select = pick(args?.select);
  const highlight = pick(args?.highlight);
  const collapse = pick(args?.collapse).filter((id) => record.containers[id]);
  const note = typeof args?.note === "string" && args.note.trim() ? args.note.trim() : null;
  const filter = typeof args?.filter === "string" ? args.filter : null;

  // Ids that match nothing are the common failure -- claude guessing a slug rather
  // than reading one back. Doing nothing quietly would look like the tool is broken.
  const asked =
    (args?.select?.length ?? 0) + (args?.highlight?.length ?? 0) + (args?.expand?.length ?? 0) > 0;
  if (asked && !select.length && !highlight.length && !pick(args?.expand).length)
    return ontologyRefuse(`No such id in the model. Its ids are: ${[...known].join(", ")}`);

  // Opening a container whose parent is shut shows nothing, so open the chain above
  // it too.
  const expand = new Set<string>();
  for (const id of pick(args?.expand)) {
    let at: string | null = record.containers[id] ? id : null;
    const seen = new Set<string>();
    while (at && !seen.has(at)) {
      seen.add(at);
      expand.add(at);
      at = record.containers[at]?.parentId ?? null;
    }
  }

  // Selecting, opening and highlighting are all recorded against the repo they name, so
  // they land whether or not anybody is watching. Moving the camera and setting the search
  // box are this window's state, and mean nothing in a model that is not on screen.
  const watching = store.get(ontologyDirectoryAtom) === directory;

  const did: string[] = [];
  if (select.length) {
    store.set(selectNodesAtom, { ids: select, directory });
    // Pointing at something in a persistent world means travelling to it: the camera
    // moves, the structure does not.
    if (watching) store.set(cameraTargetAtom, { id: select[0], at: Date.now() });
    did.push(`selected ${select.length}`);
  }
  if (expand.size || collapse.length) {
    store.set(changeExpandedAtom, { directory, expand: [...expand], collapse });
    if (expand.size) did.push(`opened ${expand.size} container(s)`);
    if (collapse.length) did.push(`closed ${collapse.length} container(s)`);
  }
  // Presence of the key is the gesture, not its length: an empty array is how a
  // pointer comes back down, and rejecting it would leave a stale ring on screen.
  if (Array.isArray(args?.highlight) || note) {
    const on = highlight.length > 0 || !!note;
    store.set(highlightAtom, on ? { directory, ids: highlight, note } : null);
    if (watching && on && highlight.length)
      store.set(cameraTargetAtom, { id: highlight[0], at: Date.now() });
    did.push(on ? `highlighted ${highlight.length}` : "cleared the highlight");
  }
  if (filter !== null) {
    if (watching) {
      store.set(searchQueryAtom, filter);
      did.push(filter ? `filtered by "${filter}"` : "cleared the filter");
    } else did.push("left the search box alone, since that repo is not the one on screen");
  }

  if (!did.length)
    return errorResult("Nothing to show: pass select, expand, collapse, highlight or filter.");
  store.set(ontologyErrorAtom, null);
  // Say where it landed. Claude cannot see which repo is open, and guessing produced
  // messages telling the user to go and open something they were already looking at.
  const where = watching ? "" : ` in ${directory} -- the window is on ${store.get(ontologyDirectoryAtom) || "no repo"}, so it is waiting there`;
  return textResult(`Bolt: ${did.join(", ")}${where}.`);
}

// Resolves to the error message the command reported, or null when it ran clean.
type Runner = (cmd: string) => Promise<string | null>;

let runner: Runner | null = null;

// Unlike runCommand this is not held to MCP_COMMANDS: a Bolt command the user wrote may run any palette line.
export const runPalette = (cmd: string): Promise<string | null> =>
  runner ? runner(cmd) : Promise.resolve("Bolt's command input is not ready yet.");

const quoted = (cmds: string[]) => cmds.map((c) => `'${c}'`).join(", ");

// submit captures settings.directory at render time, so the runner that just moved
// Bolt into a new worktree still points at the old one. App hands us a fresh arrow
// every render and every command toggles `loading`, so a changed identity means the
// render committed and the next command will see the workspace it landed in.
// ponytail: 20 ticks then run anyway -- a render that slow is a hung window, not a
// batch worth abandoning. Subscribe to settingsAtom instead if that ever bites.
async function awaitRerender(): Promise<void> {
  const before = runner;
  for (let i = 0; i < 20 && runner === before; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function handleRunCommand(args: any): Promise<McpToolResult> {
  const directory = cwdOf(args);
  if (!directory)
    return errorResult("cwd is required: it is the workspace the command runs in.");

  // A command acts on the window's own workspace, so running one for a repo Bolt does
  // not have open would silently branch the wrong worktree. Checked once for the whole
  // batch: `new -bw` moves the window, and the commands after it are meant to follow.
  const open = store.get(ontologyDirectoryAtom);
  if (directory !== open)
    return errorResult(
      `Bolt has ${open || "no repo"} open, not ${directory}. A command runs in the open workspace — switch Bolt there first.`,
    );

  const raw = Array.isArray(args?.command) ? args.command : [args?.command];
  const cmds: string[] = raw
    .filter((c: unknown): c is string => typeof c === "string")
    .map((c: string) => c.trim())
    .filter(Boolean);
  if (!cmds.length) return errorResult('command is required, e.g. ["new my-branch -bw"].');

  const refusal = mcpRefusal(cmds);
  if (refusal) return errorResult(refusal);

  if (!runner) return errorResult("Bolt's command input is not ready yet.");

  const ran: string[] = [];
  for (const cmd of cmds) {
    if (ran.length) await awaitRerender();
    const error = await runner!(cmd);
    if (error) {
      const skipped = cmds.slice(ran.length + 1);
      return errorResult(
        `'${cmd}' failed: ${error}.` +
          (ran.length ? ` Already ran: ${quoted(ran)}.` : "") +
          (skipped.length ? ` Not run: ${quoted(skipped)}.` : ""),
      );
    }
    ran.push(cmd);
  }

  return textResult(`Ran ${quoted(ran)} in ${directory}.`);
}

type Cut = { branch: string; path: string; existed: boolean; setupFailed?: string[] };

export async function addWorkspaceTabs(paths: string[], group: string | null) {
  const settings = store.get(settingsAtom);
  const tabs = (settings.tabs || []).map(normalizeTab);
  const taken = new Set([...tabs, ...(settings.pinned || []).map(normalizeTab)].map((t) => t.path));
  for (const path of paths) {
    if (taken.has(path)) continue;
    taken.add(path);
    tabs.push({ name: tabNameFor(path), path, ...(group ? { group } : {}) });
  }
  const groups = settings.groups || [];
  await store.set(settingsAtom, {
    ...settings,
    tabs,
    ...(group && !groups.includes(group) ? { groups: [...groups, group] } : {}),
  });
}

// The headless sibling of `new <name> -bw`: same git, none of the window. The context
// carries no `add`, so nothing reaches the palette, and settings.directory is never
// written, so the user stays where they were.
async function handleCreateWorktrees(args: any): Promise<McpToolResult> {
  const directory = cwdOf(args);
  if (!directory) return errorResult("cwd is required: it is the repo the branches are cut from.");

  const branches: string[] = (Array.isArray(args?.branches) ? args.branches : [])
    .filter((b: unknown): b is string => typeof b === "string")
    .map((b: string) => b.trim())
    .filter(Boolean);
  if (!branches.length)
    return errorResult('branches is required, e.g. ["auth-intake", "auth-callback"].');

  const parent = typeof args?.parent === "string" && args.parent.trim() ? args.parent.trim() : undefined;
  const group = typeof args?.group === "string" && args.group.trim() ? args.group.trim() : null;
  const context = { directory, args: [], verbose: false };

  const cuts: Cut[] = [];
  let failure: string | null = null;
  // Serial: `git worktree add` takes the repo lock and checks out a whole tree.
  for (const branch of branches) {
    const existing = await getWorktreeForBranch(branch, directory);
    if (existing) {
      cuts.push({ branch, path: existing, existed: true });
      continue;
    }
    try {
      const { path, setupFailed } = await createBranchWithWorktree(context, branch, parent);
      cuts.push({ branch, path, existed: false, ...(setupFailed.length ? { setupFailed } : {}) });
    } catch (err: any) {
      failure = `'${branch}' failed: ${err?.message || "unknown error"}.`;
      break;
    }
  }

  // One settings write for everything that landed, even when a later branch failed --
  // a worktree on disk with no tab is worse than a partial batch.
  if (cuts.length) await addWorkspaceTabs(cuts.map((c) => c.path), group);

  if (failure)
    return errorResult(
      failure + (cuts.length ? ` Made: ${cuts.map((c) => c.branch).join(", ")}.` : ""),
    );
  return textResult(JSON.stringify({ directory, group, created: cuts }));
}

// Typed into a shell rather than spawned: the default `c` is a shell function, not a binary.
async function handleStartAgents(args: any): Promise<McpToolResult> {
  const paths: string[] = (Array.isArray(args?.paths) ? args.paths : []).map(trimSlash).filter(Boolean);
  if (!paths.length) return errorResult("paths is required: the workspace tab paths to start agents in.");

  const settings = store.get(settingsAtom);
  const known = new Set(
    [...(settings.tabs || []), ...(settings.pinned || [])].map((t) => normalizeTab(t).path),
  );
  const unknown = paths.filter((p) => !known.has(p));
  if (unknown.length)
    return errorResult(`Not workspace tabs: ${unknown.join(", ")}. Nothing was started.`);

  const prompt = typeof args?.prompt === "string" ? args.prompt.trim() : "";
  const command = (settings.agentCommand || "c") + (prompt ? ` ${shellQuote(prompt)}` : "");

  const started: Array<{ path: string; sessionId: string }> = [];
  for (const path of [...new Set(paths)]) {
    try {
      const sessionId = await store.set(openWorkspaceTerminalAtom, path);
      await window.pty.write(sessionId, command + "\r");
      started.push({ path, sessionId });
    } catch (err: any) {
      return errorResult(
        `'${path}' failed: ${err?.message || "unknown error"}.` +
          (started.length ? ` Started: ${started.map((s) => s.path).join(", ")}.` : ""),
      );
    }
  }
  return textResult(JSON.stringify({ command, started }));
}

async function handleStartGroupSession(args: any): Promise<McpToolResult> {
  const group = typeof args?.group === "string" ? args.group.trim() : "";
  if (!group) return errorResult("group is required: the group's name, from getWorkspaceTabs.");
  try {
    return textResult(JSON.stringify(await store.set(startGroupSessionAtom, group)));
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}

const pathsOf = (args: any): string[] =>
  [...new Set<string>((Array.isArray(args?.paths) ? args.paths : []).map(trimSlash).filter(Boolean))];

// All-or-nothing, like startAgents: a path that is not a regular tab refuses the call.
async function handleSetTabGroup(args: any): Promise<McpToolResult> {
  const paths = pathsOf(args);
  if (!paths.length) return errorResult("paths is required: the workspace tab paths to move.");
  if (args?.group !== null && typeof args?.group !== "string")
    return errorResult("group is required: a group name, or null to ungroup.");
  const group: string | null = typeof args.group === "string" && args.group.trim() ? args.group.trim() : null;

  const settings = store.get(settingsAtom);
  const tabs = (settings.tabs || []).map(normalizeTab);
  const byPath = new Map(tabs.map((t) => [t.path, t]));
  const unknown = paths.filter((p) => !byPath.has(p));
  if (unknown.length) return errorResult(`Not regular workspace tabs: ${unknown.join(", ")}. Nothing moved.`);
  const homes = paths.filter((p) => byPath.get(p)!.home);
  if (homes.length) return errorResult(`Group homes cannot be moved: ${homes.join(", ")}. Nothing moved.`);

  const groups = settings.groups || [];
  const nextGroups = group && !groups.includes(group) ? [...groups, group] : groups;
  const moved = tabs.map((t) => {
    if (!paths.includes(t.path)) return t;
    if (group) return { ...t, group };
    const { group: _omit, ...rest } = t;
    return rest;
  });
  await store.set(settingsAtom, { ...settings, groups: nextGroups, tabs: regroup(moved, nextGroups) });
  return textResult(group ? `Moved ${paths.length} tab(s) into ${group}.` : `Ungrouped ${paths.length} tab(s).`);
}

async function handleCloseTabs(args: any): Promise<McpToolResult> {
  const paths = pathsOf(args);
  if (!paths.length) return errorResult("paths is required: the workspace tab paths to close.");
  const settings = store.get(settingsAtom);
  const known = new Set([...(settings.tabs || []), ...(settings.pinned || [])].map((t) => normalizeTab(t).path));
  const unknown = paths.filter((p) => !known.has(p));
  if (unknown.length) return errorResult(`Not workspace tabs: ${unknown.join(", ")}. Nothing closed.`);
  const next = paths.reduce((s, p) => dropTab(s, p).settings, settings);
  await store.set(settingsAtom, next);
  return textResult(`Closed ${paths.join(", ")}. Their worktrees and terminals are untouched.`);
}

// Typing into sessions that already exist. startAgents spawns; this one never does,
// because "run it in each terminal" means the terminals already on screen.
async function handleSendToTerminals(args: any): Promise<McpToolResult> {
  const ids: string[] = (Array.isArray(args?.sessionIds) ? args.sessionIds : [])
    .filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0);
  if (!ids.length)
    return errorResult("sessionIds is required: the terminals to type into, from getWorkspaceTabs.");

  const text = typeof args?.text === "string" ? args.text : "";
  if (!text.trim()) return errorResult("text is required: what to type.");

  const live = new Set(
    Object.values(store.get(terminalsByWorkspaceAtom)).flatMap((terms) =>
      terms.map((t) => t.sessionId),
    ),
  );
  const unknown = ids.filter((id) => !live.has(id));
  if (unknown.length)
    return errorResult(`No such terminal: ${unknown.join(", ")}. Nothing was sent.`);

  const sent: string[] = [];
  for (const sessionId of [...new Set(ids)]) {
    try {
      await queueSubmit(sessionId, text);
      sent.push(sessionId);
    } catch (err: any) {
      return errorResult(
        `'${sessionId}' failed: ${err?.message || "unknown error"}.` +
          (sent.length ? ` Sent to: ${sent.join(", ")}.` : ""),
      );
    }
  }
  return textResult(JSON.stringify({ text, sent }));
}

// What a terminal said, not what it drew: the transcript first, the scrollback only as
// the fallback for a shell that has no claude in it.
async function handleReadTerminals(args: any): Promise<McpToolResult> {
  const ids: string[] = (Array.isArray(args?.sessionIds) ? args.sessionIds : [])
    .filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0);
  if (!ids.length)
    return errorResult("sessionIds is required: the terminals to read, from getWorkspaceTabs.");
  const lines = Number.isFinite(args?.lines) ? Number(args.lines) : 60;

  const status = store.get(terminalStatusAtom);
  const out = [];
  for (const sessionId of [...new Set(ids)]) {
    const info = status[sessionId];
    if (!info) {
      out.push({ sessionId, gone: true });
      continue;
    }
    const claudePid = claudePidOf(info);
    const brief = claudePid ? await window.claude.sessionBrief(claudePid) : null;
    out.push({
      sessionId,
      status: info.status,
      label: info.label,
      needsInput: info.needsInput,
      pendingQuestion: brief?.pendingQuestion ?? null,
      messages: brief?.messages ?? [],
      tail: brief ? undefined : await window.pty.tail(sessionId, lines),
    });
  }
  return textResult(JSON.stringify(out));
}

// Membership is checked against the terminal callerTerminal infers, so it holds only as far as a caller's cwd and sessionId are honest.
function boardFor(args: any): { board: Board; termId: string } | McpToolResult {
  const name = typeof args?.board === "string" ? args.board.trim() : "";
  const board = name ? findBoard(store.get(boardsAtom), name) : undefined;
  const termId = callerTerminal(args);
  if (!termId) return errorResult("Could not tell which Bolt terminal you are running in. Pass your cwd, and your sessionId if you know it.");
  if (!board || !board.members.includes(termId)) return errorResult(`Not a member of board ${name || "(none named)"}.`);
  return { board, termId };
}

function membersOf(board: Board, termId: string): string {
  const targets = store.get(hubTargetsAtom);
  return board.members
    .map((m) => {
      const t = targets.find((x) => x.kind === "terminal" && x.members[0].sessionId === m);
      const name = t ? `@${t.handle} (${t.label})` : `closed terminal ${m.slice(0, 8)}`;
      return m === termId ? `${name} -- you` : name;
    })
    .join(", ");
}

function handleListBoards(args: any): McpToolResult {
  const termId = callerTerminal(args);
  if (!termId) return errorResult("Could not tell which Bolt terminal you are running in. Pass your cwd, and your sessionId if you know it.");
  const mine = store.get(boardsAtom).filter((b) => b.members.includes(termId));
  return textResult(
    mine
      .map((b) => {
        const flagged = flaggedFor(b, termId).length;
        return `${b.name} (${b.notes.length} notes${flagged ? `, ${flagged} flagged for you` : ""}) -- members: ${membersOf(b, termId)}`;
      })
      .join("\n") || "You are not on any board.",
  );
}

function handlePostBoard(args: any): McpToolResult {
  const text = typeof args?.text === "string" ? args.text.trim() : "";
  if (!text) return errorResult("text is required.");
  const hit = boardFor(args);
  if ("content" in hit) return hit;
  const from = store.get(hubTargetsAtom).find((t) => t.kind === "terminal" && t.members[0].sessionId === hit.termId)?.handle ?? hit.termId;
  const { pushed, flagged } = store.set(postToBoardAtom, { boardId: hit.board.id, from: `@${from}`, fromTerm: hit.termId, text, push: args?.push === true });
  const sent = pushed.length ? ` Pushed to ${pushed.join(", ")}.` : flagged.length ? ` Flagged for ${flagged.join(", ")}.` : "";
  return textResult(`Posted to ${hit.board.name}.${sent}`);
}

function handleReadBoard(args: any): McpToolResult {
  const limit = typeof args?.limit === "number" && args.limit > 0 ? Math.floor(args.limit) : 20;
  const hit = boardFor(args);
  if ("content" in hit) return hit;
  const flagged = flaggedFor(hit.board, hit.termId);
  const recent = hit.board.notes.slice(-limit);
  const shown = [...flagged.filter((n) => !recent.includes(n)), ...recent];
  const notes = shown.map((n) => `${n.flags?.includes(hit.termId) ? "[flagged for you] " : ""}${n.from}: ${n.text}`);
  const members = `Members: ${membersOf(hit.board, hit.termId)}`;
  if (flagged.length) store.set(clearFlagsAtom, { boardId: hit.board.id, sessionId: hit.termId });
  return textResult(`${members}\n\n${notes.join("\n\n") || `${hit.board.name} has no notes.`}`);
}

// The connection carries no per-pty identity, so the caller's terminal is inferred: its own
// agent session when it names one, else the agent terminal in its cwd, and among several
// the one streaming right now -- a tool call only ever arrives mid-turn.
function callerTerminal(args: any): string | null {
  const status = store.get(terminalStatusAtom);
  const claimed = typeof args?.sessionId === "string" ? args.sessionId.trim() : "";
  if (claimed) {
    const hit = Object.entries(status).find(([, info]) => info.agentSessionId === claimed);
    if (hit) return hit[0];
  }
  const cwd = cwdOf(args);
  const terminals = Object.values(store.get(terminalsByWorkspaceAtom))
    .flat()
    .filter((t) => status[t.sessionId]?.agentPid);
  const agents = terminals.map((t) => t.sessionId);
  const here = terminals
    .filter((t) => {
      const tcwd = trimSlash(t.cwd);
      return !!cwd && !!tcwd && (cwd === tcwd || cwd.startsWith(tcwd + "/"));
    })
    .map((t) => t.sessionId);
  const streaming = (ids: string[]) => ids.filter((id) => status[id]?.status === "agent");
  const focused = store.get(focusedTerminalAtom);
  if (here.length === 1) return here[0];
  if (streaming(here).length === 1) return streaming(here)[0];
  if (focused && here.includes(focused)) return focused;
  if (here.length === 0 && streaming(agents).length === 1) return streaming(agents)[0];
  return null;
}

function handleGraph(name: string, args: any): McpToolResult {
  const termId = callerTerminal(args);
  if (!termId)
    return errorResult("Could not tell which Bolt terminal you are running in. Pass your cwd, and your sessionId if you know it.");
  if (name === "graphUpsert") {
    const nodes = Array.isArray(args?.nodes) ? args.nodes : [];
    const edges = Array.isArray(args?.edges) ? args.edges : [];
    store.set(upsertGraphAtom, { termId, nodes, edges });
  } else if (name === "graphRemove") {
    store.set(removeFromGraphAtom, {
      termId,
      nodeIds: Array.isArray(args?.nodeIds) ? args.nodeIds : [],
      edgeIds: Array.isArray(args?.edgeIds) ? args.edgeIds : [],
    });
  }
  const graph = store.get(termGraphsAtom)[termId];
  if (!graph?.nodes.length)
    return textResult(`The graph is empty.${graph?.landmark ? ` Landmark: ${graph.landmark.x},${graph.landmark.y}` : ""}`);
  const nodes = graph.nodes.map((n) =>
    [
      `- ${n.id === n.title ? n.title : `${n.title} (id ${n.id})`}`,
      n.kind && ` [${n.kind}]`,
      n.status && ` {${n.status}}`,
      n.color && ` (color ${n.color})`,
      ` @${n.x},${n.y}`,
      n.file && ` ${n.file}${n.line ? `:${n.line}` : ""}`,
      n.description && ` -- user note: ${n.description}`,
    ]
      .filter(Boolean)
      .join(""),
  );
  const edges = graph.edges.map((e) => `- ${e.id}${e.label ? ` (${e.label})` : ""}`);
  const landmark = graph.landmark ? `\n\nLandmark: ${graph.landmark.x},${graph.landmark.y}` : "";
  return textResult(`Nodes:\n${nodes.join("\n")}${edges.length ? `\n\nEdges:\n${edges.join("\n")}` : ""}${landmark}`);
}

// Signed with the caller's terminal handle and the repo/branch it works in, so the note says
// where it came from. Whatever of that can't be found is left out; nothing found, no signature.
async function noteSignature(args: { cwd?: unknown; sessionId?: unknown } | undefined): Promise<string | null> {
  const termId = callerTerminal(args);
  const handle = termId
    ? store.get(hubTargetsAtom).find((t) => t.kind === "terminal" && t.members[0].sessionId === termId)?.handle
    : undefined;
  const cwd =
    cwdOf(args) ||
    Object.values(store.get(terminalsByWorkspaceAtom))
      .flat()
      .find((t) => t.sessionId === termId)?.cwd;
  const [repo, branch] = cwd
    ? await Promise.all([getRepoName(cwd), getCurrentBranch(cwd).catch(() => "")])
    : [null, ""];
  const where = repo ? (branch ? `${repo} (${branch})` : repo) : null;
  return [handle && `@${handle}`, where].filter(Boolean).join(" · ") || null;
}

async function handleSaveNote(
  args: { name?: unknown; text?: unknown; cwd?: unknown; sessionId?: unknown } | undefined,
): Promise<McpToolResult> {
  const fileName = typeof args?.name === "string" ? noteFileName(args.name) : null;
  if (!fileName) return errorResult("name is required.");
  const text = args?.text;
  if (typeof text !== "string" || !text.trim()) return errorResult("text is required.");
  const from = await noteSignature(args);
  const path = await writeNote(fileName, text, from);
  await store.set(refreshNotesAtom);
  // Mentions resolve when a strip renders, so one that matches nothing open today is kept, just reported.
  const live = new Set(store.get(hubTargetsAtom).filter((t) => t.kind !== "group").map((t) => t.handle));
  const mentions = noteMentions(splitSignature(text).body);
  const known = mentions.filter((m) => live.has(m)).map((m) => `@${m}`);
  const unknown = mentions.filter((m) => !live.has(m)).map((m) => `@${m}`);
  return textResult(
    `Saved bolt note ${fileName} (${path}), ${from ? `signed "— from ${from}"` : "unsigned: pass your cwd so Bolt can tell where it came from"}.` +
      (known.length ? ` Highlighted for ${known.join(", ")}.` : "") +
      (unknown.length ? ` No open terminal or workspace answers to ${unknown.join(", ")}; getWorkspaceTabs lists the handles.` : ""),
  );
}

async function handleOpenFile(args: any): Promise<McpToolResult> {
  const { filePath, startText, endText } = args || {};
  if (!filePath) return errorResult("filePath is required");

  if (startText || endText) {
    // Need to find line numbers from text markers
    try {
      const content = await window.file.read(filePath);
      const lines = content.split("\n");
      let startLine = 1;
      let startCol = 1;
      if (startText) {
        for (let i = 0; i < lines.length; i++) {
          const col = lines[i].indexOf(startText);
          if (col !== -1) {
            startLine = i + 1;
            startCol = col + 1;
            break;
          }
        }
      }
      await store.set(openFileAtLineAtom, { filePath, line: startLine, column: startCol });
    } catch {
      await store.set(openFileAtom, filePath);
    }
  } else {
    await store.set(openFileAtom, filePath);
  }

  return textResult(`Opened ${filePath}`);
}

function handleGetOpenEditors(): McpToolResult {
  const state = store.get(columnsStateAtom);
  const editors: Array<{ filePath: string; isActive: boolean; isDirty: boolean; mode: string }> = [];

  for (const group of state.groups) {
    for (let i = 0; i < group.tabs.length; i++) {
      const tab = group.tabs[i];
      const isActive = group.id === state.activeGroupId && i === group.activeIndex;
      editors.push({
        filePath: tab.filePath || tab.id,
        isActive,
        isDirty: tab.isDirty,
        mode: tab.mode,
      });
    }
  }

  return textResult(JSON.stringify(editors));
}

async function handleGetWorkspaceTabs(): Promise<McpToolResult> {
  const settings = store.get(settingsAtom);
  const groups = settings.groups || [];
  // Naming a terminal is what lets sendToTerminals reach one rather than spawning.
  const byWorkspace = store.get(terminalsByWorkspaceAtom);
  const termStatus = store.get(terminalStatusAtom);
  // The @handles bolt notes and boards mention: `name` for a workspace, `name/<terminal name or session tag>` for one terminal.
  const targets = store.get(hubTargetsAtom);
  const handleOf = (pred: (t: (typeof targets)[number]) => boolean) => targets.find(pred)?.handle ?? null;
  const rows = [
    ...(settings.pinned || []).map((t) => ({ tab: normalizeTab(t), pinned: true })),
    ...(settings.tabs || []).map((t) => ({ tab: normalizeTab(t), pinned: false })),
  ];

  const tabs = await Promise.all(
    rows.map(async ({ tab, pinned }) => {
      const [status, worktree, repoName] = await Promise.all([
        getBranchStatus(tab.path),
        getWorktreeContext(tab.path).catch(() => null),
        getRepoName(tab.path),
      ]);
      return {
        name: tab.name,
        handle: handleOf((t) => t.kind === "workspace" && t.path === tab.path),
        path: tab.path,
        // The group it renders in, not the one it names: a group dropped from
        // settings.groups reads as ungrouped everywhere else too.
        group: groupKey(tab, groups) ?? null,
        groupHome: !!tab.home && !!groupKey(tab, groups),
        pinned,
        hidden: !!tab.hidden,
        active: tab.path === settings.directory,
        // getWorktreeContext's own repoName is the tab path's basename, so a tab on a
        // subdirectory would report itself as the repo.
        repoName,
        isWorktree: !!worktree?.isWorktree,
        mainRepoPath: worktree?.mainRepoPath ?? null,
        // Most recently active first, so terminals[0] is the session in use.
        terminals: byRecency(byWorkspace[tab.path] || [], termStatus).map((t) => {
          const info = termStatus[t.sessionId];
          return {
            sessionId: t.sessionId,
            handle: handleOf((h) => h.kind === "terminal" && h.members[0].sessionId === t.sessionId),
            status: info?.status ?? "idle",
            label: info?.label || "",
            needsInput: !!info?.needsInput,
          };
        }),
        ...status,
      };
    })
  );

  return textResult(JSON.stringify({ directory: settings.directory, groups, tabs }));
}

function handleGetCurrentSelection(): McpToolResult {
  const editors = monaco.editor.getEditors();
  for (const editor of editors) {
    if (!editor.hasTextFocus()) continue;
    const selection = editor.getSelection();
    const model = editor.getModel();
    if (!selection || !model) continue;

    const selectedText = model.getValueInRange(selection);
    // The editors are built without a path-bearing model uri, so uri.path is "/1".
    const filePath = pathOfEditor(editor) ?? model.uri.path;
    return textResult(
      JSON.stringify({
        filePath,
        startLine: selection.startLineNumber,
        startColumn: selection.startColumn,
        endLine: selection.endLineNumber,
        endColumn: selection.endColumn,
        text: selectedText,
      })
    );
  }

  // No focused editor with selection — try any editor with a non-empty selection
  for (const editor of editors) {
    const selection = editor.getSelection();
    const model = editor.getModel();
    if (!selection || !model || selection.isEmpty()) continue;

    const selectedText = model.getValueInRange(selection);
    const filePath = pathOfEditor(editor) ?? model.uri.path;
    return textResult(
      JSON.stringify({
        filePath,
        startLine: selection.startLineNumber,
        startColumn: selection.startColumn,
        endLine: selection.endLineNumber,
        endColumn: selection.endColumn,
        text: selectedText,
      })
    );
  }

  return textResult(JSON.stringify({ text: "" }));
}

function handleGetDiagnostics(args: any): McpToolResult {
  const markers = monaco.editor.getModelMarkers({}).map((m) => ({ ...m, filePath: pathOfModel(m.resource) ?? m.resource.path }));
  let filtered = markers;

  if (args?.uri) {
    const targetPath = args.uri.replace("file://", "");
    filtered = markers.filter((m) => m.filePath === targetPath);
  }

  const diagnostics = filtered.map((m) => ({
    filePath: m.filePath,
    severity: m.severity === 8 ? "error" : m.severity === 4 ? "warning" : m.severity === 2 ? "info" : "hint",
    message: m.message,
    startLine: m.startLineNumber,
    startColumn: m.startColumn,
    endLine: m.endLineNumber,
    endColumn: m.endColumn,
    source: m.source || "",
  }));

  return textResult(JSON.stringify(diagnostics));
}

async function handleSaveDocument(args: any): Promise<McpToolResult> {
  const { filePath } = args || {};
  if (!filePath) return errorResult("filePath is required");

  const state = store.get(columnsStateAtom);
  for (const group of state.groups) {
    for (const tab of group.tabs) {
      if (tab.filePath === filePath && tab.mode === "file") {
        await store.set(saveFileAtom, tab.id);
        return textResult(`Saved ${filePath}`);
      }
    }
  }

  return errorResult(`File not open: ${filePath}`);
}

function handleCheckDocumentDirty(args: any): McpToolResult {
  const { filePath } = args || {};
  if (!filePath) return errorResult("filePath is required");

  const state = store.get(columnsStateAtom);
  for (const group of state.groups) {
    for (const tab of group.tabs) {
      if (tab.filePath === filePath) {
        return textResult(JSON.stringify({ isDirty: tab.isDirty }));
      }
    }
  }

  return textResult(JSON.stringify({ isDirty: false, notOpen: true }));
}

async function handleOpenDiff(args: any): Promise<McpToolResult> {
  const { old_file_path, new_file_contents } = args || {};
  if (!old_file_path) return errorResult("old_file_path is required");

  let original = "";
  try {
    original = await window.file.read(old_file_path);
  } catch {
    // File might not exist yet
  }

  store.set(openDiffAtom, {
    original,
    modified: new_file_contents || "",
    filePath: old_file_path,
  });

  return textResult(`Opened diff for ${old_file_path}`);
}

function handleCloseTab(args: any): McpToolResult {
  const { tab_name } = args || {};
  if (!tab_name) return errorResult("tab_name is required");

  const state = store.get(columnsStateAtom);
  for (const group of state.groups) {
    for (let i = 0; i < group.tabs.length; i++) {
      const tab = group.tabs[i];
      const name = tab.filePath.split("/").pop() || tab.filePath;
      if (tab.id === tab_name || tab.filePath === tab_name || name === tab_name) {
        // Temporarily set active group so closeTabAtom works on the right group
        store.set(columnsStateAtom, { ...state, activeGroupId: group.id });
        store.set(closeTabAtom, i);
        return textResult(`Closed tab: ${tab_name}`);
      }
    }
  }

  return errorResult(`Tab not found: ${tab_name}`);
}

function handleCloseAllDiffTabs(): McpToolResult {
  const state = store.get(columnsStateAtom);
  let closed = 0;

  // Close in reverse order to avoid index shifting issues
  for (const group of state.groups) {
    const diffIndices = group.tabs
      .map((t, i) => (t.mode === "diff" ? i : -1))
      .filter((i) => i !== -1)
      .reverse();

    for (const idx of diffIndices) {
      // Re-read state each time since closeTabAtom mutates it
      const current = store.get(columnsStateAtom);
      store.set(columnsStateAtom, { ...current, activeGroupId: group.id });
      store.set(closeTabAtom, idx);
      closed++;
    }
  }

  return textResult(`Closed ${closed} diff tab(s)`);
}

function imageBlock(dataUrl: string): McpContent {
  return { type: "image", data: dataUrl.replace(/^data:image\/\w+;base64,/, ""), mimeType: "image/png" };
}

// Relative paths resolve against the open workspace; the renderer has no path module.
async function saveShot(dataUrl: string, p: string): Promise<string> {
  const dir = trimSlash(getDefaultStore().get(settingsAtom).directory);
  const abs = p.startsWith("/") ? p : `${dir}/${p}`;
  const res = await window.webview.saveImage(dataUrl, abs);
  return "error" in res ? `Save failed: ${res.error}` : `Saved ${res.path}`;
}

async function handleGetInspectedElement(args: any): Promise<McpToolResult> {
  const el = getInspected();
  if (!el) return errorResult("Nothing inspected yet. Ask the user to hold shift and click the element in a Bolt web tab.");
  const { image, ...rest } = el;
  let text = JSON.stringify(rest, null, 2);
  if (image && args?.path) text += `\n\n${await saveShot(image, args.path)}`;
  const content: McpContent[] = [{ type: "text", text }];
  if (image) content.push(imageBlock(image));
  return { content };
}

// Electron's <webview>, as much of it as driving one needs.
type WebviewEl = HTMLElement & {
  src: string;
  getURL: () => string;
  getWebContentsId: () => number;
  executeJavaScript: (code: string) => Promise<unknown>;
};

const MAX_READ = 20000;

type Point = [number, number];

async function listLogs(el: WebviewEl, kind: "console" | "network"): Promise<McpToolResult> {
  const entries = await window.webview.logs(el.getWebContentsId(), kind);
  if (!entries.length) return textResult(`${el.getURL()}\n\nNo ${kind} entries since this page loaded.`);
  const lines = entries.map((e) =>
    kind === "console"
      ? `[${e.level}] ${e.message} (${e.source})`
      : `${e.method} ${e.status ?? "pending"} ${e.url} (${e.resourceType})`
  );
  return textResult(`${el.getURL()}\n\n${lines.join("\n").slice(-MAX_READ)}`);
}

async function handleBrowse(args: any): Promise<McpToolResult> {
  const active = getActiveWebview();
  if (!active) return errorResult("No web tab is showing in Bolt. Ask the user to open one with `browser <url>`.");
  const el = active.el as WebviewEl;
  const { action, url, selector, text, path } = args || {};
  const sel = JSON.stringify(selector || "");

  if ((action === "navigate" || action === "click" || action === "type") && !active.armed)
    return errorResult(
      `This web tab is not armed, so ${action} is refused. Ask the user to click the robot button in the web tab's toolbar, then try again.`
    );

  switch (action) {
    case "navigate": {
      if (!url) return errorResult("navigate needs a url.");
      el.src = url;
      return textResult(`Navigating to ${url}`);
    }
    case "click": {
      if (!selector) return errorResult("click needs a selector.");
      const at = (await el.executeJavaScript(
        `(()=>{const n=document.querySelector(${sel});if(!n)return null;` +
          `n.scrollIntoView({block:"center",inline:"center"});const r=n.getBoundingClientRect();` +
          `return {x:r.left+r.width/2,y:r.top+r.height/2}})()`
      )) as { x: number; y: number } | null;
      if (!at) return errorResult(`No element matches ${selector}`);
      await window.webview.click(el.getWebContentsId(), at.x, at.y);
      return textResult(`Clicked ${selector}`);
    }
    case "type": {
      if (!selector) return errorResult("type needs a selector.");
      // Selecting what's there first makes the insert replace it rather than append.
      const hit = await el.executeJavaScript(
        `(()=>{const n=document.querySelector(${sel});if(!n)return false;n.focus();` +
          `if(typeof n.select==="function")n.select();else document.execCommand("selectAll");` +
          `${text ? "" : 'document.execCommand("delete");'}return true})()`
      );
      if (!hit) return errorResult(`No element matches ${selector}`);
      if (text) await window.webview.insertText(el.getWebContentsId(), text);
      return textResult(`Typed into ${selector}`);
    }
    case "read": {
      const read = await el.executeJavaScript(
        selector
          ? `(()=>{const n=document.querySelector(${sel});return n?n.innerText:null})()`
          : `document.body.innerText`
      );
      if (read === null) return errorResult(`No element matches ${selector}`);
      return textResult(`${el.getURL()}\n\n${String(read).slice(0, MAX_READ)}`);
    }
    case "screenshot": {
      const image = await window.webview.screenshot(el.getWebContentsId());
      if (!image) return errorResult("Screenshot failed — the page may still be loading.");
      const head = path ? `${el.getURL()}\n\n${await saveShot(image, path)}` : el.getURL();
      return { content: [{ type: "text", text: head }, imageBlock(image)] };
    }
    case "draw": {
      const shapes: any[] = Array.isArray(args?.shapes) ? args.shapes : [];
      if (!shapes.length) return errorResult("draw needs shapes.");
      const num = (...v: unknown[]) => v.every((n) => typeof n === "number");
      const pt = (p: unknown) => Array.isArray(p) && p.length === 2 && num(...p);
      const bad = shapes.find((s) =>
        s?.type === "box"
          ? !s.selector && !num(s.x, s.y, s.width, s.height)
          : s?.type === "arrow"
            ? !pt(s.from) || !pt(s.to)
            : s?.type === "text"
              ? !num(s.x, s.y) || !s.text
              : s?.type === "path"
                ? !Array.isArray(s.points) || !s.points.every(pt)
                : true
      );
      if (bad) return errorResult(`Bad shape: ${JSON.stringify(bad)}`);
      const sels = shapes.filter((s) => s.type === "box" && s.selector).map((s) => s.selector as string);
      // Scroll is read before scrollIntoView too: x/y shapes were placed against the view as it was.
      const at = (await el.executeJavaScript(
        `(()=>{const sels=${JSON.stringify(sels)};const before=[scrollX,scrollY];const ns=sels.map(s=>document.querySelector(s));` +
          `const miss=sels.find((s,i)=>!ns[i]);if(miss)return {miss};` +
          `ns[0]?.scrollIntoView({block:"center",inline:"center"});` +
          `return {before,after:[scrollX,scrollY],rects:ns.map(n=>{const r=n.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})}})()`
      )) as { miss?: string; before: Point; after: Point; rects: number[][] };
      if (at.miss) return errorResult(`No element matches ${at.miss}`);
      const [bx, by] = at.before;
      const [ax, ay] = at.after;
      const shift = (p: Point): Point => [p[0] + bx, p[1] + by];
      let r = 0;
      const placed: Shape[] = shapes.map((s) => {
        const style = { color: s.color, label: s.label };
        if (s.type === "box" && s.selector) {
          const [x, y, w, h] = at.rects[r++];
          return { ...style, type: "box", x: x + ax - 4, y: y + ay - 4, width: w + 8, height: h + 8 };
        }
        if (s.type === "box") return { ...style, type: "box", x: s.x + bx, y: s.y + by, width: s.width, height: s.height };
        if (s.type === "arrow") return { ...style, type: "arrow", from: shift(s.from), to: shift(s.to) };
        if (s.type === "text") return { ...style, type: "text", x: s.x + bx, y: s.y + by, text: String(s.text) };
        return { ...style, type: "path", points: s.points.map(shift) };
      });
      drawShapes(active.tabId, placed);
      return textResult(`Drew ${placed.length} shape${placed.length === 1 ? "" : "s"}`);
    }
    case "clear": {
      clearShapes(active.tabId);
      return textResult("Cleared drawings");
    }
    case "network": {
      if (!text) return listLogs(el, "network");
      const id = el.getWebContentsId();
      const hits = (await window.webview.logs(id, "network")).filter((n) => n.url.includes(text)).reverse().slice(0, 5);
      if (!hits.length) return textResult(`${el.getURL()}\n\nNo request since this page loaded has a url containing ${text}.`);
      const parts = await Promise.all(
        hits.map(async (n) => {
          const res = await window.webview.responseBody(id, n.requestId);
          const body =
            "error" in res ? `(no body: ${res.error})` : res.base64Encoded ? `(binary, ${n.mimeType})` : res.body.slice(0, MAX_READ);
          return `${n.method} ${n.status ?? "pending"} ${n.url}\n${body}`;
        })
      );
      return textResult(`${el.getURL()}\n\n${parts.join("\n\n")}`);
    }
    case "console":
      return listLogs(el, "console");
    case "devtools": {
      await window.webview.devtools(el.getWebContentsId());
      return textResult(`Opened DevTools for ${el.getURL()}`);
    }
    default:
      return errorResult(`Unknown browse action: ${action}`);
  }
}

const SESSION_POLL_MS = 4000;

export function useMcpBridge(run: Runner) {
  // No dep array: submit is rebuilt every render, and a pinned one would run commands
  // against whatever directory was open when the app mounted.
  useEffect(() => {
    runner = run;
  });

  // Editor focus alone never says the file was left, so the footer follows the last file
  // tab instead. A terminal tab does not clear it: that is where the user talks to claude
  // about the file they just left, which is exactly when it has to hold. It empties when
  // the file is really gone -- closed, or swapped out by a workspace switch.
  useEffect(() => {
    let shown: string | null = null;
    const open = (filePath: string) =>
      store
        .get(columnsStateAtom)
        .groups.some((g) => g.tabs.some((t) => t.filePath === filePath));
    const report = () => {
      const { mode, filePath } = store.get(editorStateAtom);
      if (mode === "changes") return;
      if ((mode === "file" || mode === "diff") && filePath) {
        shown = filePath;
        reportSelection(filePath);
      } else if (shown && !open(shown)) {
        shown = null;
        clearSelection();
      }
    };
    report();
    return store.sub(editorStateAtom, report);
  }, []);

  // Claude's own process listing is the only way to know which session is in this
  // repo, and it is the source of write attribution. Polled here rather than in the
  // tool path, where a disk read would eat the caller's timeout.
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const sessions = await window.claude.sessions("");
        if (alive) store.set(liveSessionsAtom, sessions);
      } catch {
        // A listing that fails just means no attribution this tick.
      }
    };
    void poll();
    const timer = setInterval(poll, SESSION_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const unsub = window.mcp.onRequest(async (req) => {
      const { requestId, channel, data } = req;

      try {
        if (channel === "mcp:tool-call") {
          const result = await handleToolCall(data.name, data.arguments);
          window.mcp.respond(requestId, result);
        } else if (channel === "mcp:control") {
          // Handle control messages if needed in the future
          window.mcp.respond(requestId, { type: `${data.type}_response` });
        } else {
          window.mcp.respond(requestId, null, `Unknown channel: ${channel}`);
        }
      } catch (err: any) {
        window.mcp.respond(requestId, null, err?.message || "Unknown error");
      }
    });

    return () => {
      unsub();
    };
  }, []);
}
