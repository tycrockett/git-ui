import { atom } from "jotai";
import { sidebarVisibleAtom } from "./editorStore";
import { sidebarModeAtom } from "./searchStore";

export const workspaceOverlayActiveAtom = atom<boolean>(false);

export const activateWorkspaceOverlayAtom = atom(null, (_get, set) => {
  // WorkspacesPanel unmounts in any other sidebar mode, so reveal the rows the
  // chord is about to act on rather than moving tabs nobody can see.
  set(sidebarModeAtom, "workspaces");
  set(sidebarVisibleAtom, true);
  set(workspaceOverlayActiveAtom, true);
});

export const deactivateWorkspaceOverlayAtom = atom(null, (_get, set) => {
  set(workspaceOverlayActiveAtom, false);
});
