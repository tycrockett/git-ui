import { useEffect } from "react";
import { getDefaultStore } from "jotai";
import {
  debugSessionIdAtom,
  debugStatusAtom,
  debugOutputAtom,
  handleStoppedEventAtom,
} from "../stores/debugStore";

export function useDapEvents() {
  useEffect(() => {
    const store = getDefaultStore();

    const unsubEvent = window.dap.onEvent((data) => {
      const currentSessionId = store.get(debugSessionIdAtom);
      if (data.sessionId !== currentSessionId) return;

      switch (data.event) {
        case "stopped":
          store.set(handleStoppedEventAtom, data.body);
          break;
        case "continued":
          store.set(debugStatusAtom, "running");
          break;
        case "terminated":
          store.set(debugStatusAtom, "stopped");
          break;
        case "exited":
          store.set(debugStatusAtom, "stopped");
          break;
      }
    });

    const unsubOutput = window.dap.onOutput((data) => {
      const currentSessionId = store.get(debugSessionIdAtom);
      if (data.sessionId !== currentSessionId) return;
      const current = store.get(debugOutputAtom);
      store.set(debugOutputAtom, [...current, data.output]);
    });

    return () => {
      unsubEvent();
      unsubOutput();
    };
  }, []);
}
