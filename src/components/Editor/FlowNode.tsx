import { memo, useEffect, useState } from "react";
import { useSetAtom } from "jotai";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Check, X, DotsSixVertical, Circle, CheckCircle } from "@phosphor-icons/react";
import {
  splitInferred,
  anchorTarget,
  hiddenCount,
  MAX_NODE_TAGS,
  MAX_NODE_HIGHLIGHTS,
  MAX_NODE_ANCHORS,
  MAX_NODE_FILES,
} from "../../services/flowText";
import { Prose } from "./FlowProse";
import {
  patchDraftStepAtom,
  removeDraftStepAtom,
  setStepPromptAtom,
  openStepFileAtom,
  type StepStatus,
  type Phase,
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
  // How far the work has reached this step. Derived from status + wiring, never
  // stored: it only decides how the card is lit.
  phase?: Phase;
  // Set on steps the user sketched: the card becomes editable and carries the
  // prompt for what the step should become.
  isDraft?: boolean;
  prompt?: string;
  // A draft is open somewhere on the canvas, so a selected existing step can take
  // a prompt too -- "change this one to do X".
  isDrafting?: boolean;
  [key: string]: unknown;
};

// The card's budget lives in flowText, where the layout estimate and the checks
// can read it without pulling this component in.

// Every capped list ends in one of these, and clicking any of them opens the
// whole card. `nodrag` and stopPropagation so expanding is not also selecting the
// step or towing the card, the same bargain the file names make.
function MoreButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="nodrag text-[9px] leading-tight text-left cursor-pointer hover:underline"
      style={{ color: "var(--theme-fg-faint)" }}
    >
      {children}
    </button>
  );
}

// Capped while collapsed, whole while expanded. The card never shows `facts` at
// all -- that stays the sidebar's, expanded or not.
const shown = (list: string[], cap: number, expanded: boolean) =>
  expanded ? list : list.slice(0, cap);

type Expandable = { expanded: boolean; onExpand: () => void };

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
function FileList({ files, expanded, onExpand }: Expandable & { files: string[] }) {
  const openStepFile = useSetAtom(openStepFileAtom);

  return (
    <div className="flex flex-col" style={{ color: "var(--theme-fg-faint)" }}>
      {shown(files, MAX_NODE_FILES, expanded).map((file) => (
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
      {!expanded && files.length > MAX_NODE_FILES && (
        <MoreButton onClick={onExpand}>+{files.length - MAX_NODE_FILES} more</MoreButton>
      )}
    </div>
  );
}

// Execution facts drawn as chips, because they are meant to be found by scanning
// rather than read: "CRON \u00b7 EVERY 6 MIN", "DB \u00b7 ATOMIC CLAIM", "GUARD".
function Tags({ tags, expanded, onExpand }: Expandable & { tags: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1 mt-1">
      {shown(tags, MAX_NODE_TAGS, expanded).map((tag) => (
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
      {!expanded && tags.length > MAX_NODE_TAGS && (
        <MoreButton onClick={onExpand}>+{tags.length - MAX_NODE_TAGS}</MoreButton>
      )}
    </div>
  );
}

// The one or two things worth knowing that the summary does not already say. A
// highlight is a sentence, not a field, so there is no lead to draw apart -- only
// an inferred one is marked, and it is marked as a guess rather than a fact.
function Highlights({ highlights, expanded, onExpand }: Expandable & { highlights: string[] }) {
  return (
    <div className="flex flex-col gap-0.5 mt-1.5">
      {shown(highlights, MAX_NODE_HIGHLIGHTS, expanded).map((highlight) => {
        const [inferred, rest] = splitInferred(highlight);
        return (
          <div
            key={highlight}
            className="text-[10px] leading-snug flex gap-1"
            style={{ color: "var(--theme-fg-muted)" }}
          >
            <span className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
              ›
            </span>
            <span className={inferred ? "italic" : undefined}>
              {inferred && <span style={{ color: "var(--theme-fg-faint)" }}>Likely: </span>}
              <Prose text={rest} />
            </span>
          </div>
        );
      })}
      {!expanded && highlights.length > MAX_NODE_HIGHLIGHTS && (
        <div className="pl-3">
          <MoreButton onClick={onExpand}>+{highlights.length - MAX_NODE_HIGHLIGHTS} more</MoreButton>
        </div>
      )}
    </div>
  );
}

// Monospace, because every anchor is something you paste into a search box.
function Anchors({ anchors, expanded, onExpand }: Expandable & { anchors: string[] }) {
  const openStepFile = useSetAtom(openStepFileAtom);

  return (
    <div className="flex flex-col mt-1.5" style={{ color: "var(--theme-fg-muted)" }}>
      {shown(anchors, MAX_NODE_ANCHORS, expanded).map((anchor) => {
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
      {!expanded && anchors.length > MAX_NODE_ANCHORS && (
        <MoreButton onClick={onExpand}>+{anchors.length - MAX_NODE_ANCHORS} more</MoreButton>
      )}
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
function ReadBody({ d, expanded, onToggle }: { d: FlowNodeData; expanded: boolean; onToggle: () => void }) {
  const hidden = hiddenCount(d);
  const props = { expanded, onExpand: onToggle };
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
      {!!d.tags?.length && <Tags tags={d.tags} {...props} />}
      {d.summary && (
        <div
          className="text-[10px] leading-snug mt-1"
          style={{ color: "var(--theme-fg-muted)" }}
        >
          <Prose text={d.summary} />
        </div>
      )}
      {!!d.highlights?.length && <Highlights highlights={d.highlights} {...props} />}
      {!!d.anchors?.length && <Anchors anchors={d.anchors} {...props} />}
      {/* Ruled off: the anchors above are where to start reading, the files below
          are what the step is made of, and the two are read differently. */}
      {d.files.length > 0 && (
        <div
          className="mt-1.5 pt-1.5"
          style={{ borderTop: "1px solid var(--theme-border)" }}
        >
          <FileList files={d.files} {...props} />
        </div>
      )}
      {/* Only reachable from a "+N more", so it can only appear where something
          was actually capped -- but guarded anyway, since a card with nothing
          held back has nothing to collapse. */}
      {expanded && hidden > 0 && (
        <div className="mt-1.5">
          <MoreButton onClick={onToggle}>show less</MoreButton>
        </div>
      )}
    </div>
  );
}

function FlowNodeComponent({ id, data }: NodeProps) {
  const d = data as unknown as FlowNodeData;
  // Per card, not per selection: expanding one card must not move any other, and
  // this state is invisible to the layout, so none of them do. It resets on a
  // redraw because the card unmounts -- new content, fresh card.
  const [expanded, setExpanded] = useState(false);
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
      // Draft and edited cards are asks, not progress, so they stay out of the
      // phase lighting entirely.
      data-phase={pending ? undefined : (d.phase ?? "next")}
      data-selected={d.isSelected || undefined}
      // The layout does not re-run for an expanded card, so it grows over its
      // neighbours. FlowTab.css lifts this one above them; the shadow is what
      // makes that read as raised rather than as a broken card.
      className={expanded ? "flow-card flow-card-expanded" : "flow-card"}
      style={{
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
        padding: d.change && !pending ? "8px 10px 8px 8px" : "8px 10px",
        // A pointed-at step is never dimmed: claude filtering and then pointing at
        // something outside the filter is exactly how you ask "and look at this one".
        opacity: d.isDimmed && !d.isHighlighted ? 0.35 : 1,
        boxShadow:
          [
            d.isHighlighted && "0 0 0 2px var(--theme-info)",
            expanded && "0 6px 20px rgba(0, 0, 0, 0.35)",
          ]
            .filter(Boolean)
            .join(", ") || undefined,
        cursor: d.isDraft ? "default" : "pointer",
      }}
    >
      {!pending && d.phase === "working" && <div className="charge-sweep" />}
      <Handle type="target" position={Position.Top} style={HANDLE_STYLE} />
      {d.isDraft ? (
        <DraftBody id={id} data={d} />
      ) : (
        <>
          <ReadBody d={d} expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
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
