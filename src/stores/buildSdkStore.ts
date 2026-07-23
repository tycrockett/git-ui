import { atom } from "jotai";
import { discoverBlocks, type DiscoveredBlocks } from "../services/agentBlocks";

// On-disk building-block discovery for the Forge palette (skills / subagents /
// commands / MCP). The orchestrator canvas/graph state lives in orchestratorStore.

// null = not yet loaded (distinct from loaded-but-empty).
export const discoveredBlocksAtom = atom<DiscoveredBlocks | null>(null);
export const blocksLoadingAtom = atom<boolean>(false);
export const blocksErrorAtom = atom<string | null>(null);

export const loadBlocksAtom = atom(null, async (_get, set, projectDir: string) => {
  set(blocksErrorAtom, null);
  set(blocksLoadingAtom, true);
  try {
    set(discoveredBlocksAtom, await discoverBlocks(projectDir));
  } catch (err: any) {
    set(blocksErrorAtom, err?.message || "Failed to discover agent blocks");
  } finally {
    set(blocksLoadingAtom, false);
  }
});
