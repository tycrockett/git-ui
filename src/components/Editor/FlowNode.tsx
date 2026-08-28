import { memo, useEffect, useState } from "react";
import { useSetAtom } from "jotai";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Check, X, DotsSixVertical, Circle, CheckCircle } from "@phosphor-icons/react";
import { splitInferred, anchorTarget } from "../../services/flowText";
import {
  patchDraftStepAtom,
  removeDraftStepAtom,
  setStepPromptAtom,
  openStepFileAtom,
  type StepStatus,
} from "../../stores/flowStore";

export type FlowNodeData = {
  index: number;
  label: string;
  summary?: string;
  tags?: string[];
  highlights?: string[];
  anchors?: string[];
  files: string[];
  isViewed: boolean;
  isSelected: boolean;
  isDimmed: boolean;
  change: "new" | "changed" | null;
  // Claude pointing at this step. Deliberately a ring rather than a border colour:
  // the border already says selected / draft / edited / changed, and a pointer has
  // to be legible stacked on any of them.
  isHighlighted?: boolean;
  // Where claude says it is right now, drawn in the step-number slot.
  status?: StepStatus | null;
  // Set on steps the user sketched: the card becomes editable and carries the
  // prompt for what the step should become.
  isDraft?: boolean;
  prompt?: string;
  // A draft is open somewhere on the canvas, so a selected existing step can take
  // a prompt too -- "change this one to do X".
  isDrafting?: boolean;
  [key: string]: unknown;
};

// Basenames only: a 220px card can't hold a path, and the sidebar already shows
// the full one. Enough of them to see the shape of the step, not all of them.
export const MAX_NODE_FILES = 4;
// The card's budget. Nothing is dropped from the step -- the sidebar shows the
// lot -- but a card that scrolls past these stops being scannable in the few
// seconds it gets, which is the only job it has.
export const MAX_NODE_TAGS = 3;
export const MAX_NODE_HIGHLIGHTS = 2;
export const MAX_NODE_ANCHORS = 2;

const CHANGE_COLOR = {
  new: "var(--theme-success)",
  changed: "var(--theme-warning)",
} as const;

function basename(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? p : p.slice(i + 1);
}

// Big enough to grab: these are the only way to draw a new connection.
const HANDLE_STYLE = {
  background: "var(--theme-border)",
  width: 9,
  height: 9,
  border: "none",
} as const;

// `nodrag` so a click-drag selects text instead of towing the node, `nowheel` so a
// scroll inside the box scrolls it rather than zooming the canvas.
const FIELD_CLASS = "nodrag nowheel w-full bg-transparent outline-none resize-none";
const fieldStyle = { color: "var(--theme-fg)" };

// Backspace and Delete are the canvas's delete keys while drafting; without this
// editing a word would remove the node out from under the cursor.
function stopKeys(commit: () => void) {
  return (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      commit();
      (e.target as HTMLElement).blur();
    }
  };
}

// The prompt box a selected existing step gets while a draft is open. Same
// commit-on-blur rule as a draft card, for the same reason.
function StepPrompt({ id, value }: { id: string; value: string }) {
  const setStepPrompt = useSetAtom(setStepPromptAtom);
  const [prompt, setPrompt] = useState(value);
  useEffect(() => setPrompt(value), [id]);
  const commit = () => setStepPrompt({ id, prompt });

  return (
    <textarea
      value={prompt}
      onChange={(e) => setPrompt(e.target.value)}
      onBlur={commit}
      onKeyDown={stopKeys(commit)}
      placeholder="Change this step to..."
      rows={2}
      className={`${FIELD_CLASS} text-[10px] leading-snug mt-2 pt-1.5 max-h-40 overflow-y-auto`}
      style={{ ...fieldStyle, borderTop: "1px dashed var(--theme-border)" }}
    />
  );
}

function DraftBody({ id, data }: { id: string; data: FlowNodeData }) {
  const patch = useSetAtom(patchDraftStepAtom);
  const remove = useSetAtom(removeDraftStepAtom);
  // ponytail: local state committed on blur, not per keystroke -- the canvas
  // relayouts whenever a node's data identity changes, so typing straight into
  // the store re-fits the viewport under the cursor. Lift to a structure-keyed
  // layout effect if a commit is ever seen to drop text.
  const [label, setLabel] = useState(data.label);
  const [prompt, setPrompt] = useState(data.prompt ?? "");

  useEffect(() => {
    setLabel(data.label);
    setPrompt(data.prompt ?? "");
  }, [id]);

  const commit = () => patch({ id, patch: { label, prompt } });
  const keys = stopKeys(commit);

  return (
    <>
      <div className="flex items-center gap-1.5">
        <span className="text-[9px] font-bold flex-shrink-0" style={{ color: "var(--theme-accent)" }}>
          ◆
        </span>
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={commit}
          onKeyDown={keys}
          placeholder="New step"
          className={`${FIELD_CLASS} text-xs font-medium leading-snug`}
          style={fieldStyle}
        />
        <button
          onClick={() => remove(id)}
          className="nodrag flex-shrink-0 cursor-pointer"
          style={{ color: "var(--theme-fg-faint)" }}
          title="Remove this step"
        >
          <X size={10} />
        </button>
      </div>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onBlur={commit}
        onKeyDown={keys}
        placeholder="What should this step do?"
        rows={3}
        className={`${FIELD_CLASS} text-[10px] leading-snug mt-1.5 max-h-40 overflow-y-auto`}
        style={fieldStyle}
      />
    </>
  );
}

// `nodrag` so pressing a name does not tow the card, and stopPropagation so it
// does not also count as clicking the step -- opening a file is not selecting one.
function FileList({ files }: { files: string[] }) {
  const openStepFile = useSetAtom(openStepFileAtom);

  return (
    <div className="flex flex-col" style={{ color: "var(--theme-fg-faint)" }}>
      {files.slice(0, MAX_NODE_FILES).map((file) => (
        <button
          key={file}
          onClick={(e) => {
            e.stopPropagation();
            void openStepFile({ file, background: e.metaKey || e.ctrlKey });
          }}
          className="nodrag text-[9px] truncate leading-tight text-left cursor-pointer hover:underline"
          title={`${file} \u2014 \u2318 click to open it behind this one`}
        >
          {basename(file)}
        </button>
      ))}
      {files.length > MAX_NODE_FILES && (
        <span className="text-[9px] leading-tight">+{files.length - MAX_NODE_FILES} more</span>
      )}
    </div>
  );
}

// Execution facts drawn as chips, because they are meant to be found by scanning
// rather than read: "CRON \u00b7 EVERY 6 MIN", "DB \u00b7 ATOMIC CLAIM", "GUARD".
function Tags({ tags }: { tags: string[] }) {
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {tags.slice(0, MAX_NODE_TAGS).map((tag) => (
        <span
          key={tag}
          className="px-1 py-px rounded text-[8px] font-bold uppercase tracking-wide truncate max-w-full"
          style={{
            background: "var(--theme-bg-hover)",
            color: "var(--theme-fg-muted)",
            border: "1px solid var(--theme-border)",
          }}
          title={tag}
        >
          {tag}
        </span>
      ))}
    </div>
  );
}

// The one or two things worth knowing that the summary does not already say. A
// highlight is a sentence, not a field, so there is no lead to draw apart -- only
// an inferred one is marked, and it is marked as a guess rather than a fact.
function Highlights({ highlights }: { highlights: string[] }) {
  return (
    <div className="flex flex-col gap-0.5 mt-1.5">
      {highlights.slice(0, MAX_NODE_HIGHLIGHTS).map((highlight) => {
        const [inferred, rest] = splitInferred(highlight);
        return (
          <div
            key={highlight}
            className="text-[10px] leading-snug flex gap-1"
            style={{ color: "var(--theme-fg-muted)" }}
          >
            <span className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
              \u203a
            </span>
            <span className={inferred ? "italic" : undefined}>
              {inferred && <span style={{ color: "var(--theme-fg-faint)" }}>Likely: </span>}
              {rest}
            </span>
          </div>
        );
      })}
      {highlights.length > MAX_NODE_HIGHLIGHTS && (
        <span className="text-[9px] leading-tight pl-3" style={{ color: "var(--theme-fg-faint)" }}>
          +{highlights.length - MAX_NODE_HIGHLIGHTS} more
        </span>
      )}
    </div>
  );
}

// Monospace, because every anchor is something you paste into a search box.
function Anchors({ anchors }: { anchors: string[] }) {
  const openStepFile = useSetAtom(openStepFileAtom);

  return (
    <div className="flex flex-col mt-1.5" style={{ color: "var(--theme-fg-muted)" }}>
      {anchors.slice(0, MAX_NODE_ANCHORS).map((anchor) => {
        const target = anchorTarget(anchor);
        if (!target)
          return (
            <span key={anchor} className="font-mono text-[9px] truncate leading-tight" title={anchor}>
              {anchor}
            </span>
          );
        return (
          <button
            key={anchor}
            onClick={(e) => {
              e.stopPropagation();
              void openStepFile({ file: target.file, line: target.line });
            }}
            className="nodrag font-mono text-[9px] truncate leading-tight text-left cursor-pointer hover:underline"
            title={`${anchor} \u2014 click to open at line ${target.line}`}
          >
            {anchor}
          </button>
        );
      })}
    </div>
  );
}

// The step-number slot, which claude's progress mark takes over when it has one.
// Status outranks viewed: what is happening now beats what you read earlier.
function StepGlyph({ d }: { d: FlowNodeData }) {
  if (d.status === "working")
    return (
      <Circle
        size={9}
        weight="fill"
        className="flex-shrink-0 self-center animate-pulse"
        style={{ color: "var(--theme-accent)" }}
      />
    );
  if (d.status === "done")
    return (
      <CheckCircle
        size={11}
        weight="fill"
        className="flex-shrink-0 self-center"
        style={{ color: "var(--theme-success)" }}
      />
    );
  if (d.isViewed)
    return (
      <Check size={10} weight="bold" className="flex-shrink-0 self-center" style={{ color: "var(--theme-fg-faint)" }} />
    );
  return (
    <span
      className="text-[9px] font-bold flex-shrink-0 tabular-nums"
      style={{ color: "var(--theme-accent)" }}
    >
      {d.index}
    </span>
  );
}

// Ordered the way the card is read: what the unit is, how it runs, what it does,
// then the way into the code and what it is made of.
function ReadBody({ d }: { d: FlowNodeData }) {
  return (
    <div className="flex flex-col">
      <div className="flex items-baseline gap-1.5">
        <StepGlyph d={d} />
        <span
          className="text-xs font-medium leading-snug"
          style={{ color: d.isViewed ? "var(--theme-fg-muted)" : "var(--theme-fg)" }}
        >
          {d.label}
        </span>
      </div>
      {!!d.tags?.length && <Tags tags={d.tags} />}
      {d.summary && (
        <div
          className="text-[10px] leading-snug mt-1"
          style={{ color: "var(--theme-fg-muted)" }}
        >
          {d.summary}
        </div>
      )}
      {!!d.highlights?.length && <Highlights highlights={d.highlights} />}
      {!!d.anchors?.length && <Anchors anchors={d.anchors} />}
      {/* Ruled off: the anchors above are where to start reading, the files below
          are what the step is made of, and the two are read differently. */}
      {d.files.length > 0 && (
        <div
          className="mt-1.5 pt-1.5"
          style={{ borderTop: "1px solid var(--theme-border)" }}
        >
          <FileList files={d.files} />
        </div>
      )}
    </div>
  );
}

function FlowNodeComponent({ id, data }: NodeProps) {
  const d = data as unknown as FlowNodeData;
  const edge = d.isSelected ? "var(--theme-accent)" : "var(--theme-border)";
  // An unwritten prompt is a hard block on Submit, not a warning, so it reads as one.
  const draftEdge = d.prompt?.trim() ? "var(--theme-accent)" : "var(--theme-error)";
  // A step claude drew that the user has written on. Dashed like a new card, since
  // both are asks rather than fact -- but amber, so pre-existing stays legible as
  // pre-existing. Holds regardless of selection: the mark-up is the durable state.
  const isEdited = !d.isDraft && !!d.prompt?.trim();
  const pending = d.isDraft || isEdited;

  return (
    <div
      data-hint-group="flow-card"
      style={{
        background: "var(--theme-bg-surface)",
        // All longhands: a `border` shorthand would wipe the change stripe on every
        // selection flip, since React only reapplies the properties that changed.
        borderStyle: pending ? "dashed" : "solid",
        borderWidth: d.change && !pending ? "1px 1px 1px 3px" : "1px",
        borderColor: d.isDraft
          ? draftEdge
          : isEdited
            ? "var(--theme-warning)"
            : d.change
              ? `${edge} ${edge} ${edge} ${CHANGE_COLOR[d.change]}`
              : edge,
        borderRadius: 6,
        padding: d.change && !pending ? "8px 10px 8px 8px" : "8px 10px",
        // A pointed-at step is never dimmed: claude filtering and then pointing at
        // something outside the filter is exactly how you ask "and look at this one".
        opacity: d.isDimmed && !d.isHighlighted ? 0.35 : 1,
        boxShadow: d.isHighlighted ? "0 0 0 2px var(--theme-info)" : undefined,
        width: 220,
        position: "relative",
        transition: "opacity 200ms ease, border-color 200ms ease, box-shadow 200ms ease",
        cursor: d.isDraft ? "default" : "pointer",
      }}
    >
      <Handle type="target" position={Position.Top} style={HANDLE_STYLE} />
      {d.isDraft ? (
        <DraftBody id={id} data={d} />
      ) : (
        <>
          <ReadBody d={d} />
          {d.isDrafting && (d.isSelected || isEdited) && (
            <StepPrompt id={id} value={d.prompt ?? ""} />
          )}
        </>
      )}
      {/* Every field on a draft card is nodrag, so say where the card can be towed from. */}
      {d.isDraft && (
        <DotsSixVertical
          size={11}
          className="absolute cursor-grab"
          style={{ bottom: 2, right: 3, color: "var(--theme-fg-faint)" }}
        />
      )}
      <Handle type="source" position={Position.Bottom} style={HANDLE_STYLE} />
    </div>
  );
}

export const FlowNode = memo(FlowNodeComponent);
