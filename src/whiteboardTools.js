// Copied from ONTOLOGY_TYPES: mcpServer.check.mjs runs under plain node, which cannot import the .ts.
const ONTOLOGY_KINDS = [
  "domain", "capability", "workflow", "business_entity", "business_rule", "service", "function",
  "api_endpoint", "event", "queue", "trigger", "scheduled_job", "worker", "ui_surface", "database",
  "db_table", "db_column", "model", "variable", "cache", "file", "external_vendor", "external_api",
  "config", "infrastructure", "human_role",
];
const COLORS = ["blue", "green", "red", "orange", "purple", "yellow", "gray", "none"];

const where = {
  cwd: { type: "string", description: "Your working directory, absolute. Picks the repo whose whiteboards you mean." },
  boardId: { type: "string", description: "A board id from whiteboard_getContext's `boards`. Omit for the board the user last touched." },
};
const summary = { type: "string", description: "One line the user reads on the review card: what this change is for." };
const region = {
  type: "object",
  description: "A canvas rectangle in scene coordinates.",
  properties: { x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" } },
  required: ["x", "y", "width", "height"],
};
const id = { type: "string", description: "Stable id, [A-Za-z0-9_:.-]{1,64}. Pick your own so later calls can refer to it; omitted means one is generated." };
const shape = {
  type: "object",
  properties: {
    id,
    type: { type: "string", enum: ["rectangle", "ellipse", "diamond", "text", "frame"], default: "rectangle" },
    x: { type: "number" },
    y: { type: "number" },
    width: { type: "number" },
    height: { type: "number" },
    text: { type: "string", description: "The label inside the shape, the text of a text shape, or a frame's title." },
    kind: { type: "string", enum: ONTOLOGY_KINDS, description: "What the shape stands for in the software, when you know." },
    color: { type: "string", enum: COLORS },
    dashed: { type: "boolean", description: "Dashed outline: use for proposed or external things." },
    fontSize: { type: "number" },
  },
  required: ["x", "y"],
};
const connection = {
  type: "object",
  properties: {
    id,
    from: { type: "string", description: "Shape id the arrow starts at." },
    to: { type: "string", description: "Shape id the arrow points to." },
    label: { type: "string" },
    dashed: { type: "boolean" },
  },
  required: ["from", "to"],
};
const update = {
  type: "object",
  properties: {
    id: { type: "string" },
    x: { type: "number" },
    y: { type: "number" },
    width: { type: "number" },
    height: { type: "number" },
    text: { type: "string" },
    color: { type: "string", enum: COLORS },
    dashed: { type: "boolean" },
    kind: { type: "string", enum: ONTOLOGY_KINDS },
  },
  required: ["id"],
};

const tool = (name, description, properties, required = []) => ({
  name,
  description,
  inputSchema: { type: "object", properties: { ...where, ...properties }, required: ["cwd", ...required] },
});

export const WHITEBOARD_TOOLS = [
  tool(
    "whiteboard_getContext",
    "Read the user's whiteboard: every shape's id, type, text, bounds, ontology kind, arrow ends (from/to), groups and code link, plus a PNG of it, the user's selection and viewport, your earlier notes on shapes (semantics), recorded design decisions, pending proposals, and what the user did with your recent proposals. Defaults to the selection if there is one, otherwise what is on screen. Call it before answering anything about the board.",
    {
      scope: { type: "string", enum: ["selection", "viewport", "full"], description: "full only when asked about the whole board." },
      region,
      image: { type: "boolean", default: true },
    },
  ),
  tool("whiteboard_getSelection", "What the user has selected on the whiteboard, as getContext with scope selection and no image unless asked.", { image: { type: "boolean", default: false } }),
  tool("whiteboard_getSnapshot", "A PNG of the given shapes, a region, or the whole board.", { ids: { type: "array", items: { type: "string" } }, region }),
  tool(
    "whiteboard_createShapes",
    "Add shapes to the whiteboard. Additions land straight away as one undo step and are tagged as yours. Leave room: shapes are 200x80 by default.",
    { shapes: { type: "array", items: shape }, summary },
    ["shapes"],
  ),
  tool("whiteboard_addText", "Add a free text note to the whiteboard.", { id, text: { type: "string" }, x: { type: "number" }, y: { type: "number" }, fontSize: { type: "number" }, color: { type: "string", enum: COLORS } }, ["text", "x", "y"]),
  tool("whiteboard_connectShapes", "Draw arrows between shapes; the arrows stay bound when the user moves either end.", { connections: { type: "array", items: connection }, summary }, ["connections"]),
  tool("whiteboard_groupShapes", "Group shapes so they move together. Grouping only your own shapes applies directly; grouping the user's goes to them for review.", { ids: { type: "array", items: { type: "string" } }, summary }, ["ids"]),
  tool("whiteboard_updateShapes", "Move, resize, relabel, recolour or re-kind existing shapes. Never applied directly: the user sees a preview and accepts or rejects it.", { updates: { type: "array", items: update }, summary }, ["updates"]),
  tool("whiteboard_deleteShapes", "Propose deleting shapes. Never applied directly: the user sees them outlined in red and accepts or rejects.", { ids: { type: "array", items: { type: "string" } }, summary }, ["ids"]),
  tool(
    "whiteboard_proposeChanges",
    "Propose a batch of changes the user reviews as one card: preview on the canvas, accept all, some, or none. Use it for a redesign or any alternative you want the user to weigh. If the user edits a shape before accepting, that change is skipped rather than overwriting their edit.",
    {
      summary,
      create: { type: "array", items: shape },
      connect: { type: "array", items: connection },
      update: { type: "array", items: update },
      delete: { type: "array", items: { type: "string" } },
      group: { type: "array", items: { type: "array", items: { type: "string" } } },
    },
    ["summary"],
  ),
  tool("whiteboard_focusRegion", "Point the user at shapes or a region: brings the board to front, selects the ids and zooms to them.", { ids: { type: "array", items: { type: "string" } }, region }),
  tool(
    "whiteboard_attachCodeReference",
    "Link a shape to code inside this repo. The shape gets a link the user can click to open the file at that line.",
    { id: { type: "string" }, path: { type: "string", description: "Repo-relative or absolute path inside cwd." }, line: { type: "number" }, symbol: { type: "string", description: "The function, class or table name, so a renamed file can be found again." } },
    ["id", "path"],
  ),
  tool("whiteboard_getCodeReferences", "Code linked to shapes, with stale ones marked and, when a symbol was given, where it lives now.", { ids: { type: "array", items: { type: "string" } } }),
  tool(
    "whiteboard_annotate",
    "Record what shapes mean and why the design is what it is. Kept beside the board, not drawn on it, and returned by getContext in later sessions. shapes: {shapeId: {interpretation, confidence 0-1, relatedIds, notes}}. decisions: {shapeOrGroupId: {chosen, alternatives, reasons, limitations, files, status}}.",
    { shapes: { type: "object" }, decisions: { type: "object" } },
  ),
];

export const WHITEBOARD_TIMEOUT = 30000;
