// Model catalog: indicative cost, limits and variants for well-known models,
// so router picker rows and turn costs work without a round trip. Prices move;
// treat every figure as approximate and refresh from provider docs. Per-model
// overrides on a router always win over this file. Capabilities are NEVER
// guessed here: an unknown model is assumed capable (today's behavior), and
// only an explicit per-model override can restrict what gets sent.

export interface CatalogCost {
  /** USD per million tokens. */
  input: number;
  output: number;
  cached?: number;
  currency?: string;
}

export interface CatalogLimits {
  context?: number;
  output?: number;
}

export interface CatalogVariant {
  id: string;
  label: string;
  /** Reasoning effort to select with this variant, when the UI knows it. */
  effort?: string;
  /** Extra request body merged under the computed fields. */
  body?: Record<string, unknown>;
}

export interface CatalogModelCapabilities {
  tools?: boolean;
  temperature?: boolean;
  reasoning?: boolean;
}

export interface CatalogEntry {
  cost?: CatalogCost;
  limits?: CatalogLimits;
  /** Display only; the sender gates exclusively on explicit per-model overrides. */
  capabilities?: CatalogModelCapabilities;
  variants?: CatalogVariant[];
  description?: string;
}

/** Per-model overrides saved on a router. Everything optional; absent means catalog, then default. */
export interface ModelOverride {
  headers?: Record<string, string>;
  body?: Record<string, unknown>;
  cost?: CatalogCost;
  limits?: CatalogLimits;
  capabilities?: CatalogModelCapabilities;
  variants?: CatalogVariant[];
}

export interface ResolvedModel {
  headers: Record<string, string>;
  body: Record<string, unknown>;
  cost: CatalogCost | null;
  limits: CatalogLimits;
  capabilities: { tools: boolean; temperature: boolean; reasoning: boolean };
  variants: CatalogVariant[];
  description: string | null;
}

/** Exact ids first; prefix entries (trailing `*`) match `id`, `id-…`, `id:…` and `id@…`. */
const CATALOG: Readonly<Record<string, CatalogEntry>> = {
  "gpt-4o*": {
    cost: { input: 2.5, output: 10 },
    limits: { context: 128000, output: 16384 },
    description: "OpenAI flagship multimodal model.",
  },
  "gpt-4o-mini*": {
    cost: { input: 0.15, output: 0.6 },
    limits: { context: 128000, output: 16384 },
    description: "OpenAI small fast model.",
  },
  "gpt-4.1*": {
    cost: { input: 2, output: 8 },
    limits: { context: 1047576, output: 32768 },
    description: "OpenAI coding-focused model with a very large window.",
  },
  "gpt-4.1-mini*": {
    cost: { input: 0.4, output: 1.6 },
    limits: { context: 1047576, output: 32768 },
  },
  "o1": {
    cost: { input: 15, output: 60 },
    limits: { context: 200000, output: 100000 },
    description: "OpenAI reasoning model; no tools or temperature.",
  },
  "o3": {
    cost: { input: 2, output: 8 },
    limits: { context: 200000, output: 100000 },
    description: "OpenAI reasoning model.",
    variants: [
      { id: "low", label: "Low reasoning", effort: "low", body: { reasoning_effort: "low" } },
      { id: "medium", label: "Medium reasoning", effort: "medium", body: { reasoning_effort: "medium" } },
      { id: "high", label: "High reasoning", effort: "high", body: { reasoning_effort: "high" } },
    ],
  },
  "o3-mini": {
    cost: { input: 1.1, output: 4.4 },
    limits: { context: 200000, output: 100000 },
    variants: [
      { id: "low", label: "Low reasoning", effort: "low", body: { reasoning_effort: "low" } },
      { id: "medium", label: "Medium reasoning", effort: "medium", body: { reasoning_effort: "medium" } },
      { id: "high", label: "High reasoning", effort: "high", body: { reasoning_effort: "high" } },
    ],
  },
  "o4-mini": {
    cost: { input: 1.1, output: 4.4 },
    limits: { context: 200000, output: 100000 },
    variants: [
      { id: "low", label: "Low reasoning", effort: "low", body: { reasoning_effort: "low" } },
      { id: "medium", label: "Medium reasoning", effort: "medium", body: { reasoning_effort: "medium" } },
      { id: "high", label: "High reasoning", effort: "high", body: { reasoning_effort: "high" } },
    ],
  },
  "gpt-5": {
    cost: { input: 1.25, output: 10 },
    limits: { context: 400000, output: 128000 },
    description: "OpenAI flagship reasoning model.",
    variants: [
      { id: "low", label: "Low reasoning", effort: "low", body: { reasoning_effort: "low" } },
      { id: "medium", label: "Medium reasoning", effort: "medium", body: { reasoning_effort: "medium" } },
      { id: "high", label: "High reasoning", effort: "high", body: { reasoning_effort: "high" } },
    ],
  },
  "gpt-5-mini": {
    cost: { input: 0.25, output: 2 },
    limits: { context: 400000, output: 128000 },
    variants: [
      { id: "low", label: "Low reasoning", effort: "low", body: { reasoning_effort: "low" } },
      { id: "medium", label: "Medium reasoning", effort: "medium", body: { reasoning_effort: "medium" } },
      { id: "high", label: "High reasoning", effort: "high", body: { reasoning_effort: "high" } },
    ],
  },
  "claude-opus-4*": {
    cost: { input: 15, output: 75 },
    limits: { context: 200000, output: 32000 },
    description: "Anthropic flagship model.",
  },
  "claude-sonnet-4*": {
    cost: { input: 3, output: 15 },
    limits: { context: 200000, output: 64000 },
    description: "Anthropic balanced model.",
  },
  "claude-haiku*": {
    cost: { input: 0.8, output: 4 },
    limits: { context: 200000, output: 32000 },
    description: "Anthropic fast model.",
  },
  "claude-3-5-sonnet*": {
    cost: { input: 3, output: 15 },
    limits: { context: 200000, output: 8192 },
  },
  "gemini-2.5-pro*": {
    cost: { input: 1.25, output: 10 },
    limits: { context: 1048576, output: 65536 },
    description: "Google reasoning model.",
  },
  "gemini-2.5-flash*": {
    cost: { input: 0.3, output: 2.5 },
    limits: { context: 1048576, output: 65536 },
    description: "Google fast model.",
  },
  "gemini-3-pro*": {
    cost: { input: 2, output: 12 },
    limits: { context: 1048576, output: 65536 },
    description: "Google flagship model.",
  },
  "deepseek-chat*": {
    cost: { input: 0.27, output: 1.1 },
    limits: { context: 128000, output: 8192 },
    description: "DeepSeek chat model.",
  },
  "deepseek-reasoner*": {
    cost: { input: 0.55, output: 2.19 },
    limits: { context: 128000, output: 8192 },
    description: "DeepSeek reasoning model.",
  },
  "grok-4*": {
    cost: { input: 3, output: 15 },
    limits: { context: 256000, output: 32000 },
    description: "xAI flagship model.",
  },
  "qwen-max*": {
    cost: { input: 1.6, output: 6.4 },
    limits: { context: 262144, output: 8192 },
    description: "Alibaba flagship model.",
  },
  "qwen-plus*": {
    cost: { input: 0.4, output: 1.2 },
    limits: { context: 262144, output: 8192 },
  },
  "qwen-turbo*": {
    cost: { input: 0.05, output: 0.2 },
    limits: { context: 1000000, output: 8192 },
  },
  "qwen3*": {
    cost: { input: 0.2, output: 0.8 },
    limits: { context: 131072, output: 8192 },
    description: "Alibaba Qwen3 family (also served locally via Ollama).",
  },
  "llama-3*": {
    cost: { input: 0, output: 0 },
    limits: { context: 131072, output: 8192 },
    description: "Meta open-weights family, usually self-hosted.",
  },
  "mistral-large*": {
    cost: { input: 2, output: 6 },
    limits: { context: 131072, output: 32000 },
    description: "Mistral flagship model.",
  },
  "mistral-small*": {
    cost: { input: 0.1, output: 0.3 },
    limits: { context: 131072, output: 32000 },
  },
  "moonshot-v1*": {
    cost: { input: 0.5, output: 2 },
    limits: { context: 131072, output: 8192 },
  },
  "kimi-k2*": {
    cost: { input: 0.6, output: 2.5 },
    limits: { context: 262144, output: 8192 },
    description: "Moonshot agentic model.",
  },
};

function matchesPrefix(key: string, modelId: string): boolean {
  const stem = key.slice(0, -1);
  return modelId === stem || modelId.startsWith(`${stem}-`) || modelId.startsWith(`${stem}:`) || modelId.startsWith(`${stem}@`);
}

/** The catalog entry for a model id: exact match first, then the longest prefix rule. */
export function catalogEntry(modelId: string): CatalogEntry | null {
  const direct = CATALOG[modelId];
  if (direct) {
    return direct;
  }
  let best: CatalogEntry | null = null;
  let bestLen = -1;
  for (const [key, entry] of Object.entries(CATALOG)) {
    if (!key.endsWith("*")) {
      continue;
    }
    if (key.length - 1 > bestLen && matchesPrefix(key, modelId)) {
      best = entry;
      bestLen = key.length - 1;
    }
  }
  return best;
}

/**
 * Everything known about one router model: catalog entry first, per-model
 * overrides replacing it field by field. Capabilities default to allowed, so
 * an unknown model behaves exactly as before this file existed.
 */
export function resolveModel(
  modelId: string,
  override?: ModelOverride,
  providerDefaults?: { headers?: Record<string, string>; body?: Record<string, unknown> },
): ResolvedModel {
  const entry = catalogEntry(modelId) ?? {};
  const headers = { ...(providerDefaults?.headers ?? {}), ...(override?.headers ?? {}) };
  const body = { ...(providerDefaults?.body ?? {}), ...(override?.body ?? {}) };
  const cost = override?.cost ?? entry.cost ?? null;
  const limits = { ...(entry.limits ?? {}), ...(override?.limits ?? {}) };
  const capabilities = {
    tools: override?.capabilities?.tools ?? entry.capabilities?.tools ?? true,
    temperature: override?.capabilities?.temperature ?? entry.capabilities?.temperature ?? true,
    reasoning: override?.capabilities?.reasoning ?? entry.capabilities?.reasoning ?? true,
  };
  return {
    headers,
    body,
    cost,
    limits,
    capabilities,
    variants: override?.variants ?? entry.variants ?? [],
    description: entry.description ?? null,
  };
}
