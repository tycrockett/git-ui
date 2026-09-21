globalThis.__writes = [];
globalThis.window = {
  env: { platform: "linux" },
  pty: { write: (sessionId, data) => (globalThis.__writes.push({ sessionId, data }), Promise.resolve()) },
  store: { read: () => Promise.resolve(null), write: () => {} },
  lifecycle: { notify: () => Promise.resolve(false) },
  claude: { sessionBrief: () => Promise.resolve(null) },
  agents: { run: () => Promise.resolve({ started: true }), onEvent: () => () => {} },
  addEventListener: () => {},
};
globalThis.document = { addEventListener: () => {} };
export const __stub = true;
