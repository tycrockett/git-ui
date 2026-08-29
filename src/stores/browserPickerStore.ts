import { atom } from "jotai";

// A non-null url is what makes the overlay live — the pending open and the
// visibility flag are the same fact.
export const browserPickerUrlAtom = atom<string | null>(null);
export const browserTargetsAtom = atom<BrowserTarget[]>([]);

// Keyed by target key, filled in after the overlay is already up.
export const browserThumbsAtom = atom<Record<string, string>>({});

export const openBrowserPickerAtom = atom(
  null,
  (_get, set, payload: { url: string; targets: BrowserTarget[] }) => {
    set(browserTargetsAtom, payload.targets);
    set(browserThumbsAtom, {});
    set(browserPickerUrlAtom, payload.url);
  }
);

export const closeBrowserPickerAtom = atom(null, (_get, set) => {
  set(browserPickerUrlAtom, null);
});
