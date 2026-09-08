import { useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { MagnifyingGlass, MinusCircle, PlusCircle, X } from "@phosphor-icons/react";
import "./WorldMap.css";
import "./BoltTab.css";
import { BoltSidebar } from "./BoltSidebar";
import { WorldMap } from "./WorldMap";
import { FAMILIES, type Family } from "../../services/ontology/visuals";
import { LIFECYCLE_STATES, ONTOLOGY_TYPES, TYPE_LABELS, type OntologyType } from "../../services/ontology/types";
import { LAND_TYPES } from "../../services/world/capacity";
import {
  activeSessionAtom,
  cameraTargetAtom,
  draftAtom,
  journeyModeAtom,
  hiddenFamiliesAtom,
  isEmptyAtom,
  liveSessionsAtom,
  ontologyDirectoryAtom,
  ontologyErrorAtom,
  persistWorldAtom,
  reachAtom,
  refreshChangedFilesAtom,
  searchIndexAtom,
  searchQueryAtom,
  selectNodeAtom,
  selectedIdsAtom,
  sessionFilterAtom,
  stateFilterAtom,
  traceAtom,
  worldAtom,
} from "../../stores/ontologyStore";
import { ontologyAtom } from "../../stores/ontologyStore";

const CARET = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
const SESSION_POLL_MS = 4000;

// What each family is called in the toolbar. Turning one off hides its structures and
// nothing else: coordinates, ownership and capacity are untouched.
const FAMILY_LABEL: Record<Family, string> = {
  compute: "code",
  data: "data",
  ingress: "apis",
  automation: "jobs",
  policy: "rules",
  messaging: "events",
  external: "external",
  ui: "ui",
  concept: "concepts",
};

// The CLI shows whatever its ide socket last reported as the selection, which is the
// only way to put the picked structure in its prompt footer. Slashes read as a path there.
function selectionLabel(names: string[]): string | undefined {
  if (!names.length) return undefined;
  const shown = names.slice(0, 3).join(", ").replace(/\//g, "-");
  return `bolt: ${shown}${names.length > 3 ? ` +${names.length - 3}` : ""}`;
}

export function BoltTab({ visible }: { visible: boolean; groupActive: boolean }) {
  return (
    <div className="absolute inset-0" style={{ display: visible ? "block" : "none" }}>
      <BoltTabInner />
    </div>
  );
}

function BoltTabInner() {
  const record = useAtomValue(ontologyAtom);
  const world = useAtomValue(worldAtom);
  const directory = useAtomValue(ontologyDirectoryAtom);
  const isEmpty = useAtomValue(isEmptyAtom);
  const error = useAtomValue(ontologyErrorAtom);
  const selectedIds = useAtomValue(selectedIdsAtom);
  const activeSession = useAtomValue(activeSessionAtom);
  const searchIndex = useAtomValue(searchIndexAtom);
  const [query, setQuery] = useAtom(searchQueryAtom);
  const [stateFilter, setStateFilter] = useAtom(stateFilterAtom);
  const [sessionFilter, setSessionFilter] = useAtom(sessionFilterAtom);
  const [hiddenFamilies, setHiddenFamilies] = useAtom(hiddenFamiliesAtom);
  const [trace, setTrace] = useAtom(traceAtom);
  const setLiveSessions = useSetAtom(liveSessionsAtom);
  const refreshChanged = useSetAtom(refreshChangedFilesAtom);
  const persistWorld = useSetAtom(persistWorldAtom);
  const selectNode = useSetAtom(selectNodeAtom);
  const setCameraTarget = useSetAtom(cameraTargetAtom);
  const [journeyMode, setJourneyMode] = useAtom(journeyModeAtom);
  const [reach, setReach] = useAtom(reachAtom);
  const searchRef = useRef<HTMLInputElement>(null);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [drafting, setDrafting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [kind, setKind] = useState<OntologyType>("api_endpoint");
  const [naming, setNaming] = useState("");
  const [draft, setDraft] = useAtom(draftAtom);

  // Claude's own process listing is the only way to know which session is in this
  // repo, and it is the source of write attribution. Polled here rather than in the
  // tool path, where a disk read would eat the caller's timeout.
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const sessions = await window.claude.sessions("");
        if (alive) setLiveSessions(sessions);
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
  }, [setLiveSessions]);

  useEffect(() => {
    if (directory) void refreshChanged();
  }, [directory, refreshChanged]);

  // Ground the allocator handed out this tick has to outlive the tick.
  useEffect(() => {
    if (Object.keys(world.placements).length) persistWorld();
  }, [world, persistWorld]);

  // A new pick is a new question, asked at one hop. Depth is something the user reaches
  // for; it never carries over from the last thing they looked at.
  useEffect(() => {
    setReach({ up: 1, down: 1 });
  }, [selectedIds, setReach]);

  useEffect(() => {
    const names = [...selectedIds]
      .map((id) => record?.containers[id]?.name ?? record?.components[id]?.name)
      .filter((n): n is string => !!n);
    void window.mcp.selection({ filePath: selectionLabel(names), selection: CARET });
  }, [selectedIds, record]);

  // A stale "bolt: Carrier Submission" would sit in the CLI's footer for the rest of
  // the session if this were not cleared.
  useEffect(() => () => void window.mcp.selection({ selection: CARET }), []);

  const claimed = useMemo(() => Object.keys(world.owners).length, [world]);

  const toggleState = (state: string) => {
    const next = new Set(stateFilter);
    if (next.has(state as never)) next.delete(state as never);
    else next.add(state as never);
    setStateFilter(next);
  };

  const toggleFamily = (family: Family) => {
    const next = new Set(hiddenFamilies);
    if (next.has(family)) next.delete(family);
    else next.add(family);
    setHiddenFamilies(next);
  };

  // Searching is travelling: the object never moves, the camera goes to it.
  const travel = () => {
    const hit = searchIndex?.search(query.trim())[0]?.item.id;
    if (!hit) return;
    selectNode({ id: hit });
    setCameraTarget({ id: hit, at: Date.now() });
  };

  return (
    <div className="bolt-world flex h-full w-full min-h-0" style={{ background: "var(--theme-bg)" }}>
      <div className="flex flex-col flex-1 min-w-0">
        <div
          className="flex items-center gap-1 px-2 py-1 flex-shrink-0 overflow-x-auto"
          style={{ borderBottom: "1px solid var(--theme-border)", background: "var(--theme-bg-surface)" }}
        >
          <div className="flex items-center gap-1 flex-1 min-w-[140px]">
            <MagnifyingGlass size={12} style={{ color: "var(--theme-fg-faint)" }} />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") travel();
              }}
              placeholder="Go to a place, a structure, a file"
              data-hint-group="bolt"
              className="flex-1 min-w-0 bg-transparent outline-none text-[11px]"
              style={{ color: "var(--theme-fg)" }}
            />
          </div>

          {FAMILIES.map((family) => (
            <button
              key={family}
              data-hint-group="bolt"
              onClick={() => toggleFamily(family)}
              className="bolt-chip cursor-pointer"
              data-family={family}
              style={
                hiddenFamilies.has(family)
                  ? { opacity: 0.35, textDecoration: "line-through" }
                  : { color: "var(--bolt-ink)" }
              }
              title={`Show or hide ${FAMILY_LABEL[family]}`}
            >
              {FAMILY_LABEL[family]}
            </button>
          ))}

          <span className="w-px h-3 flex-shrink-0" style={{ background: "var(--theme-border)" }} />

          {LIFECYCLE_STATES.map((state) => (
            <button
              key={state}
              data-hint-group="bolt"
              onClick={() => toggleState(state)}
              className="bolt-chip cursor-pointer"
              style={
                stateFilter.has(state)
                  ? { background: "var(--theme-accent)", color: "var(--theme-bg)" }
                  : undefined
              }
              title={`Show only ${state}`}
            >
              {state}
            </button>
          ))}
          {activeSession && (
            <button
              data-hint-group="bolt"
              onClick={() => setSessionFilter(sessionFilter ? null : activeSession.sessionId)}
              className="bolt-chip cursor-pointer"
              style={
                sessionFilter ? { background: "var(--theme-accent)", color: "var(--theme-bg)" } : undefined
              }
              title="Only what this session wrote"
            >
              this session
            </button>
          )}
          <button
            data-hint-group="bolt"
            onClick={() => setJourneyMode((on) => !on)}
            className="bolt-chip cursor-pointer"
            style={
              journeyMode ? { background: "var(--theme-accent)", color: "var(--theme-bg)" } : undefined
            }
            title="Follow the work from where it enters to where it ends"
          >
            journey
          </button>
          <span className="bolt-chip flex-shrink-0" title="Parcels of land claimed">
            {claimed} hexes
          </span>
          <button
            data-hint-group="bolt"
            onClick={() => {
              setDrafting((on) => !on);
              setDraft(null);
            }}
            className="bolt-chip cursor-pointer"
            style={draft ? { background: "var(--theme-accent)", color: "var(--theme-bg)" } : undefined}
            title="Propose a new piece of architecture"
          >
            draft
          </button>
          {!isEmpty && (
            <button
              data-hint-group="bolt"
              onClick={async () => {
                if (!record) return;
                await navigator.clipboard.writeText(JSON.stringify(record, null, 2));
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="bolt-chip cursor-pointer"
              style={copied ? { background: "var(--theme-accent)", color: "var(--theme-bg)" } : undefined}
              title="Copy this repo's model as JSON, exactly as bolt.json stores it"
            >
              {copied ? "copied" : "copy json"}
            </button>
          )}
          <button
            data-hint-group="bolt"
            onClick={() => setSidebarVisible((v) => !v)}
            className="bolt-chip cursor-pointer"
            title="Toggle the panel"
          >
            panel
          </button>
        </div>

        {drafting && (
          <div
            className="flex items-center gap-2 px-2 py-1 flex-shrink-0 text-[11px]"
            style={{
              borderBottom: "1px solid var(--theme-border)",
              background: "color-mix(in srgb, var(--theme-accent) 7%, transparent)",
            }}
          >
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as OntologyType);
                setDraft(null);
              }}
              className="bolt-chip cursor-pointer"
              title="What kind of thing this is"
            >
              {ONTOLOGY_TYPES.filter((type) => !LAND_TYPES.has(type)).map((type) => (
                <option key={type} value={type}>
                  {TYPE_LABELS[type]}
                </option>
              ))}
            </select>
            <input
              value={naming}
              onChange={(e) => {
                setNaming(e.target.value);
                setDraft(null);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !naming.trim()) return;
                setDraft({ type: kind, name: naming.trim() });
              }}
              placeholder="name it, then press enter"
              className="bolt-chip flex-1 min-w-0"
              style={{ cursor: "text" }}
            />
            <span className="opacity-60 flex-shrink-0">
              {draft ? "click the parcel it belongs on" : "enter to arm"}
            </span>
            <button
              onClick={() => {
                setDrafting(false);
                setDraft(null);
              }}
              className="bolt-chip cursor-pointer"
              title="Stop drafting"
            >
              <X size={11} />
            </button>
          </div>
        )}

        {!trace && selectedIds.size > 0 && (
          <div
            className="flex items-center gap-2 px-2 py-1 flex-shrink-0 text-[11px]"
            style={{
              borderBottom: "1px solid var(--theme-border)",
              background: "color-mix(in srgb, var(--theme-accent) 7%, transparent)",
              color: "var(--theme-fg-muted)",
            }}
          >
            <span style={{ color: "var(--theme-accent)" }}>Flow</span>
            <span>
              {reach.up} up · {reach.down} down
            </span>
            <button
              data-hint-group="bolt"
              className="bolt-chip cursor-pointer"
              title="One more hop of what feeds this"
              onClick={() => setReach((at) => ({ ...at, up: Math.min(5, at.up + 1) }))}
            >
              + upstream
            </button>
            <button
              data-hint-group="bolt"
              className="bolt-chip cursor-pointer"
              title="One more hop of what this feeds"
              onClick={() => setReach((at) => ({ ...at, down: Math.min(5, at.down + 1) }))}
            >
              + downstream
            </button>
            {(reach.up > 1 || reach.down > 1) && (
              <button
                data-hint-group="bolt"
                className="bolt-chip cursor-pointer"
                title="Back to the immediate flow"
                onClick={() => setReach({ up: 1, down: 1 })}
              >
                one hop
              </button>
            )}
            <button
              data-hint-group="bolt"
              className="bolt-chip cursor-pointer ml-auto"
              title="Where this ultimately comes from and where it ultimately goes"
              onClick={() => {
                const root = [...selectedIds][0];
                if (root) setTrace({ rootId: root, depth: 2 });
              }}
            >
              trace flow
            </button>
          </div>
        )}

      {trace && (
          <div
            className="flex items-center gap-2 px-2 py-1 flex-shrink-0 text-[11px]"
            style={{
              borderBottom: "1px solid var(--theme-border)",
              background: "color-mix(in srgb, var(--theme-accent) 10%, transparent)",
              color: "var(--theme-fg)",
            }}
          >
            <span style={{ color: "var(--theme-accent)" }}>Trace</span>
            <span className="truncate">{record?.components[trace.rootId]?.name ?? trace.rootId}</span>
            <span style={{ color: "var(--theme-fg-muted)" }}>{trace.depth} hop{trace.depth > 1 ? "s" : ""}</span>
            <button
              data-hint-group="bolt"
              className="cursor-pointer"
              title="One hop back"
              onClick={() => setTrace({ ...trace, depth: Math.max(1, trace.depth - 1) })}
            >
              <MinusCircle size={13} />
            </button>
            <button
              data-hint-group="bolt"
              className="cursor-pointer"
              title="One hop further"
              onClick={() => setTrace({ ...trace, depth: Math.min(6, trace.depth + 1) })}
            >
              <PlusCircle size={13} />
            </button>
            <button
              data-hint-group="bolt"
              className="cursor-pointer ml-auto"
              title="Leave trace"
              onClick={() => setTrace(null)}
            >
              <X size={12} />
            </button>
          </div>
        )}

        {error && (
          <div
            className="px-2 py-1 text-[11px] flex-shrink-0"
            style={{ color: "var(--theme-error)", background: "color-mix(in srgb, var(--theme-error) 12%, transparent)" }}
          >
            {error}
          </div>
        )}

        <div className="relative flex-1 min-h-0">
          {isEmpty ? (
            <div className="absolute inset-0 flex items-center justify-center px-8">
              <div className="max-w-md text-center text-[12px] leading-[18px]" style={{ color: "var(--theme-fg-muted)" }}>
                No land settled for this repo yet.
                <div className="mt-2 text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
                  Ask Claude to map an area of it: the responsibilities it is made of, what each
                  one holds, and how they interact. Plans settle here too, reserving ground before
                  the code that fills it exists.
                </div>
              </div>
            </div>
          ) : (
            <WorldMap />
          )}
        </div>
      </div>

      {sidebarVisible && (
        <div
          className="flex-shrink-0 h-full min-h-0"
          style={{ width: 280, borderLeft: "1px solid var(--theme-border)" }}
        >
          <BoltSidebar />
        </div>
      )}
    </div>
  );
}
