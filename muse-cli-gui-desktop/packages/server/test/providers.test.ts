// Router providers: URL safety, the picker gate, the store's backup, and the
// adapter's translation against a fake OpenAI-compatible upstream.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RouterStore,
  baseUrlProblem,
  fetchRouterModels,
  inPicker,
  isConfigured,
  isHealthy,
  normalizeApiKeyEnv,
  normalizeBodyMap,
  normalizeHeaderMap,
  normalizeModelOverride,
  normalizeModelOverrides,
  normalizeProvidersFile,
  pickerColumns,
  toView,
  type RouterProfile,
} from "../src/providers.js";
import { ProviderAdapter, resolveUpstreamModel, toChatMessages, toChatTools, type AdapterTarget } from "../src/providerAdapter.js";
import { ProvidersService } from "../src/providersService.js";

function router(patch: Partial<RouterProfile> = {}): RouterProfile {
  return {
    id: "lmstudio",
    name: "LM Studio",
    kind: "lmstudio",
    baseUrl: "http://127.0.0.1:1234/v1",
    apiKey: null,
    apiKeyEnv: [],
    headers: {},
    body: {},
    modelOverrides: {},
    enabled: true,
    models: ["qwen2.5-coder-7b"],
    modelsFetchedAt: Date.now(),
    lastProbe: { ok: true, at: Date.now(), detail: "1 model available.", models: ["qwen2.5-coder-7b"] },
    ...patch,
  };
}

describe("provider base URLs", () => {
  it("allows loopback http", () => {
    assert.equal(baseUrlProblem("http://127.0.0.1:1234/v1"), null);
    assert.equal(baseUrlProblem("http://localhost:1234/v1"), null);
    assert.equal(baseUrlProblem("http://192.168.1.9:8080/v1"), null);
  });

  it("allows https anywhere", () => {
    assert.equal(baseUrlProblem("https://openrouter.ai/api/v1"), null);
  });

  it("refuses plain http off the local network", () => {
    assert.match(String(baseUrlProblem("http://example.com/v1")), /https/);
  });

  it("refuses non-http schemes and query strings", () => {
    assert.match(String(baseUrlProblem("file:///etc/passwd")), /http/);
    assert.match(String(baseUrlProblem("http://127.0.0.1:1/v1?key=abc")), /query/);
    assert.match(String(baseUrlProblem("not a url")), /URL/);
  });

  it("refuses credentials in the URL", () => {
    assert.match(String(baseUrlProblem("https://user:pass@example.com/v1")), /key field/);
  });
});

describe("the picker gate", () => {
  it("shows a configured, enabled, healthy router", () => {
    assert.equal(inPicker(router()), true);
    assert.deepEqual(
      pickerColumns([router()]).map((c) => c.providerId),
      ["lmstudio"],
    );
  });

  it("hides a disabled router", () => {
    assert.equal(inPicker(router({ enabled: false })), false);
    assert.deepEqual(pickerColumns([router({ enabled: false })]), []);
  });

  it("hides a router that was never tested", () => {
    assert.equal(inPicker(router({ lastProbe: null })), false);
    assert.equal(isConfigured(router({ lastProbe: null })), false);
  });

  it("hides a router whose last test failed", () => {
    const failed = router({ lastProbe: { ok: false, at: Date.now(), detail: "Could not reach the endpoint.", models: [] } });
    assert.equal(isHealthy(failed), false);
    assert.equal(inPicker(failed), false);
    assert.deepEqual(pickerColumns([failed]), []);
  });

  it("hides a router with no models", () => {
    assert.equal(inPicker(router({ models: [] })), false);
  });

  it("reports why a router is missing from the view", () => {
    const view = toView(router({ enabled: false }), "lmstudio");
    assert.equal(view.inPicker, false);
    assert.equal(view.configured, true);
    assert.equal(view.healthy, true);
    assert.equal(view.active, true);
  });
});

describe("providers.json", () => {
  it("drops entries it cannot trust", () => {
    const file = normalizeProvidersFile({
      activeId: "gone",
      routers: [
        { id: "Bad Id", baseUrl: "http://127.0.0.1:1/v1" },
        { id: "file", baseUrl: "file:///etc/passwd" },
        { id: "ok", kind: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1", enabled: true, models: ["a"] },
      ],
    });
    assert.deepEqual(
      file.routers.map((r) => r.id),
      ["ok"],
    );
    // An active id naming no usable router falls back to Meta.
    assert.equal(file.activeId, null);
  });

  it("keeps an active id only for an enabled router", () => {
    const enabled = normalizeProvidersFile({
      activeId: "ok",
      routers: [{ id: "ok", kind: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1", enabled: true }],
    });
    assert.equal(enabled.activeId, "ok");
    const disabled = normalizeProvidersFile({
      activeId: "ok",
      routers: [{ id: "ok", kind: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1", enabled: false }],
    });
    assert.equal(disabled.activeId, null);
  });

  it("backs the old file up before overwriting it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "muse-providers-"));
    try {
      const store = new RouterStore(join(dir, "providers.json"));
      const first = normalizeProvidersFile({
        activeId: null,
        routers: [{ id: "lmstudio", kind: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1", enabled: true }],
      });
      await store.save(first);
      const second = { ...first, activeId: null, routers: [] };
      await store.save(second);
      const backup = JSON.parse(await readFile(join(dir, "providers.json.bak"), "utf8")) as { routers: unknown[] };
      assert.equal(backup.routers.length, 1);
      const names = await readdir(dir);
      assert.deepEqual(names.sort(), ["providers.json", "providers.json.bak"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Responses to Chat Completions translation", () => {
  it("maps instructions, roles and tool results", () => {
    const messages = toChatMessages({
      instructions: "be brief",
      input: [
        { type: "message", role: "developer", content: "dev note" },
        { type: "message", role: "user", content: "hello" },
        { type: "function_call", name: "muse.read_file", arguments: "{\"path\":\"a\"}", call_id: "c1" },
        { type: "function_call_output", call_id: "c1", output: "file body" },
      ],
    });
    assert.deepEqual(
      messages.map((m) => m.role),
      ["system", "system", "user", "assistant", "tool"],
    );
    assert.equal(messages[0]?.content, "be brief");
    assert.equal(messages[4]?.tool_call_id, "c1");
    assert.equal(messages[4]?.content, "file body");
  });

  it("flattens typed content parts", () => {
    const messages = toChatMessages({
      input: [{ type: "message", role: "user", content: [{ type: "input_text", text: "part one" }, { type: "input_text", text: " two" }] }],
    });
    assert.equal(messages[0]?.content, "part one two");
  });

  it("flattens namespaced tools to namespaced function names", () => {
    const tools = toChatTools([
      {
        type: "namespace",
        name: "muse",
        tools: [
          { type: "function", name: "read_file", description: "read", parameters: { type: "object" } },
          { type: "function", name: "search" },
        ],
      },
    ]);
    assert.deepEqual(
      tools.map((t) => t.function.name),
      ["muse.read_file", "muse.search"],
    );
    assert.equal(tools[0]?.function.description, "read");
  });

  it("resolves a router model, and maps a Meta id onto the router's own", () => {
    const target = { providerId: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1", apiKey: null, apiKeyEnv: [], headers: {}, body: {}, modelOverrides: {}, activeVariant: null, fallbackModel: "qwen", models: ["qwen", "llama"] };
    assert.equal(resolveUpstreamModel("llama", target), "llama");
    assert.equal(resolveUpstreamModel("muse-spark-1.3", target), "qwen");
    assert.equal(resolveUpstreamModel("muse-spark-1.3-contributor", target), "qwen");
  });
});

function target(baseUrl: string, patch: Partial<AdapterTarget> = {}): AdapterTarget {
  return {
    providerId: "lmstudio",
    baseUrl,
    apiKey: null,
    apiKeyEnv: [],
    headers: {},
    body: {},
    modelOverrides: {},
    activeVariant: null,
    fallbackModel: "qwen2.5-coder-7b",
    models: ["qwen2.5-coder-7b"],
    ...patch,
  };
}

async function postResponses(port: number, body: unknown): Promise<{ status: number; text: string }> {
  const response = await fetch(`http://127.0.0.1:${port}/responses`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, text: await response.text() };
}

/** A fake LM Studio: answers /v1/models and streams one Chat Completions reply. */
async function fakeUpstream(
  text: string,
  opts?: { jsonChat?: boolean; modelsBody?: unknown },
): Promise<{ server: Server; baseUrl: string; seen: Record<string, unknown>[]; seenHeaders: Array<Record<string, string | string[] | undefined>> }> {
  const seen: Record<string, unknown>[] = [];
  const seenHeaders: Array<Record<string, string | string[] | undefined>> = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk.toString()));
    req.on("end", () => {
      seenHeaders.push({ ...(req.headers as Record<string, string | string[] | undefined>) });
      if ((req.url ?? "").includes("/models")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(opts?.modelsBody ?? { data: [{ id: "qwen2.5-coder-7b" }, { id: "llama-3.2-3b" }] }));
        return;
      }
      seen.push(JSON.parse(body) as Record<string, unknown>);
      if (opts?.jsonChat) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: text, tool_calls: [{ id: "c1", function: { name: "muse.read_file", arguments: "{\"path\":\"a\"}" } }] } }],
            usage: { prompt_tokens: 3, completion_tokens: 4 },
          }),
        );
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const piece of [text.slice(0, 1), text.slice(1)]) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 7, completion_tokens: 2 } })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as AddressInfo).port;
  return { server, baseUrl: `http://127.0.0.1:${port}/v1`, seen, seenHeaders };
}

describe("the adapter", () => {
  it("turns a Muse request into a streamed Chat Completions answer", async () => {
    const upstream = await fakeUpstream("OK");
    const adapter = new ProviderAdapter();
    try {
      const port = await adapter.start();
      adapter.setTarget({
        providerId: "lmstudio",
        baseUrl: upstream.baseUrl,
        apiKey: null,
        apiKeyEnv: [],
        headers: {},
        body: {},
        modelOverrides: {},
        activeVariant: null,
        fallbackModel: "qwen2.5-coder-7b",
        models: ["qwen2.5-coder-7b"],
      });
      const response = await fetch(`http://127.0.0.1:${port}/responses`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "muse-spark-1.3",
          instructions: "be brief",
          input: [{ type: "message", role: "user", content: "reply with exactly OK" }],
          stream: true,
          tools: [{ type: "namespace", name: "muse", tools: [{ type: "function", name: "read_file" }] }],
        }),
      });
      assert.equal(response.status, 200);
      const stream = await response.text();
      assert.match(stream, /event: response\.created/);
      assert.match(stream, /"delta":"O"/);
      assert.match(stream, /"delta":"K"/);
      assert.match(stream, /event: response\.completed/);
      assert.match(stream, /"text":"OK"/);

      const sent = upstream.seen[0] as Record<string, unknown>;
      assert.equal(sent["model"], "qwen2.5-coder-7b");
      assert.equal(sent["stream"], true);
      assert.deepEqual(
        (sent["messages"] as { role: string }[]).map((m) => m.role),
        ["system", "user"],
      );
      const tools = sent["tools"] as { function: { name: string } }[];
      assert.equal(tools[0]?.function.name, "muse.read_file");
    } finally {
      await adapter.stop();
      upstream.server.close();
    }
  });

  it("answers whole when upstream ignores stream: true", async () => {
    const upstream = await fakeUpstream("OK", { jsonChat: true });
    const adapter = new ProviderAdapter();
    try {
      const port = await adapter.start();
      adapter.setTarget({
        providerId: "lmstudio",
        baseUrl: upstream.baseUrl,
        apiKey: null,
        apiKeyEnv: [],
        headers: {},
        body: {},
        modelOverrides: {},
        activeVariant: null,
        fallbackModel: "qwen2.5-coder-7b",
        models: ["qwen2.5-coder-7b"],
      });
      const response = await fetch(`http://127.0.0.1:${port}/responses`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "muse-spark-1.3",
          input: [{ type: "message", role: "user", content: "hi" }],
          stream: true,
        }),
      });
      assert.equal(response.status, 200);
      const stream = await response.text();
      assert.match(stream, /event: response\.completed/);
      assert.match(stream, /"text":"OK"/);
      assert.match(stream, /muse\.read_file/);
      assert.match(stream, /"input_tokens":3/);
      assert.match(stream, /"output_tokens":4/);
      // One POST, which asked for streaming: the JSON body is read from it, not retried.
      assert.equal(upstream.seen.length, 1);
      assert.equal((upstream.seen[0] as Record<string, unknown>)["stream"], true);
    } finally {
      await adapter.stop();
      upstream.server.close();
    }
  });

  it("refuses when no router is active instead of forwarding", async () => {
    const adapter = new ProviderAdapter();
    try {
      const port = await adapter.start();
      adapter.setTarget(null);
      const response = await fetch(`http://127.0.0.1:${port}/responses`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: "x", input: [] }),
      });
      const stream = await response.text();
      assert.match(stream, /response\.failed/);
      assert.match(stream, /no_router/);
    } finally {
      await adapter.stop();
    }
  });

  it("lists the router's models for Muse's catalog call", async () => {
    const adapter = new ProviderAdapter();
    try {
      const port = await adapter.start();
      adapter.setTarget({ providerId: "lmstudio", baseUrl: "http://127.0.0.1:1/v1", apiKey: null, apiKeyEnv: [], headers: {}, body: {}, modelOverrides: {}, activeVariant: null, fallbackModel: "a", models: ["a", "b"] });
      const response = await fetch(`http://127.0.0.1:${port}/muse-code/models`);
      const body = (await response.json()) as { models: { id: string }[] };
      assert.deepEqual(
        body.models.map((m) => m.id),
        ["a", "b"],
      );
    } finally {
      await adapter.stop();
    }
  });
});

describe("the provider service", () => {
  it("refuses to activate a router that was never tested", async () => {
    const service = new ProvidersService({ dataDir: null });
    await service.hydrate();
    // No routers at all: switching to an unknown id is a 404-shaped refusal.
    await assert.rejects(() => service.switchTo("lmstudio"), /No router with that id/);
    // Meta is always available.
    const view = await service.switchTo(null);
    assert.equal(view.activeId, null);
    assert.equal(view.meta, true);
  });

  it("saves a router only after the endpoint answered with models", async () => {
    const dir = await mkdtemp(join(tmpdir(), "muse-providers-"));
    const upstream = await fakeUpstream("OK");
    try {
      const service = new ProvidersService({ dataDir: dir });
      const saved = await service.upsert({
        id: "lmstudio",
        kind: "lmstudio",
        name: "LM Studio",
        baseUrl: upstream.baseUrl,
        enabled: true,
      });
      assert.equal(saved.configured, true);
      assert.deepEqual(saved.models, ["qwen2.5-coder-7b", "llama-3.2-3b"]);
      assert.equal(saved.inPicker, true);
      const view = await service.view();
      assert.deepEqual(
        view.columns.map((c) => c.providerId),
        ["lmstudio"],
      );
      const stored = JSON.parse(await readFile(join(dir, "providers.json"), "utf8")) as { routers: unknown[] };
      assert.equal(stored.routers.length, 1);
    } finally {
      upstream.server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("probes endpoints that list models as a raw array", async () => {
    const dir = await mkdtemp(join(tmpdir(), "muse-providers-"));
    const upstream = await fakeUpstream("OK", { modelsBody: [{ id: "a" }, { id: "b" }] });
    try {
      const service = new ProvidersService({ dataDir: dir });
      const saved = await service.upsert({ id: "odd", kind: "openai-compatible", baseUrl: upstream.baseUrl, enabled: true });
      assert.equal(saved.configured, true);
      assert.deepEqual(saved.models, ["a", "b"]);
    } finally {
      upstream.server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("removes a router from the picker when it is deleted", async () => {
    const dir = await mkdtemp(join(tmpdir(), "muse-providers-"));
    const upstream = await fakeUpstream("OK");
    try {
      const service = new ProvidersService({ dataDir: dir });
      await service.upsert({ id: "lmstudio", kind: "lmstudio", baseUrl: upstream.baseUrl, enabled: true });
      assert.equal((await service.columns()).length, 1);
      await service.remove("lmstudio");
      assert.deepEqual(await service.columns(), []);
      assert.equal((await service.view()).activeId, null);
    } finally {
      upstream.server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("records a failed probe and keeps the router out of the picker", async () => {
    const dir = await mkdtemp(join(tmpdir(), "muse-providers-"));
    try {
      await writeFile(join(dir, "providers.json"), JSON.stringify({ schemaVersion: 1, activeId: null, routers: [] }), "utf8");
      const service = new ProvidersService({ dataDir: dir });
      const saved = await service.upsert({
        id: "dead",
        kind: "openai-compatible",
        baseUrl: "http://127.0.0.1:9/v1",
        enabled: true,
      });
      assert.equal(saved.configured, false);
      assert.equal(saved.inPicker, false);
      assert.match(saved.lastProbe?.detail ?? "", /Could not reach|did not answer/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("overlay validation", () => {
  it("keeps clean env names and drops the rest", () => {
    assert.deepEqual(normalizeApiKeyEnv(["A", "B", "A", "has space", "x".repeat(65)]), {
      value: ["A", "B"],
      problems: ["Ignoring an env var name that is not a plain VARIABLE_NAME.", "Ignoring an env var name that is not a plain VARIABLE_NAME."],
    });
    assert.deepEqual(normalizeApiKeyEnv(undefined), { value: [], problems: [] });
    assert.deepEqual(normalizeApiKeyEnv("NOPE").problems.length, 1);
  });

  it("refuses Authorization headers and caps the rest", () => {
    const headers: Record<string, unknown> = { "X-Title": "t" };
    for (let i = 0; i < 25; i++) {
      headers[`X-H${i}`] = "v";
    }
    const parsed = normalizeHeaderMap({ ...headers, Authorization: "x", "bad name": "y", big: "z".repeat(3000) });
    assert.equal(parsed.value["X-Title"], "t");
    assert.equal(parsed.value["Authorization"], undefined);
    assert.equal(Object.keys(parsed.value).length, 20);
    assert.ok(parsed.problems.some((p) => p.includes("Authorization")));
  });

  it("accepts nested body JSON within budget and refuses the rest", () => {
    assert.deepEqual(normalizeBodyMap({ reasoning_effort: "low", thinking: { budget: 5 } }).problems, []);
    assert.ok(normalizeBodyMap([{ nope: true }]).problems.length > 0);
    assert.ok(normalizeBodyMap({ ["k".repeat(65)]: 1 }).problems.length > 0);
    assert.ok(normalizeBodyMap(JSON.parse('{"__proto__":{"x":1}}')).problems.length > 0);
    assert.ok(normalizeBodyMap({ big: "x".repeat(9000) }).problems.length > 0);
  });

  it("validates a full model override and notes unknown fields", () => {
    const parsed = normalizeModelOverride({
      headers: { "X-T": "v" },
      body: { temperature: 0.2 },
      cost: { input: 1, output: 2 },
      limits: { context: 128000 },
      capabilities: { tools: false },
      variants: [{ id: "low", label: "Low", effort: "low", body: { reasoning_effort: "low" } }],
      wat: 1,
    });
    assert.equal(parsed.problems.length, 1);
    assert.match(parsed.problems[0] ?? "", /unknown override fields/);
    assert.equal(parsed.value.headers?.["X-T"], "v");
    assert.equal(parsed.value.capabilities?.tools, false);
    assert.equal(parsed.value.variants?.[0]?.id, "low");
  });

  it("refuses bad variants and caps override counts", () => {
    assert.ok(normalizeModelOverrides({ "": { cost: { input: 1, output: 1 } } }).problems.length > 0);
    const many: Record<string, unknown> = {};
    for (let i = 0; i < 120; i++) {
      many[`m${i}`] = { cost: { input: 1, output: 1 } };
    }
    const parsed = normalizeModelOverrides(many);
    assert.equal(Object.keys(parsed.value).length, 100);
    const variants = normalizeModelOverride({ variants: [{ id: "BAD ID", label: "x" }, { id: "ok", label: "" }, { id: "ok2", label: "L", effort: 5 }] });
    assert.deepEqual(variants.value.variants ?? [], []);
    assert.equal(variants.problems.length, 3);
  });
});

describe("providers file forward-compat", () => {
  it("fills defaults for files saved before the new fields", () => {
    const file = normalizeProvidersFile({ schemaVersion: 1, activeId: null, routers: [{ id: "a", kind: "lmstudio", baseUrl: "http://127.0.0.1:1/v1" }] });
    assert.deepEqual(file.routers[0]?.apiKeyEnv, []);
    assert.deepEqual(file.routers[0]?.headers, {});
    assert.deepEqual(file.routers[0]?.body, {});
    assert.deepEqual(file.routers[0]?.modelOverrides, {});
    assert.equal(file.activeVariant, null);
  });

  it("keeps new fields and clears a variant that names no router", () => {
    const file = normalizeProvidersFile({
      schemaVersion: 1,
      activeId: null,
      activeVariant: { routerId: "ghost", modelId: "m", variantId: "v" },
      routers: [{ id: "a", kind: "lmstudio", baseUrl: "http://127.0.0.1:1/v1", apiKeyEnv: ["K"], headers: { "X-T": "v" } }],
    });
    assert.deepEqual(file.routers[0]?.apiKeyEnv, ["K"]);
    assert.equal(file.routers[0]?.headers["X-T"], "v");
    assert.equal(file.activeVariant, null);
  });
});

describe("router views", () => {
  it("never echoes the key and flags it instead", () => {
    const view = toView(router({ apiKey: "secret" }), null);
    assert.equal("apiKey" in view, false);
    assert.equal(view.hasKey, true);
    assert.equal(toView(router({ apiKey: null }), null).hasKey, false);
  });

  it("enriches picker models from the catalog and overrides", () => {
    const columns = pickerColumns([
      router({ models: ["gpt-4o", "mystery-model"], modelOverrides: { "mystery-model": { cost: { input: 1, output: 2 } } } }),
    ]);
    const known = columns[0]?.models.find((m) => m.id === "gpt-4o");
    assert.equal(known?.cost?.input, 2.5);
    assert.equal(known?.contextLimit, 128000);
    assert.equal(known?.capabilities.tools, true);
    const custom = columns[0]?.models.find((m) => m.id === "mystery-model");
    assert.equal(custom?.cost?.input, 1);
    assert.equal(custom?.contextLimit, null);
    assert.deepEqual(custom?.variants, []);
  });
});

describe("upsert merge", () => {
  it("a toggle keeps the key, env names and overlays", async () => {
    const dir = await mkdtemp(join(tmpdir(), "muse-providers-"));
    const upstream = await fakeUpstream("ok");
    try {
      const service = new ProvidersService({ dataDir: dir });
      const saved = await service.upsert({
        id: "r",
        kind: "openai-compatible",
        baseUrl: upstream.baseUrl,
        apiKey: "k1",
        apiKeyEnv: ["ENV_K"],
        headers: { "X-T": "v" },
        body: { temperature: 0.2 },
        modelOverrides: { "qwen2.5-coder-7b": { cost: { input: 1, output: 2 } } },
        enabled: true,
      });
      assert.equal(saved.configured, true);
      const toggled = await service.upsert({ id: "r", enabled: false });
      assert.equal(toggled.enabled, false);
      const file = JSON.parse(await readFile(join(dir, "providers.json"), "utf8")) as { routers: RouterProfile[] };
      const stored = file.routers[0]!;
      assert.equal(stored.apiKey, "k1");
      assert.deepEqual(stored.apiKeyEnv, ["ENV_K"]);
      assert.equal(stored.headers["X-T"], "v");
      assert.equal((stored.body["temperature"] as number), 0.2);
      assert.equal(stored.modelOverrides["qwen2.5-coder-7b"]?.cost?.input, 1);
    } finally {
      upstream.server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("an explicit empty key clears it, and bad overlays refuse the save", async () => {
    const dir = await mkdtemp(join(tmpdir(), "muse-providers-"));
    const upstream = await fakeUpstream("ok");
    try {
      const service = new ProvidersService({ dataDir: dir });
      await service.upsert({ id: "r", kind: "openai-compatible", baseUrl: upstream.baseUrl, apiKey: "k1", enabled: true });
      const cleared = await service.upsert({ id: "r", apiKey: "" });
      assert.equal(cleared.hasKey, false);
      await assert.rejects(service.upsert({ id: "r", headers: { Authorization: "x" } }), /Authorization/);
      await assert.rejects(service.upsert({ id: "r", apiKeyEnv: ["has space"] }), /Env keys/);
      const view = await service.view();
      assert.equal(view.routers[0]?.hasKey, false);
    } finally {
      upstream.server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("switchVariant", () => {
  it("selects, clears and refuses unknown variants", async () => {
    const dir = await mkdtemp(join(tmpdir(), "muse-providers-"));
    try {
      await writeFile(
        join(dir, "providers.json"),
        JSON.stringify({ schemaVersion: 1, activeId: null, activeVariant: null, routers: [{ id: "r", kind: "openai-compatible", baseUrl: "http://127.0.0.1:1/v1", enabled: true, models: ["o3", "plain"] }] }),
        "utf8",
      );
      const service = new ProvidersService({ dataDir: dir });
      const set = await service.switchVariant({ routerId: "r", modelId: "o3", variantId: "high" });
      assert.deepEqual(set.activeVariant, { routerId: "r", modelId: "o3", variantId: "high" });
      await assert.rejects(service.switchVariant({ routerId: "r", modelId: "o3", variantId: "nope" }), /No such router model variant/);
      await assert.rejects(service.switchVariant({ routerId: "r", modelId: "plain", variantId: "high" }), /No such router model variant/);
      const cleared = await service.switchVariant(null);
      assert.equal(cleared.activeVariant, null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("adapter overlays and gates", () => {
  it("merges overlay bodies under computed fields and strips protocol keys", async () => {
    const upstream = await fakeUpstream("ok");
    const adapter = new ProviderAdapter();
    try {
      const port = await adapter.start();
      adapter.setTarget(
        target(upstream.baseUrl, {
          body: { reasoning_effort: "low", model: "evil", stream: false, max_tokens: 1 },
          modelOverrides: { "qwen2.5-coder-7b": { body: { temperature: 0.2 } } },
        }),
      );
      const reply = await postResponses(port, { model: "muse-spark-1.3", input: [{ type: "message", role: "user", content: "hi" }], stream: true });
      assert.equal(reply.status, 200);
      assert.match(reply.text, /event: response\.completed/);
      const sent = upstream.seen[0]!;
      assert.equal(sent["model"], "qwen2.5-coder-7b");
      assert.equal(sent["stream"], true);
      assert.equal(sent["reasoning_effort"], "low");
      assert.equal(sent["temperature"], 0.2);
      assert.equal(sent["max_tokens"], undefined);
    } finally {
      await adapter.stop();
      upstream.server.close();
    }
  });

  it("sends provider and model headers upstream", async () => {
    const upstream = await fakeUpstream("ok");
    const adapter = new ProviderAdapter();
    try {
      const port = await adapter.start();
      adapter.setTarget(
        target(upstream.baseUrl, {
          headers: { "X-Provider": "p" },
          modelOverrides: { "qwen2.5-coder-7b": { headers: { "X-Model": "m" } } },
        }),
      );
      await postResponses(port, { model: "muse-spark-1.3", input: [{ type: "message", role: "user", content: "hi" }], stream: true });
      const headers = upstream.seenHeaders[upstream.seenHeaders.length - 1]!;
      assert.equal(headers["x-provider"], "p");
      assert.equal(headers["x-model"], "m");
    } finally {
      await adapter.stop();
      upstream.server.close();
    }
  });

  it("refuses tool turns for models that declare no tools, without calling upstream", async () => {
    const upstream = await fakeUpstream("ok");
    const adapter = new ProviderAdapter();
    try {
      const port = await adapter.start();
      adapter.setTarget(target(upstream.baseUrl, { modelOverrides: { "qwen2.5-coder-7b": { capabilities: { tools: false } } } }));
      const reply = await postResponses(port, {
        model: "muse-spark-1.3",
        input: [{ type: "message", role: "user", content: "hi" }],
        tools: [{ type: "function", name: "muse.read_file", parameters: {} }],
        stream: true,
      });
      assert.equal(reply.status, 200);
      assert.match(reply.text, /unsupported_tools/);
      assert.match(reply.text, /does not support tools/);
      assert.equal(upstream.seen.length, 0);
    } finally {
      await adapter.stop();
      upstream.server.close();
    }
  });

  it("lets tool-free turns through on a no-tools model", async () => {
    const upstream = await fakeUpstream("ok");
    const adapter = new ProviderAdapter();
    try {
      const port = await adapter.start();
      adapter.setTarget(target(upstream.baseUrl, { modelOverrides: { "qwen2.5-coder-7b": { capabilities: { tools: false } } } }));
      const reply = await postResponses(port, { model: "muse-spark-1.3", input: [{ type: "message", role: "user", content: "hi" }], stream: true });
      assert.equal(reply.status, 200);
      assert.match(reply.text, /event: response\.completed/);
      assert.equal(upstream.seen.length, 1);
    } finally {
      await adapter.stop();
      upstream.server.close();
    }
  });

  it("applies the active variant body only to its own model", async () => {
    const upstream = await fakeUpstream("ok");
    const adapter = new ProviderAdapter();
    try {
      const port = await adapter.start();
      adapter.setTarget(
        target(upstream.baseUrl, {
          models: ["o3", "plain"],
          fallbackModel: "plain",
          activeVariant: { modelId: "o3", variantId: "high" },
        }),
      );
      await postResponses(port, { model: "o3", input: [{ type: "message", role: "user", content: "hi" }], stream: true });
      assert.equal((upstream.seen[0] as Record<string, unknown>)["reasoning_effort"], "high");
      await postResponses(port, { model: "plain", input: [{ type: "message", role: "user", content: "hi" }], stream: true });
      assert.equal((upstream.seen[1] as Record<string, unknown>)["reasoning_effort"], undefined);
    } finally {
      await adapter.stop();
      upstream.server.close();
    }
  });

  it("takes the key from env when none is saved, explicit first", async () => {
    const upstream = await fakeUpstream("ok");
    const adapter = new ProviderAdapter();
    process.env.MCPROBE_TEST_KEY = "env-secret";
    try {
      const port = await adapter.start();
      adapter.setTarget(target(upstream.baseUrl, { apiKeyEnv: ["MCPROBE_TEST_KEY"] }));
      await postResponses(port, { model: "muse-spark-1.3", input: [{ type: "message", role: "user", content: "hi" }], stream: true });
      assert.equal(upstream.seenHeaders[upstream.seenHeaders.length - 1]?.["authorization"], "Bearer env-secret");
      adapter.setTarget(target(upstream.baseUrl, { apiKey: "explicit", apiKeyEnv: ["MCPROBE_TEST_KEY"] }));
      await postResponses(port, { model: "muse-spark-1.3", input: [{ type: "message", role: "user", content: "hi" }], stream: true });
      assert.equal(upstream.seenHeaders[upstream.seenHeaders.length - 1]?.["authorization"], "Bearer explicit");
    } finally {
      delete process.env.MCPROBE_TEST_KEY;
      await adapter.stop();
      upstream.server.close();
    }
  });
});

describe("probe auth", () => {
  it("sends overlay headers and the env key on the models probe", async () => {
    const upstream = await fakeUpstream("ok");
    process.env.MCPROBE_TEST_KEY = "env-secret";
    try {
      const probe = await fetchRouterModels({ baseUrl: upstream.baseUrl, apiKey: null, apiKeyEnv: ["MCPROBE_TEST_KEY"], headers: { "X-Probe": "p" } });
      assert.equal(probe.ok, true);
      assert.equal(upstream.seenHeaders[0]?.["authorization"], "Bearer env-secret");
      assert.equal(upstream.seenHeaders[0]?.["x-probe"], "p");
    } finally {
      delete process.env.MCPROBE_TEST_KEY;
      upstream.server.close();
    }
  });
});
