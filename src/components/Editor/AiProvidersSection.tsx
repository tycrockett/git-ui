import { useEffect, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import {
  aiProvidersAtom,
  loadAiProvidersAtom,
  saveAiProviderAtom,
  removeAiProviderAtom,
  setDefaultAiProviderAtom,
} from "../../stores/aiProvidersStore";
import { AI_PRESETS } from "../../services/ai/presets";
import type { AiAdapter, PublicAiProvider } from "../../services/ai/presets";

type Draft = {
  id: string;
  label: string;
  adapter: AiAdapter;
  baseURL: string;
  model: string;
  hasKey: boolean;
  budgetUSD?: number;
  inputPer1M?: number;
  outputPer1M?: number;
};

const blankDraft = (): Draft => ({
  id: crypto.randomUUID(),
  label: "",
  adapter: "openai",
  baseURL: "",
  model: "",
  hasKey: false,
});

const num = (v: string) => (v === "" ? undefined : Number(v));

const spendLabel = (p: PublicAiProvider) => {
  const u = p.usage;
  if (!u) return null;
  const spent =
    u.costUSD > 0 || p.budgetUSD
      ? `$${u.costUSD.toFixed(2)}${p.budgetUSD ? ` / $${p.budgetUSD}` : ""}`
      : `${((u.input + u.output) / 1000).toFixed(1)}k tok`;
  return `${spent} (${u.month})`;
};

const inputStyle = {
  background: "var(--theme-bg-input)",
  color: "var(--theme-fg)",
  border: "1px solid var(--theme-border)",
};

export function AiProvidersSection() {
  const [{ providers, encryption }] = useAtom(aiProvidersAtom);
  const load = useSetAtom(loadAiProvidersAtom);
  const save = useSetAtom(saveAiProviderAtom);
  const remove = useSetAtom(removeAiProviderAtom);
  const setDefault = useSetAtom(setDefaultAiProviderAtom);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tested, setTested] = useState<Record<string, string>>({});

  const test = async (id: string) => {
    setTested((t) => ({ ...t, [id]: "testing…" }));
    try {
      await window.ai.test(id);
      setTested((t) => ({ ...t, [id]: "ok" }));
    } catch (e: any) {
      setTested((t) => ({ ...t, [id]: e.message }));
    }
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  const startAdd = () => {
    setDraft(blankDraft());
    setApiKey("");
    setKeyTouched(false);
    setError(null);
  };

  const startEdit = (p: PublicAiProvider) => {
    setDraft({ ...p });
    setApiKey("");
    setKeyTouched(false);
    setError(null);
  };

  const applyPreset = (label: string) => {
    const preset = AI_PRESETS.find((p) => p.label === label);
    if (!preset || !draft) return;
    setDraft({
      ...draft,
      label: draft.label || (preset.label === "Custom" ? "" : preset.label),
      adapter: preset.adapter,
      baseURL: preset.baseURL,
      model: preset.model,
    });
  };

  const commit = async () => {
    if (!draft) return;
    try {
      await save({
        id: draft.id,
        label: draft.label.trim() || "Untitled",
        adapter: draft.adapter,
        baseURL: draft.baseURL.trim(),
        model: draft.model.trim(),
        budgetUSD: draft.budgetUSD,
        inputPer1M: draft.inputPer1M,
        outputPer1M: draft.outputPer1M,
        // Omitting apiKey preserves the stored one; "" deliberately clears it.
        ...(keyTouched ? { apiKey } : {}),
      });
      setDraft(null);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const act = (fn: () => Promise<unknown>) => {
    fn().catch((e) => setError(e.message));
  };

  return (
    <div className="mb-6">
      <h3 className="text-xs font-medium uppercase tracking-wider mb-2" style={{ color: "var(--theme-fg-faint)" }}>
        AI Providers
      </h3>
      <div className="text-xs mb-3" style={{ color: "var(--theme-fg-faint)" }}>
        Used by <code>commit --ai</code>. The default provider is the one it calls. Keys are encrypted and never leave the app.
      </div>

      {!encryption.available && (
        <div className="text-xs mb-3 rounded px-2 py-1" style={{ color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}>
          No system keyring detected — providers that need an API key can't be saved. Local providers still work.
        </div>
      )}
      {encryption.available && encryption.backend === "basic" && (
        <div className="text-xs mb-3 rounded px-2 py-1" style={{ color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}>
          Keys are obfuscated, not encrypted — no keyring detected (basic backend).
        </div>
      )}

      {error && (
        <div className="text-xs mb-3 rounded px-2 py-1" style={{ color: "var(--theme-error, #f87171)", border: "1px solid var(--theme-border)" }}>
          {error}
        </div>
      )}

      <div className="max-w-2xl">
        {providers.map((p) => (
          <div key={p.id} className="flex items-center gap-3 py-2" style={{ borderBottom: "1px solid var(--theme-border)" }}>
            <input
              type="radio"
              checked={Boolean(p.isDefault)}
              onChange={() => act(() => setDefault(p.id))}
              title="Use as default"
              className="cursor-pointer"
            />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium truncate" style={{ color: "var(--theme-fg)" }}>
                {p.label}
              </div>
              <div className="text-xs mt-0.5 truncate" style={{ color: "var(--theme-fg-faint)" }}>
                {p.model} · {p.baseURL} ·{" "}
                {p.secretError
                  ? "key unreadable — re-enter"
                  : p.hasKey
                    ? "key set"
                    : "no key"}
                {spendLabel(p) ? ` · ${spendLabel(p)}` : ""}
                {tested[p.id] ? ` · ${tested[p.id]}` : ""}
              </div>
            </div>
            <button onClick={() => test(p.id)} className="text-xs cursor-pointer px-2 py-1 rounded" style={inputStyle}>
              Test
            </button>
            <button onClick={() => startEdit(p)} className="text-xs cursor-pointer px-2 py-1 rounded" style={inputStyle}>
              Edit
            </button>
            <button onClick={() => act(() => remove(p.id))} className="text-xs cursor-pointer px-2 py-1 rounded" style={inputStyle}>
              Delete
            </button>
          </div>
        ))}

        {providers.length === 0 && !draft && (
          <div className="text-xs py-2" style={{ color: "var(--theme-fg-faint)" }}>
            No providers configured.
          </div>
        )}

        {draft ? (
          <div className="mt-3 rounded p-3 grid gap-2" style={{ border: "1px solid var(--theme-border)" }}>
            <select value="" onChange={(e) => applyPreset(e.target.value)} className="rounded px-2 py-1 text-xs cursor-pointer" style={inputStyle}>
              <option value="">Start from a preset…</option>
              {AI_PRESETS.map((p) => (
                <option key={p.label} value={p.label}>{p.label}</option>
              ))}
            </select>
            <input
              value={draft.label}
              onChange={(e) => setDraft({ ...draft, label: e.target.value })}
              placeholder="Name (e.g. Work OpenAI)"
              className="rounded px-2 py-1 text-xs outline-none"
              style={inputStyle}
            />
            <select
              value={draft.adapter}
              onChange={(e) => setDraft({ ...draft, adapter: e.target.value as AiAdapter })}
              className="rounded px-2 py-1 text-xs cursor-pointer"
              style={inputStyle}
            >
              <option value="openai">OpenAI-compatible API</option>
              <option value="anthropic">Anthropic API</option>
            </select>
            <input
              value={draft.baseURL}
              onChange={(e) => setDraft({ ...draft, baseURL: e.target.value })}
              placeholder="Base URL (e.g. https://api.openai.com/v1)"
              className="rounded px-2 py-1 text-xs outline-none"
              style={inputStyle}
            />
            <input
              value={draft.model}
              onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              placeholder="Model"
              className="rounded px-2 py-1 text-xs outline-none"
              style={inputStyle}
            />
            <input
              type="password"
              value={apiKey}
              onChange={(e) => { setApiKey(e.target.value); setKeyTouched(true); }}
              placeholder={draft.hasKey ? "API key (stored — leave blank to keep)" : "API key (optional for local models)"}
              className="rounded px-2 py-1 text-xs outline-none"
              style={inputStyle}
            />
            <div className="flex gap-2">
              <input
                type="number"
                value={draft.budgetUSD ?? ""}
                onChange={(e) => setDraft({ ...draft, budgetUSD: num(e.target.value) })}
                placeholder="Budget $/month"
                className="rounded px-2 py-1 text-xs outline-none flex-1 min-w-0"
                style={inputStyle}
              />
              <input
                type="number"
                value={draft.inputPer1M ?? ""}
                onChange={(e) => setDraft({ ...draft, inputPer1M: num(e.target.value) })}
                placeholder="Input $/1M tok"
                className="rounded px-2 py-1 text-xs outline-none flex-1 min-w-0"
                style={inputStyle}
              />
              <input
                type="number"
                value={draft.outputPer1M ?? ""}
                onChange={(e) => setDraft({ ...draft, outputPer1M: num(e.target.value) })}
                placeholder="Output $/1M tok"
                className="rounded px-2 py-1 text-xs outline-none flex-1 min-w-0"
                style={inputStyle}
              />
            </div>
            <div className="text-xs" style={{ color: "var(--theme-fg-faint)" }}>
              Spend is metered from each response — a budget only bites once the rates are set.
            </div>
            <div className="flex gap-2">
              <button onClick={commit} className="text-xs cursor-pointer px-3 py-1 rounded" style={inputStyle}>Save</button>
              <button onClick={() => setDraft(null)} className="text-xs cursor-pointer px-3 py-1 rounded" style={inputStyle}>Cancel</button>
            </div>
          </div>
        ) : (
          <button onClick={startAdd} className="mt-3 text-xs cursor-pointer px-3 py-1 rounded" style={inputStyle}>
            Add provider
          </button>
        )}
      </div>
    </div>
  );
}
