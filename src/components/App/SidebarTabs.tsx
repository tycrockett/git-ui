import React, { useEffect, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { FolderIcon, StackIcon, MagnifyingGlassIcon} from "@phosphor-icons/react";
import { sidebarModeAtom, cycleStepAtom, collapseTickAtom } from "../../stores/searchStore";
import { sidebarVisibleAtom } from "../../stores/editorStore";

type Mode = "files" | "workspaces" | "search";

const TABS: { mode: Mode; Icon: React.ComponentType<any>; label: string }[] = [
  { mode: "workspaces", Icon: StackIcon, label: "Workspaces" },
  { mode: "files", Icon: FolderIcon, label: "Directory" },
  { mode: "search", Icon: MagnifyingGlassIcon, label: "Search (⌘⇧F)" },
];

const CYCLE_STEPS = [0, 1, 2, 3];
// Explicit px, not Tailwind spacing: :root sets font-size 75%, so w-1/gap-1 are 3px
// not 4 and every rem-derived guess at the pitch lands the slider off its dot.
const DOT = 10;
const GAP = 3;

const CycleDots: React.FC<{ step: number; from: number; fading: boolean }> = ({
  step,
  from,
  fading,
}) => {
  // Mount on the step we came from, then move — remounting straight onto the new
  // step gives the transition nothing to run from and the first press looks dead.
  const [pos, setPos] = useState(from);
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setPos(step));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [step]);

  return (
    <span
      className={`flex-shrink-0 rounded-full px-1 py-0.5 transition-opacity duration-300 ${fading ? "opacity-0" : "opacity-100"}`}
      style={{ background: "var(--theme-bg-surface)" }}
    >
      <svg width="0" height="0" className="absolute">
        <filter id="cycle-goo" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="2" result="blur" />
          <feColorMatrix in="blur" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -12" />
        </filter>
      </svg>
      <span
        className="relative flex items-center"
        style={{ gap: GAP, height: DOT, filter: "url(#cycle-goo)" }}
      >
        {CYCLE_STEPS.map((i) => (
          <span
            key={i}
            className="rounded-full"
            style={{ width: DOT, height: DOT, background: "var(--theme-fg-faint)" }}
          />
        ))}
        <span
          className="absolute top-0 left-0 rounded-full"
          style={{
            width: DOT,
            height: DOT,
            background: "var(--theme-accent)",
            transform: `translateX(${pos * (DOT + GAP)}px)`,
            transition: "transform 300ms var(--ease-spring-soft)",
          }}
        />
      </span>
    </span>
  );
};

// The frameless window has no native title bar, so this bar doubles as the
// window drag handle ([-webkit-app-region:drag]); the buttons opt out.
export const SidebarTabs: React.FC = () => {
  const [mode, setMode] = useAtom(sidebarModeAtom);
  const setVisible = useSetAtom(sidebarVisibleAtom);

  const cycleStep = useAtomValue(cycleStepAtom);
  const collapseTick = useAtomValue(collapseTickAtom);
  const [cycleShown, setCycleShown] = useState(false);
  const [cycleFading, setCycleFading] = useState(false);
  const [cycleFrom, setCycleFrom] = useState(0);
  const lastStep = useRef(cycleStep);
  // Unmount trails the fade — it can't fade while gone.
  useEffect(() => {
    if (!collapseTick) return;
    setCycleFrom(lastStep.current);
    lastStep.current = cycleStep;
    setCycleShown(true);
    setCycleFading(false);
    const out = setTimeout(() => setCycleFading(true), 1000);
    const gone = setTimeout(() => setCycleShown(false), 1300);
    return () => {
      clearTimeout(out);
      clearTimeout(gone);
    };
  }, [collapseTick]);

  return (
    <div
      data-hint-group="sidebar-chrome"
      className="[-webkit-app-region:drag] flex items-center gap-1 px-2 py-1.5"
    >
      {TABS.map(({ mode: m, Icon, label }) => {
        const active = mode === m;
        return (
          <button
            key={m}
            onClick={() => {
              setMode(m);
              setVisible(true);
            }}
            title={label}
            className="[-webkit-app-region:no-drag] flex-shrink-0 flex items-center justify-center w-7 h-7 rounded-md cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
            style={{
              color: active ? "var(--theme-accent)" : "var(--theme-fg-muted)",
              background: active ? "var(--theme-bg-surface)" : "transparent",
            }}
          >
            <Icon size={16} weight={active ? "fill" : "regular"} />
          </button>
        );
      })}

      {cycleShown && <CycleDots step={cycleStep} from={cycleFrom} fading={cycleFading} />}

    </div>
  );
};
