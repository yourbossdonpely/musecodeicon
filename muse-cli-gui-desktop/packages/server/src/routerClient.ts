// One OpenAI client per router call: the official SDK as the upstream
// transport for OpenAI-compatible routers. The adapter still translates
// Responses <-> Chat Completions itself; the SDK owns auth, timeouts,
// retries (off, as before) and SSE parsing. Meta never passes through
// here — its route carries no base URL at all.
import OpenAI, { APIConnectionError, APIConnectionTimeoutError, APIError } from "openai";

/** The SDK requires credentials; keyless local servers ignore this header. */
const NO_KEY = "no-key";

export interface RouterUpstream {
  baseUrl: string;
  apiKey: string | null;
  apiKeyEnv?: readonly string[];
  headers?: Record<string, string>;
}

/** Explicit key first, then the first set env var. Read when a request is sent, never cached. */
export function resolveRouterKey(upstream: Pick<RouterUpstream, "apiKey" | "apiKeyEnv">): string | null {
  if (upstream.apiKey) {
    return upstream.apiKey;
  }
  for (const name of upstream.apiKeyEnv ?? []) {
    const value = process.env[name];
    if (value) {
      return value;
    }
  }
  return null;
}

export function routerClient(upstream: RouterUpstream, fetchImpl: typeof fetch = fetch, timeoutMs?: number): OpenAI {
  const headers = upstream.headers ?? {};
  return new OpenAI({
    baseURL: upstream.baseUrl.replace(/\/+$/, ""),
    apiKey: resolveRouterKey(upstream) ?? NO_KEY,
    fetch: fetchImpl,
    maxRetries: 0,
    ...(Object.keys(headers).length > 0 ? { defaultHeaders: { ...headers } } : {}),
    ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }),
  });
}

/** An HTTP status the endpoint answered with, when the failure has one. */
export function apiStatusOf(error: unknown): number | null {
  return error instanceof APIError && typeof error.status === "number" ? error.status : null;
}

/** Unreachable, refused or timed out — nothing the endpoint said. */
export function isConnectionFailure(error: unknown): boolean {
  return error instanceof APIConnectionError || error instanceof APIConnectionTimeoutError;
}

/** The endpoint never answered in time (as opposed to refusing outright). */
export function isTimeoutFailure(error: unknown): boolean {
  return error instanceof APIConnectionTimeoutError;
}
