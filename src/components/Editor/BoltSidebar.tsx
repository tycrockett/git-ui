import { useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { ArrowBendUpRight, CaretDown, CaretRight, MapPin, PaperPlaneRight } from "@phosphor-icons/react";
import { Prose } from "./OntologyProse";
import { TYPE_ICONS } from "./boltIcons";
import { TYPE_FAMILY } from "../../services/ontology/visuals";
import { HEX_SLOTS, cost } from "../../services/world/capacity";
import { naming } from "../../services/world/naming";
import { TYPE_LABELS, type Component, type Container } from "../../services/ontology/types";
import {
  askAboutAtom,
  askModeAtom,
  cameraTargetAtom,
  childContainersAtom,
  componentsAtom,
  expandedAtom,
  highlightNoteAtom,
  hostTerminalAtom,
  ontologyAtom,
  openCodeRefAtom,
  relationshipsAtom,
  revealAtom,
  rootContainersAtom,
  flowAtom,
  selectNodeAtom,
  sitesAtom,
  selectedIdsAtom,
  selectedObjectsAtom,
  territoriesAtom,
  territoryOfAtom,
  toggleExpandedAtom,
  traceAtom,
  unassignedComponentsAtom,
  worldAtom,
} from "../../stores/ontologyStore";

const label = "text-[9px] uppercase tracking-wider";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="px-2 py-1.5" style={{ borderTop: "1px solid var(--theme-border-subtle)" }}>
      <div className={label} style={{ color: "var(--theme-fg-faint)" }}>
        {title}
      </div>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function Row({
  depth,
  name,
  chip,
  selected,
  icon,
  onClick,
  onToggle,
  open,
}: {
  depth: number;
  name: string;
  chip?: string;
  selected: boolean;
  icon?: React.ReactNode;
  onClick: () => void;
  onToggle?: () => void;
  open?: boolean;
}) {
  const Caret = open ? CaretDown : CaretRight;
  return (
    <div
      className="flex items-center gap-1 pr-1 py-[1px] cursor-pointer text-[11px]"
      style={{
        paddingLeft: 4 + depth * 10,
        background: selected ? "var(--theme-selection)" : undefined,
        color: selected ? "var(--theme-fg)" : "var(--theme-fg-muted)",
      }}
      onClick={onClick}
      data-hint-group="bolt-card"
    >
      {onToggle ? (
        <button
          className="flex-shrink-0 cursor-pointer"
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
        >
          <Caret size={10} weight="bold" />
        </button>
      ) : (
        <span className="w-[10px] flex-shrink-0" />
      )}
      {icon}
      <span className="truncate flex-1">{name}</span>
      {chip && <span className="bolt-chip">{chip}</span>}
    </div>
  );
}

function Tree() {
  const roots = useAtomValue(rootContainersAtom);
  const children = useAtomValue(childContainersAtom);
  const components = useAtomValue(componentsAtom);
  const unassigned = useAtomValue(unassignedComponentsAtom);
  const expanded = useAtomValue(expandedAtom);
  const selected = useAtomValue(selectedIdsAtom);
  const select = useSetAtom(selectNodeAtom);
  const toggle = useSetAtom(toggleExpandedAtom);
  const reveal = useSetAtom(revealAtom);

  const componentRow = (component: Component, depth: number) => {
    const Icon = TYPE_ICONS[component.type];
    return (
      <Row
        key={component.id}
        depth={depth}
        name={component.name}
        chip={component.state === "discovered" ? undefined : component.state}
        selected={selected.has(component.id)}
        icon={
          <Icon
            size={11}
            className="flex-shrink-0"
            data-family={TYPE_FAMILY[component.type]}
            style={{ color: "var(--bolt-ink)" }}
          />
        }
        onClick={() => {
          reveal(component.id);
          select({ id: component.id });
        }}
      />
    );
  };

  const containerRow = (container: Container, depth: number): React.ReactNode => {
    const open = expanded.includes(container.id);
    const kids = children.get(container.id) ?? [];
    return (
      <div key={container.id}>
        <Row
          depth={depth}
          name={container.name}
          chip={container.state === "discovered" ? undefined : container.state}
          selected={selected.has(container.id)}
          open={open}
          onToggle={() => toggle(container.id)}
          onClick={() => select({ id: container.id })}
        />
        {open && (
          <>
            {kids.map((child) => containerRow(child, depth + 1))}
            {container.componentIds
              .map((id) => components[id])
              .filter(Boolean)
              .map((component) => componentRow(component, depth + 1))}
          </>
        )}
      </div>
    );
  };

  if (!roots.length && !unassigned.length)
    return (
      <div className="px-2 py-2 text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
        Nothing modelled yet. Ask Claude to map an area of this repo.
      </div>
    );

  return (
    <div className="py-1">
      {roots.map((root) => containerRow(root, 0))}
      {unassigned.length > 0 && (
        <>
          <div className={`px-2 pt-2 ${label}`} style={{ color: "var(--theme-fg-faint)" }}>
            Unassigned
          </div>
          {unassigned.map((component) => componentRow(component, 0))}
        </>
      )}
    </div>
  );
}

function ContainerDetails({ container }: { container: Container }) {
  const components = useAtomValue(componentsAtom);
  const members = container.componentIds.map((id) => components[id]).filter(Boolean);
  return (
    <>
      {container.purpose && (
        <Section title="Purpose">
          <div className="text-[11px] leading-[15px]" style={{ color: "var(--theme-fg)" }}>
            <Prose text={container.purpose} />
          </div>
        </Section>
      )}
      {container.description && (
        <Section title="Description">
          <div className="text-[11px] leading-[15px]" style={{ color: "var(--theme-fg-muted)" }}>
            <Prose text={container.description} />
          </div>
        </Section>
      )}
      {container.reasoning && (
        <Section title="Clustered because">
          <div className="text-[11px] leading-[15px] italic" style={{ color: "var(--theme-fg-muted)" }}>
            <Prose text={container.reasoning} />
          </div>
        </Section>
      )}
      {container.ports.length > 0 && (
        <Section title="Boundary">
          <div className="flex flex-col gap-[2px]">
            {container.ports.map((port) => (
              <div key={port.id} className="flex items-center gap-1 text-[11px]">
                <span className="bolt-chip">{port.direction}</span>
                <span className="truncate" style={{ color: "var(--theme-fg-muted)" }}>
                  {port.name}
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}
      {members.length > 0 && (
        <Section title={`Holds ${members.length}`}>
          <div className="flex flex-col gap-[2px]">
            {members.map((component) => {
              const Icon = TYPE_ICONS[component.type];
              return (
                <div key={component.id} className="flex items-center gap-1 text-[11px]">
                  <Icon
                    size={11}
                    className="flex-shrink-0"
                    data-family={TYPE_FAMILY[component.type]}
                    style={{ color: "var(--bolt-ink)" }}
                  />
                  <span className="truncate" style={{ color: "var(--theme-fg-muted)" }}>
                    {component.name}
                  </span>
                  <span className="bolt-chip">{TYPE_LABELS[component.type]}</span>
                </div>
              );
            })}
          </div>
        </Section>
      )}
    </>
  );
}

function ComponentDetails({ component }: { component: Component }) {
  const relationships = useAtomValue(relationshipsAtom);
  const components = useAtomValue(componentsAtom);
  const world = useAtomValue(worldAtom);
  const places = useAtomValue(territoriesAtom);
  const standsIn = useAtomValue(territoryOfAtom);
  const sites = useAtomValue(sitesAtom);
  const flows = useAtomValue(flowAtom);
  const select = useSetAtom(selectNodeAtom);
  const setTrace = useSetAtom(traceAtom);
  const setCamera = useSetAtom(cameraTargetAtom);
  const at = world.placements[component.id];
  const territory = places.get(standsIn.get(component.id) ?? "");
  const names = naming(component);
  const nested = Object.values(components).filter((c) => c.parentId === component.id);
  const openRef = useSetAtom(openCodeRefAtom);
  const wired = Object.values(relationships).filter(
    (r) => r.source === component.id || r.target === component.id,
  );
  const metadata = Object.entries(component.metadata);
  const site = sites.of.get(component.id);
  const flow = flows.get(component.id);
  const anchor = site ? components[site.anchorId] : undefined;
  const notDrawn = sites.unplaced.get(component.id);

  return (
    <>
      {/* The map shows the readable name; this is where the exact identity lives. */}
      <Section title="Identity">
        <div className="flex flex-col gap-[2px]">
          <div className="text-[12px] font-semibold leading-[16px]" style={{ color: "var(--theme-fg)" }}>
            {names.display}
          </div>
          {names.technical && (
            <div className="font-mono text-[10px]" style={{ color: "var(--theme-fg-muted)" }}>
              {names.technical}
            </div>
          )}
          {names.canonical !== names.display && (
            <div className="font-mono text-[10px] break-all" style={{ color: "var(--theme-fg-faint)" }}>
              {names.canonical}
            </div>
          )}
          <span className="bolt-chip mt-[2px] self-start" data-family={TYPE_FAMILY[component.type]}>
            {TYPE_LABELS[component.type]}
          </span>
        </div>
      </Section>
      {/* Why this runs and where its result goes. An unanswered question here is a
          relationship the model is missing, not something the map is hiding. */}
      {flow?.question && (
        <Section title="Flow">
          <div className="text-[11px]" style={{ color: "var(--theme-fg-muted)" }}>
            {flow.question}
          </div>
        </Section>
      )}
      {/* A region says which area of the system this is. A site says what this particular
          place is about, and why this object is one of the things in it. */}
      {(site || notDrawn) && (
        <Section title="Site">
          {site && anchor && (
            <div className="flex flex-col gap-[3px] text-[11px]">
              <button
                data-hint-group="bolt-card"
                className="flex items-center gap-1 text-left cursor-pointer hover:underline"
                style={{ color: "var(--theme-fg)" }}
                onClick={() => {
                  select({ id: site.anchorId });
                  setCamera({ id: site.anchorId, at: Date.now() });
                }}
              >
                {naming(anchor).display}
                <span className="bolt-chip" data-family={TYPE_FAMILY[anchor.type]}>
                  {site.role === "anchor" ? "anchor" : "satellite"}
                </span>
              </button>
              <div style={{ color: "var(--theme-fg-muted)" }}>{site.reason.summary}</div>
              <div className="text-[10px]" style={{ color: "var(--theme-fg-faint)" }}>
                {site.source === "manual"
                  ? "Placed by you"
                  : site.source === "ai"
                    ? "Named by Claude"
                    : "Derived automatically"}
              </div>
            </div>
          )}
          {notDrawn && (
            <div className="text-[11px]" style={{ color: "var(--theme-fg-muted)" }}>
              Not on the map. {notDrawn}.
            </div>
          )}
        </Section>
      )}
      {/* The map is spatial, so the panel says exactly where: which land, which parcel. */}
      {(territory || at) && (
        <Section title="Where">
          <div className="flex flex-col gap-[3px] text-[11px]">
            {territory && (
              <button
                data-hint-group="bolt-card"
                className="flex items-center gap-1 text-left cursor-pointer hover:underline"
                style={{ color: "var(--theme-fg)" }}
                onClick={() => setCamera({ id: component.id, at: Date.now() })}
                title="Go there"
              >
                <MapPin size={11} style={{ color: "var(--theme-fg-faint)" }} />
                {territory.name}
              </button>
            )}
            {at && (
              <span className="font-mono text-[10px]" style={{ color: "var(--theme-fg-faint)" }}>
                hex {at.q},{at.r} · slot {at.slot} · {cost(component.type)} of {HEX_SLOTS} units
              </span>
            )}
            <div className="flex gap-1 mt-1">
              <button
                data-hint-group="bolt-card"
                className="bolt-chip cursor-pointer"
                onClick={() => setTrace({ rootId: component.id, depth: 1 })}
                title="Follow what this reaches, one hop at a time"
              >
                trace
              </button>
              <button
                data-hint-group="bolt-card"
                className="bolt-chip cursor-pointer"
                onClick={() => setCamera({ id: component.id, at: Date.now() })}
                title="Put the camera on it"
              >
                go there
              </button>
            </div>
          </div>
        </Section>
      )}
      {component.description && (
        <Section title="Description">
          <div className="text-[11px] leading-[15px]" style={{ color: "var(--theme-fg)" }}>
            <Prose text={component.description} />
          </div>
        </Section>
      )}
      {component.codeReferences.length > 0 && (
        <Section title="Code">
          <div className="flex flex-col gap-[2px]">
            {component.codeReferences.map((ref, i) => (
              <button
                key={`${ref.path}:${ref.line ?? ""}:${i}`}
                data-hint-group="bolt-card"
                onClick={() => openRef({ ref })}
                className="font-mono text-[10px] text-left truncate cursor-pointer hover:underline"
                style={{ color: "var(--theme-fg-muted)" }}
              >
                {ref.path}
                {ref.line ? `:${ref.line}` : ""}
                {ref.symbol ? ` · ${ref.symbol}` : ""}
              </button>
            ))}
          </div>
        </Section>
      )}
      {wired.filter((r) => r.source === component.id).length > 0 && (
        <Section title="Reaches">
          <div className="flex flex-col gap-[2px]">
            {wired
              .filter((r) => r.source === component.id)
              .map((r) => (
                <button
                  key={r.id}
                  data-hint-group="bolt-card"
                  className="flex items-center gap-1 text-[11px] text-left cursor-pointer"
                  onClick={() => setCamera({ id: r.target, at: Date.now() })}
                >
                  <span className="bolt-chip">{r.type}</span>
                  <span className="truncate" style={{ color: "var(--theme-fg-muted)" }}>
                    → {(components[r.target] ?? { name: r.target }).name}
                  </span>
                </button>
              ))}
          </div>
        </Section>
      )}
      {wired.filter((r) => r.target === component.id).length > 0 && (
        <Section title="Reached by">
          <div className="flex flex-col gap-[2px]">
            {wired
              .filter((r) => r.target === component.id)
              .map((r) => (
                <button
                  key={r.id}
                  data-hint-group="bolt-card"
                  className="flex items-center gap-1 text-[11px] text-left cursor-pointer"
                  onClick={() => setCamera({ id: r.source, at: Date.now() })}
                >
                  <span className="bolt-chip">{r.type}</span>
                  <span className="truncate" style={{ color: "var(--theme-fg-muted)" }}>
                    ← {(components[r.source] ?? { name: r.source }).name}
                  </span>
                </button>
              ))}
          </div>
        </Section>
      )}
      {nested.length > 0 && (
        <Section title="Parts">
          <div className="flex flex-col gap-[2px]">
            {nested.map((child) => (
              <div key={child.id} className="flex items-center gap-1 text-[11px]">
                <span className="bolt-chip">{TYPE_LABELS[child.type]}</span>
                <span className="truncate" style={{ color: "var(--theme-fg-muted)" }}>
                  {child.name}
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}
      {metadata.length > 0 && (
        <Section title="Metadata">
          <div className="flex flex-col gap-[2px] font-mono text-[10px]" style={{ color: "var(--theme-fg-muted)" }}>
            {metadata.map(([key, value]) => (
              <div key={key} className="truncate">
                {key} = {value}
              </div>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

function AskPanel() {
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useAtom(askModeAtom);
  const picked = useAtomValue(selectedObjectsAtom);
  const host = useAtomValue(hostTerminalAtom);
  const ask = useSetAtom(askAboutAtom);
  const [sending, setSending] = useState(false);

  const ids = picked.map((p) => (p.kind === "container" ? p.container.id : p.component.id));
  const blocked = !host
    ? "No Claude session in this repo is running in a Bolt terminal."
    : !question.trim()
      ? null
      : null;

  const send = async () => {
    if (!question.trim() || !host) return;
    setSending(true);
    const sent = await ask({ ids, question, mode });
    setSending(false);
    if (sent) setQuestion("");
  };

  return (
    <div className="px-2 py-1.5" style={{ borderTop: "1px solid var(--theme-border-subtle)" }}>
      <div className="flex items-center justify-between">
        <div className={label} style={{ color: "var(--theme-fg-faint)" }}>
          {ids.length ? `Ask about ${ids.length}` : "Ask"}
        </div>
        <button
          data-hint-group="bolt"
          onClick={() => setMode(mode === "same" ? "fork" : "same")}
          className="bolt-chip cursor-pointer"
          title={
            mode === "same"
              ? "Answers in the session that holds the model"
              : "Answers in a forked session, so the running one is not derailed"
          }
        >
          {mode === "same" ? "same session" : "fork"}
        </button>
      </div>
      <textarea
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
        }}
        rows={2}
        placeholder="What do you want to know?"
        className="w-full mt-1 px-1.5 py-1 text-[11px] resize-none outline-none rounded"
        style={{
          background: "var(--theme-bg-input)",
          color: "var(--theme-fg)",
          border: "1px solid var(--theme-border)",
        }}
      />
      <div className="flex items-center justify-between mt-1">
        <span className="text-[9px]" style={{ color: "var(--theme-fg-faint)" }}>
          {blocked ?? "⌘↵ to send"}
        </span>
        <button
          data-hint-group="bolt"
          disabled={!question.trim() || !host || sending}
          onClick={() => void send()}
          className="flex items-center gap-1 px-1.5 py-[2px] text-[10px] rounded cursor-pointer disabled:opacity-40 disabled:cursor-default"
          style={{ background: "var(--theme-bg-hover)", color: "var(--theme-fg)" }}
        >
          {mode === "same" ? <PaperPlaneRight size={10} /> : <ArrowBendUpRight size={10} />}
          Send
        </button>
      </div>
    </div>
  );
}

export function BoltSidebar() {
  const picked = useAtomValue(selectedObjectsAtom);
  const note = useAtomValue(highlightNoteAtom);
  const record = useAtomValue(ontologyAtom);

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden" style={{ background: "var(--theme-bg-surface)" }}>
      {note && (
        <div
          className="px-2 py-1.5 text-[11px] leading-[15px]"
          style={{ color: "var(--theme-fg)", background: "color-mix(in srgb, var(--theme-info) 12%, transparent)" }}
        >
          <Prose text={note} />
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <Tree />
        {picked.length === 0 && record && (
          <div className="px-2 py-2 text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
            Select a responsibility to read what it owns.
          </div>
        )}
        {picked.map((item) => (
          <div key={item.kind === "container" ? item.container.id : item.component.id}>
            <div
              className="px-2 pt-2 pb-1 text-[12px] font-semibold"
              style={{ color: "var(--theme-fg)", borderTop: "1px solid var(--theme-border)" }}
            >
              {item.kind === "container" ? item.container.name : item.component.name}
              <span className="bolt-chip ml-1">
                {item.kind === "container" ? "container" : TYPE_LABELS[item.component.type]}
              </span>
              <span className="bolt-chip ml-1">
                {item.kind === "container" ? item.container.state : item.component.state}
              </span>
            </div>
            {item.kind === "container" ? (
              <ContainerDetails container={item.container} />
            ) : (
              <ComponentDetails component={item.component} />
            )}
          </div>
        ))}
      </div>
      <AskPanel />
    </div>
  );
}
