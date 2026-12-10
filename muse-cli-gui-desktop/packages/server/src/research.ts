// Web research for the in-app browser tab, over TinyFish's MCP endpoint —
// the same call opencode's TinyFish websearch provider makes: JSON-RPC
// `tools/call` for `search`, keyless by default, keyed when TINYFISH_API_KEY
// is set. Keyed requests must `initialize` first and carry Mcp-Session-Id.

export interface ResearchHit {
  url: string;
  title: string;
  snippet: string;
}

export interface ResearchOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  userAgent?: string;
}

export const TINYFISH_ENDPOINT = "https://agent.tinyfish.ai/mcp";

/** Response bodies past this are refused, as in opencode's MCP helper. */
export const MAX_RESEARCH_BYTES = 256 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMessage(payload: string): { result: unknown } | { error: Error } | undefined {
  const trimmed = payload.trim();
  if (!trimmed.startsWith("{")) {
    return undefined;
  }
  let message: unknown;
  try {
    message = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  // A server may send notifications and requests ahead of the response on the
  // same stream; only a message with an id and no method answers the call.
  if (!isRecord(message) || !("id" in message) || "method" in message) {
    return undefined;
  }
  if (isRecord(message["error"])) {
    const detail = message["error"]["message"];
    return { error: new Error(typeof detail === "string" ? detail : "TinyFish request failed.") };
  }
  if (!("result" in message)) {
    return undefined;
  }
  return { result: message["result"] };
}

/** Reads a direct JSON body or an SSE stream, answering with the call's result. */
export function extractMcpResult(body: string): { result: unknown } | { error: Error } | undefined {
  const trimmed = body.trim();
  const direct = trimmed ? parseMessage(trimmed) : undefined;
  if (direct) {
    return direct;
  }
  for (const line of body.split("\n")) {
    if (!line.startsWith("data: ")) {
      continue;
    }
    const data = parseMessage(line.substring(6));
    if (data) {
      return data;
    }
  }
  return undefined;
}

function textOf(result: unknown): string | undefined {
  if (!isRecord(result)) {
    return undefined;
  }
  const content = result["content"];
  if (!Array.isArray(content)) {
    return undefined;
  }
  for (const item of content) {
    if (isRecord(item) && typeof item["text"] === "string") {
      return item["text"];
    }
  }
  return undefined;
}

function hitsOf(payload: string): ResearchHit[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed["results"])) {
    return [];
  }
  const hits: ResearchHit[] = [];
  for (const item of parsed["results"]) {
    if (!isRecord(item) || typeof item["url"] !== "string" || typeof item["title"] !== "string") {
      continue;
    }
    hits.push({
      url: item["url"],
      title: item["title"],
      snippet: typeof item["snippet"] === "string" ? item["snippet"] : "",
    });
  }
  return hits;
}

/** Searches the web; blank queries are refused and empty inboxes read as no hits. */
export async function searchWeb(query: string, options: ResearchOptions = {}): Promise<ResearchHit[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new Error("A search query is required.");
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 25000;
  const apiKey = options.apiKey?.trim() || undefined;
  const headers: Record<string, string> = {
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
    "user-agent": options.userAgent ?? "MuseCodeIcon/4.1",
    ...(apiKey ? { "X-API-Key": apiKey } : { "X-TinyFish-Access-Mode": "keyless" }),
  };
  const post = (body: unknown, extra: Record<string, string> = {}) =>
    fetchImpl(TINYFISH_ENDPOINT, {
      method: "POST",
      headers: { ...headers, ...extra },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  const readCapped = async (res: Response, label: string): Promise<string> => {
    const text = await res.text();
    if (text.length > MAX_RESEARCH_BYTES) {
      throw new Error(`${label} response exceeded ${MAX_RESEARCH_BYTES} bytes.`);
    }
    return text;
  };

  // Keyed requests are rejected without the `Mcp-Session-Id` returned by `initialize`; keyless ones are not.
  let session: string | undefined;
  if (apiKey) {
    const init = await post({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "musecodeicon", version: "4.1" } },
    });
    if (!init.ok) {
      throw new Error(`TinyFish initialize failed with HTTP ${init.status}.`);
    }
    await readCapped(init, "TinyFish initialize");
    const returned = init.headers.get("mcp-session-id")?.trim();
    if (!returned) {
      throw new Error("TinyFish initialize did not return an Mcp-Session-Id header.");
    }
    session = returned;
    await post({ jsonrpc: "2.0", method: "notifications/initialized" }, { "Mcp-Session-Id": session });
  }

  const res = await post(
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search", arguments: { query: trimmed } } },
    session ? { "Mcp-Session-Id": session } : {},
  );
  if (!res.ok) {
    throw new Error(`TinyFish search failed with HTTP ${res.status}.`);
  }
  const extracted = extractMcpResult(await readCapped(res, "TinyFish search"));
  if (!extracted) {
    return [];
  }
  if ("error" in extracted) {
    throw extracted.error;
  }
  // The server reports tool failures, such as an exhausted keyless quota, as a 200 response with `isError`.
  if (isRecord(extracted.result) && extracted.result["isError"] === true) {
    throw new Error(textOf(extracted.result) || "TinyFish search returned an error.");
  }
  const payload = textOf(extracted.result);
  return payload ? hitsOf(payload) : [];
}
