import { useState, useMemo, useEffect } from "react";
import { useAtom } from "jotai";
import { useSetAtom } from "jotai";
import { settingsAtom } from "../../stores/directoryStore";
import { themeAtom } from "../../stores/themeStore";
import { openFileAtom } from "../../stores/editorStore";
import { THEME_REGISTRY } from "../../services/monaco/monacoSetup";
import { DEFAULT_KEYBINDINGS } from "../../services/keybindings/keybindings";
import { AiProvidersSection } from "./AiProvidersSection";

type SettingDef = {
  id: string;
  label: string;
  description: string;
  category: string;
  type: "boolean" | "number" | "string";
  default: any;
  min?: number;
  max?: number;
};

const SETTINGS_SCHEMA: SettingDef[] = [
  { id: "formatOnSave", label: "Format on Save", description: "Automatically format files with Prettier when saving", category: "Editor", type: "boolean", default: true },
  { id: "minimap", label: "Minimap", description: "Show the minimap overview in the editor", category: "Editor", type: "boolean", default: false },
  { id: "openInNewColumn", label: "Open in New Column", description: "Open new files, terminals and panels in a new column instead of the active one", category: "Editor", type: "boolean", default: false },
  { id: "defaultWidth", label: "Terminal Split Width", description: "Default width in pixels for terminal columns when split. 0 = equal split.", category: "Editor", type: "number", min: 0, max: 4000, default: 0 },
  { id: "verbose", label: "Verbose Mode", description: "Show detailed git command output in results", category: "Git", type: "boolean", default: false },
  { id: "arcadeMode", label: "Arcade Mode", description: "Louder motion — bigger overshoot, harder shakes, glows and sweeps", category: "Editor", type: "boolean", default: false },
];

function SettingRow({ def, value, onChange }: { def: SettingDef; value: any; onChange: (v: any) => void }) {
  if (def.type === "boolean") {
    const checked = value !== undefined ? !!value : !!def.default;
    return (
      <div className="flex items-center justify-between max-w-md py-2">
        <div>
          <div className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>{def.label}</div>
          <div className="text-xs mt-0.5" style={{ color: "var(--theme-fg-faint)" }}>{def.description}</div>
        </div>
        <button
          onClick={() => onChange(!checked)}
          className="flex-shrink-0 cursor-pointer"
          style={{
            position: "relative",
            width: 32,
            height: 18,
            borderRadius: 9,
            background: checked ? "var(--theme-accent)" : "var(--theme-bg-lighter)",
            border: "1px solid var(--theme-border)",
            padding: 0,
            transition: "background 0.2s",
          }}
        >
          <span
            style={{
              position: "absolute",
              top: 2,
              left: checked ? 15 : 2,
              width: 12,
              height: 12,
              borderRadius: "50%",
              background: "var(--theme-fg)",
              transition: "left 0.2s",
            }}
          />
        </button>
      </div>
    );
  }

  if (def.type === "number") {
    const numVal = value !== undefined ? Number(value) : def.default;
    return (
      <div className="flex items-center justify-between max-w-md py-2">
        <div>
          <div className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>{def.label}</div>
          <div className="text-xs mt-0.5" style={{ color: "var(--theme-fg-faint)" }}>{def.description}</div>
        </div>
        <input
          type="number"
          value={numVal}
          min={def.min}
          max={def.max}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-16 rounded px-2 py-1 text-xs outline-none text-right"
          style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
        />
      </div>
    );
  }

  if (def.type === "string") {
    const strVal = value !== undefined ? String(value) : def.default;
    return (
      <div className="max-w-md py-2">
        <div className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>{def.label}</div>
        <div className="text-xs mt-0.5" style={{ color: "var(--theme-fg-faint)" }}>{def.description}</div>
        <input
          type="text"
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded px-2 py-1 text-xs outline-none mt-2"
          style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
        />
      </div>
    );
  }

  return null;
}

const STATUS_COLOR: Record<string, string> = {
  granted: "var(--theme-success)",
  denied: "var(--theme-error)",
  restricted: "var(--theme-error)",
  unknown: "var(--theme-warning)",
  "not-determined": "var(--theme-warning)",
  unchecked: "var(--theme-fg-faint)",
};

const STATUS_LABEL: Record<string, string> = {
  granted: "Granted",
  denied: "Denied",
  restricted: "Restricted",
  unknown: "Unknown",
  "not-determined": "Not asked",
  unchecked: "Not checked",
};

// Live OS state, so it stays in component state and is re-read on every mount —
// never in settingsAtom. "Not checked" rows can only be resolved by probing, and
// the probe is what raises the system dialog, so nothing runs here unprompted.
function PermissionsSection() {
  const [rows, setRows] = useState<PermissionRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    window.permissions
      .list()
      .then(setRows)
      .catch(() => setRows([]));
  }, []);

  if (rows.length === 0) return null;

  const check = async (row: PermissionRow) => {
    setBusy(row.id);
    const status = await window.permissions.request(row.id).catch(() => "unknown" as const);
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, status } : r)));
    setBusy(null);
  };

  return (
    <div className="mb-6">
      <h3 className="text-xs font-medium uppercase tracking-wider mb-2" style={{ color: "var(--theme-fg-faint)" }}>
        Permissions
      </h3>
      {rows.map((row) => {
        const blocked = row.status === "denied" || row.status === "restricted";
        return (
          <div key={row.id} className="flex items-center justify-between max-w-md py-2">
            <div>
              <div className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>{row.label}</div>
              <div className="text-xs mt-0.5" style={{ color: "var(--theme-fg-faint)" }}>{row.description}</div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="text-xs" style={{ color: STATUS_COLOR[row.status] || "var(--theme-fg-muted)" }}>
                {STATUS_LABEL[row.status] || row.status}
              </span>
              <button
                onClick={() => (blocked ? window.permissions.reveal(row.id) : check(row))}
                disabled={busy === row.id}
                className="rounded px-3 py-1 text-xs cursor-pointer transition-colors"
                style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--theme-bg-hover)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "var(--theme-bg-input)")}
              >
                {busy === row.id
                  ? "Checking\u2026"
                  : blocked
                    ? "Open System Settings"
                    : row.status === "granted"
                      ? "Re-check"
                      : "Check"}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SettingsTab() {
  const [settings, setSettings] = useAtom(settingsAtom);
  const [theme, setTheme] = useAtom(themeAtom);
  const openFile = useSetAtom(openFileAtom);
  const [searchQuery, setSearchQuery] = useState("");
  const themeEntries = Object.entries(THEME_REGISTRY);

  const filtered = useMemo(() => {
    if (!searchQuery.trim()) return SETTINGS_SCHEMA;
    const q = searchQuery.toLowerCase();
    return SETTINGS_SCHEMA.filter(
      (s) => s.label.toLowerCase().includes(q) || s.description.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const grouped = useMemo(() => {
    const map: Record<string, SettingDef[]> = {};
    for (const s of filtered) {
      (map[s.category] ||= []).push(s);
    }
    return map;
  }, [filtered]);

  const handleChange = (id: string, value: any) => {
    setSettings({ ...settings, [id]: value });
  };

  return (
    <div className="h-full overflow-y-auto p-6" data-hint-group="settings" style={{ color: "var(--theme-fg)" }}>
      <h2 className="text-sm font-medium mb-4" style={{ color: "var(--theme-fg-muted)" }}>
        Settings
      </h2>
      <input
        type="text"
        placeholder="Search settings..."
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        className="w-full max-w-md rounded px-2 py-1.5 text-xs outline-none mb-4"
        style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
      />
      {Object.entries(grouped).map(([category, defs]) => (
        <div key={category} className="mb-6">
          <h3 className="text-xs font-medium uppercase tracking-wider mb-2" style={{ color: "var(--theme-fg-faint)" }}>
            {category}
          </h3>
          {defs.map((def) => (
            <SettingRow
              key={def.id}
              def={def}
              value={settings[def.id]}
              onChange={(v) => handleChange(def.id, v)}
            />
          ))}
        </div>
      ))}

      {/* Theme section */}
      <div className="mb-6">
        <h3 className="text-xs font-medium uppercase tracking-wider mb-2" style={{ color: "var(--theme-fg-faint)" }}>
          Theme
        </h3>
        <div className="flex items-center justify-between max-w-md py-2">
          <div>
            <div className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>Theme</div>
            <div className="text-xs mt-0.5" style={{ color: "var(--theme-fg-faint)" }}>Select the color theme for the editor</div>
          </div>
          <select
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            className="rounded px-2 py-1 text-xs outline-none cursor-pointer"
            style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
          >
            {themeEntries.map(([key, { label }]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Keybindings section */}
      <div className="mb-6">
        <h3 className="text-xs font-medium uppercase tracking-wider mb-2" style={{ color: "var(--theme-fg-faint)" }}>
          Keybindings
        </h3>
        <div className="flex items-center justify-between max-w-md py-2">
          <div>
            <div className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>Keybindings</div>
            <div className="text-xs mt-0.5" style={{ color: "var(--theme-fg-faint)" }}>Customize keyboard shortcuts</div>
          </div>
          <button
            onClick={async () => {
              const existing = await window.store.read("keybindings.json");
              if (!Array.isArray(existing) || existing.length === 0) {
                await window.store.write("keybindings.json", DEFAULT_KEYBINDINGS);
              }
              const keybindingsPath = await window.store.path("keybindings.json");
              openFile(keybindingsPath);
            }}
            className="rounded px-3 py-1 text-xs cursor-pointer transition-colors"
            style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
            onMouseEnter={(e) => e.currentTarget.style.background = "var(--theme-bg-hover)"}
            onMouseLeave={(e) => e.currentTarget.style.background = "var(--theme-bg-input)"}
          >
            Open keybindings.json
          </button>
        </div>
      </div>
      <PermissionsSection />

      <AiProvidersSection />
    </div>
  );
}
