import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseProviders, parseRouter } from "../src/client.js";

describe("parseProviders", () => {
  it("reads enriched columns and the active variant", () => {
    const snapshot = parseProviders({
      activeId: "r",
      activeVariant: { routerId: "r", modelId: "o3", variantId: "high" },
      routers: [],
      columns: [
        {
          providerId: "r",
          name: "R",
          kind: "openai-compatible",
          models: [
            {
              id: "o3",
              description: "Reasoning model.",
              cost: { input: 2, output: 8 },
              contextLimit: 200000,
              outputLimit: 100000,
              capabilities: { tools: true, temperature: true, reasoning: true },
              variants: [{ id: "high", label: "High reasoning", effort: "high" }],
            },
          ],
        },
      ],
    });
    assert.deepEqual(snapshot.activeVariant, { routerId: "r", modelId: "o3", variantId: "high" });
    const model = snapshot.columns[0]?.models[0];
    assert.equal(model?.id, "o3");
    assert.equal(model?.cost?.input, 2);
    assert.equal(model?.contextLimit, 200000);
    assert.equal(model?.variants[0]?.effort, "high");
  });

  it("still reads plain string columns and drops malformed rows", () => {
    const snapshot = parseProviders({
      activeId: null,
      routers: [],
      columns: [{ providerId: "r", name: "R", kind: "openai-compatible", models: ["a", 42, { id: "b" }, {}] }],
    });
    const ids = snapshot.columns[0]?.models.map((m) => m.id);
    assert.deepEqual(ids, ["a", "b"]);
    assert.equal(snapshot.columns[0]?.models[0]?.cost, null);
    assert.equal(snapshot.activeVariant, null);
  });
});

describe("parseRouter", () => {
  it("reads the new fields and never the key", () => {
    const router = parseRouter({
      id: "r",
      name: "R",
      kind: "openai-compatible",
      baseUrl: "http://127.0.0.1:1/v1",
      enabled: true,
      apiKey: "should-never-arrive",
      apiKeyEnv: ["K", 7],
      hasKey: true,
      headers: { "X-T": "v", bad: 7 },
      body: { temperature: 0.2 },
      modelOverrides: { m: { cost: { input: 1, output: 2 }, capabilities: { tools: false } } },
      models: ["m"],
      configured: true,
      healthy: true,
      active: false,
      inPicker: true,
      lastProbe: { ok: true, at: 1, detail: "ok" },
    });
    assert.ok(router);
    assert.equal("apiKey" in router, false);
    assert.equal(router.hasKey, true);
    assert.deepEqual(router?.apiKeyEnv, ["K"]);
    assert.equal(router?.headers["X-T"], "v");
    assert.equal(router?.body["temperature"], 0.2);
    assert.equal(router?.modelOverrides["m"]?.capabilities?.tools, false);
  });
});
