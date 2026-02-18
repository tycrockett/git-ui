import { useAtom } from "jotai";
import { settingsAtom } from "../../stores/directoryStore";

export function SettingsTab() {
  const [settings, setSettings] = useAtom(settingsAtom);
  const formatOnSave = settings.formatOnSave !== false;

  const toggle = () => {
    setSettings({ ...settings, formatOnSave: !formatOnSave });
  };

  return (
    <div className="h-full overflow-y-auto p-6" style={{ color: "var(--theme-fg)" }}>
      <h2 className="text-sm font-medium mb-6" style={{ color: "var(--theme-fg-muted)" }}>
        Code Settings
      </h2>

      <div className="flex items-center justify-between max-w-md">
        <div>
          <div className="text-xs font-medium">Format on save</div>
          <div className="text-xs mt-0.5" style={{ color: "var(--theme-fg-faint)" }}>
            Automatically format files with Prettier when saving
          </div>
        </div>
        <button
          onClick={toggle}
          className="flex-shrink-0 cursor-pointer"
          style={{
            position: "relative",
            width: 32,
            height: 18,
            borderRadius: 9,
            background: formatOnSave ? "var(--theme-accent)" : "var(--theme-bg-lighter)",
            border: "1px solid var(--theme-border)",
            padding: 0,
            transition: "background 0.2s",
          }}
        >
          <span
            style={{
              position: "absolute",
              top: 2,
              left: formatOnSave ? 15 : 2,
              width: 12,
              height: 12,
              borderRadius: "50%",
              background: "var(--theme-fg)",
              transition: "left 0.2s",
            }}
          />
        </button>
      </div>
    </div>
  );
}
