import { safeStorage } from "electron";
import axios from "axios";
import { overBudget } from "./aiUsage.js";

const FILE = "ai-providers.json";
const TIMEOUT_MS = 120_000;
// Generous: thinking-enabled models spend tokens before emitting any text, and a
// stingy cap returns zero text blocks rather than a short message.
const MAX_TOKENS = 4096;

const encryptionError = () =>
  new Error(
    "OS encryption is unavailable (no system keyring). Bolt will not store an API key in plaintext."
  );

export const encryptionStatus = () => {
  const available = safeStorage.isEncryptionAvailable();
  let backend;
  try {
    backend = safeStorage.getSelectedStorageBackend?.();
  } catch {
    backend = undefined;
  }
  return { available, backend };
};

const encryptSecret = (plain) => {
  if (!safeStorage.isEncryptionAvailable()) throw encryptionError();
  return { enc: "safeStorage", data: safeStorage.encryptString(plain).toString("base64") };
};

const decryptSecret = (provider) => {
  if (!provider.secret) return null;
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error(
      `Could not decrypt the key for "${provider.label}". Re-enter it in Settings → AI Providers.`
    );
  }
  return safeStorage.decryptString(Buffer.from(provider.secret.data, "base64"));
};

export const readProviders = async (readFile) => {
  const stored = await readFile(FILE);
  return Array.isArray(stored?.providers) ? stored.providers : [];
};

export const writeProviders = async (writeFile, providers) => {
  // Only the secret is ciphertext — a lost keyring costs the keys, not the list.
  await writeFile(FILE, { version: 1, providers: normalize(providers) });
  return true;
};

const defaultId = (providers) => providers.find((p) => p.isDefault)?.id;

// Single chokepoint for "exactly one default"; also heals a hand-edited file.
const normalize = (providers) => {
  const target = defaultId(providers) ?? providers[0]?.id;
  return providers.map((p) => ({ ...p, isDefault: p.id === target }));
};

export const applyDefault = (providers, id) =>
  normalize(
    providers.map((p) => ({ ...p, isDefault: providers.some((q) => q.id === id) && p.id === id }))
  );

// Secrets never cross IPC — the renderer only learns whether one is set.
export const toPublic = (providers) => {
  const { available } = encryptionStatus();
  return providers.map(({ secret, ...rest }) => ({
    ...rest,
    hasKey: Boolean(secret),
    secretError: Boolean(secret) && !available,
  }));
};

export const upsert = (providers, incoming) => {
  const existing = providers.find((p) => p.id === incoming.id);
  const { apiKey, ...fields } = incoming;

  // Tri-state: absent keeps the stored secret, empty clears it, a string replaces it.
  let secret = existing?.secret ?? null;
  if (apiKey !== undefined) secret = apiKey ? encryptSecret(apiKey) : null;

  const next = { ...existing, ...fields, secret };
  const list = existing
    ? providers.map((p) => (p.id === incoming.id ? next : p))
    : [...providers, next];
  return normalize(list);
};

export const removeProvider = (providers, id) =>
  normalize(providers.filter((p) => p.id !== id));

const providerError = (provider, err) => {
  const { label, baseURL } = provider;
  if (err.response) {
    const body = err.response.data;
    const msg =
      body?.error?.message ??
      body?.message ??
      JSON.stringify(body ?? "").slice(0, 200);
    return new Error(`${label}: HTTP ${err.response.status} from ${baseURL} — ${msg}`);
  }
  if (err.code === "ECONNABORTED") {
    return new Error(`${label} timed out after ${TIMEOUT_MS / 1000}s.`);
  }
  return new Error(
    `Could not reach ${baseURL} (${err.code ?? err.message}). Is the provider running?`
  );
};

const shapeError = (provider, data) =>
  new Error(
    `${provider.label} returned an unexpected response: ${JSON.stringify(data ?? "").slice(0, 200)}`
  );

const ADAPTERS = {
  "openai": async (provider, key, { system, user, temperature }) => {
    const { data } = await axios.post(
      `${provider.baseURL.replace(/\/+$/, "")}/chat/completions`,
      {
        model: provider.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: MAX_TOKENS,
        ...(temperature === undefined ? {} : { temperature }),
      },
      {
        timeout: TIMEOUT_MS,
        headers: key ? { authorization: `Bearer ${key}` } : {},
      }
    );
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw shapeError(provider, data);
    return {
      text,
      usage: {
        input: data?.usage?.prompt_tokens ?? 0,
        output: data?.usage?.completion_tokens ?? 0,
      },
    };
  },

  // temperature is deliberately dropped: current Claude models reject sampling
  // params with a 400, and older ones only tolerate them.
  anthropic: async (provider, key, { system, user }) => {
    const { data } = await axios.post(
      `${provider.baseURL.replace(/\/+$/, "")}/v1/messages`,
      {
        model: provider.model,
        max_tokens: MAX_TOKENS,
        system,
        messages: [{ role: "user", content: user }],
      },
      {
        timeout: TIMEOUT_MS,
        headers: {
          "anthropic-version": "2023-06-01",
          ...(key ? { "x-api-key": key } : {}),
        },
      }
    );
    // content is a block union — thinking blocks land here too on current models.
    const text = (data?.content ?? [])
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("");
    if (!text) throw shapeError(provider, data);
    return {
      text,
      usage: {
        input: data?.usage?.input_tokens ?? 0,
        output: data?.usage?.output_tokens ?? 0,
      },
    };
  },
};

export const callProvider = async (provider, request) => {
  if (!provider) {
    throw new Error(
      "No default AI provider set. Add one in Settings → AI Providers."
    );
  }
  if (overBudget(provider)) {
    throw new Error(
      `${provider.label}: monthly budget of $${provider.budgetUSD} reached. Raise it in Settings → AI Providers.`
    );
  }
  const adapter = ADAPTERS[provider.adapter];
  if (!adapter) throw new Error(`Unknown adapter "${provider.adapter}".`);
  const key = decryptSecret(provider);
  try {
    return await adapter(provider, key, request);
  } catch (err) {
    if (err instanceof Error && !err.isAxiosError) throw err;
    throw providerError(provider, err);
  }
};
