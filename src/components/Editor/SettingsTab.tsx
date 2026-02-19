import { useState, useMemo } from "react";
import { useAtom } from "jotai";
import { settingsAtom } from "../../stores/directoryStore";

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
  { id: "verbose", label: "Verbose Mode", description: "Show detailed git command output in results", category: "Git", type: "boolean", default: false },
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

  return null;
}

export function SettingsTab() {
  const [settings, setSettings] = useAtom(settingsAtom);
  const [searchQuery, setSearchQuery] = useState("");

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
    <div className="h-full overflow-y-auto p-6" style={{ color: "var(--theme-fg)" }}>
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
    </div>
  );
}
