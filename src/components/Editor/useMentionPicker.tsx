import type { HubTarget } from "../../stores/fleetStore";

export const KIND_MARK: Record<HubTarget["kind"], string> = {
  group: "▣",
  workspace: "▪",
  terminal: "›",
};
