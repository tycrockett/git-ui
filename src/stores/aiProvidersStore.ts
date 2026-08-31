import { atom } from "jotai";
import type { AiListResult, AiProvider } from "../services/ai/presets";

const EMPTY: AiListResult = { providers: [], encryption: { available: true } };

const aiBaseAtom = atom<AiListResult>(EMPTY);

export const aiProvidersAtom = atom((get) => get(aiBaseAtom));

export const loadAiProvidersAtom = atom(null, async (_get, set) => {
  set(aiBaseAtom, await window.ai.list());
});

export const saveAiProviderAtom = atom(
  null,
  async (
    _get,
    set,
    provider: Partial<AiProvider> & { id: string; apiKey?: string | null }
  ) => {
    set(aiBaseAtom, await window.ai.save(provider));
  }
);

export const removeAiProviderAtom = atom(null, async (_get, set, id: string) => {
  set(aiBaseAtom, await window.ai.remove(id));
});

export const setDefaultAiProviderAtom = atom(
  null,
  async (_get, set, id: string) => {
    set(aiBaseAtom, await window.ai.setDefault(id));
  }
);
