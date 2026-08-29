export type AiAdapter = "openai" | "anthropic";

export type AiUsage = {
  month: string;
  input: number;
  output: number;
  costUSD: number;
};

export type AiProvider = {
  id: string;
  label: string;
  adapter: AiAdapter;
  baseURL: string;
  model: string;
  apiKey?: string;
  isDefault?: boolean;
  budgetUSD?: number;
  inputPer1M?: number;
  outputPer1M?: number;
  usage?: AiUsage;
};

// What the renderer is allowed to see — never carries apiKey.
export type PublicAiProvider = Omit<AiProvider, "apiKey"> & {
  hasKey: boolean;
  secretError: boolean;
};

export type AiListResult = {
  providers: PublicAiProvider[];
  encryption: { available: boolean; backend?: string };
};

export type AiPreset = {
  label: string;
  adapter: AiAdapter;
  baseURL: string;
  model: string;
};

// Data, not code: a provider Bolt has never heard of only needs a base URL.
export const AI_PRESETS: AiPreset[] = [
  { label: "OpenAI", adapter: "openai", baseURL: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { label: "Anthropic", adapter: "anthropic", baseURL: "https://api.anthropic.com", model: "claude-opus-5" },
  { label: "Google Gemini", adapter: "openai", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.0-flash" },
  { label: "Groq", adapter: "openai", baseURL: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  { label: "OpenRouter", adapter: "openai", baseURL: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  { label: "DeepSeek", adapter: "openai", baseURL: "https://api.deepseek.com", model: "deepseek-chat" },
  { label: "Mistral", adapter: "openai", baseURL: "https://api.mistral.ai/v1", model: "mistral-small-latest" },
  { label: "xAI", adapter: "openai", baseURL: "https://api.x.ai/v1", model: "grok-2-latest" },
  { label: "Together", adapter: "openai", baseURL: "https://api.together.xyz/v1", model: "meta-llama/Llama-3.3-70B-Instruct-Turbo" },
  { label: "Fireworks", adapter: "openai", baseURL: "https://api.fireworks.ai/inference/v1", model: "accounts/fireworks/models/llama-v3p3-70b-instruct" },
  { label: "Perplexity", adapter: "openai", baseURL: "https://api.perplexity.ai", model: "sonar" },
  { label: "Cerebras", adapter: "openai", baseURL: "https://api.cerebras.ai/v1", model: "llama-3.3-70b" },
  { label: "Ollama (local)", adapter: "openai", baseURL: "http://localhost:11434/v1", model: "qwen2.5-coder" },
  { label: "LM Studio (local)", adapter: "openai", baseURL: "http://localhost:1234/v1", model: "local-model" },
  { label: "Custom", adapter: "openai", baseURL: "", model: "" },
];
