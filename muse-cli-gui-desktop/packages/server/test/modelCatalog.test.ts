import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { catalogEntry, resolveModel } from "../src/modelCatalog.js";

describe("catalogEntry", () => {
  it("matches exact ids", () => {
    assert.equal(catalogEntry("gpt-4o")?.cost?.input, 2.5);
    assert.equal(catalogEntry("gpt-4o")?.limits?.context, 128000);
  });

  it("matches dated, tagged and pinned ids against prefix rules", () => {
    assert.equal(catalogEntry("gpt-4o-2024-11-20")?.cost?.input, 2.5);
    assert.equal(catalogEntry("qwen3:8b")?.description, "Alibaba Qwen3 family (also served locally via Ollama).");
    assert.equal(catalogEntry("qwen3@q4")?.limits?.context, 131072);
  });

  it("prefers the longest prefix rule", () => {
    // Dated snapshots inherit the family price; the longer stem wins for minis.
    assert.equal(catalogEntry("gpt-4o-mini-2024-07-18")?.cost?.input, 0.15);
    assert.equal(catalogEntry("qwen-turbo-abc")?.cost?.input, 0.05);
    assert.equal(catalogEntry("o3-mini")?.cost?.input, 1.1);
  });

  it("returns null for unknown ids without guessing", () => {
    assert.equal(catalogEntry("mystery-model"), null);
    // o-family entries stay exact-only: a dated mini must never inherit full price.
    assert.equal(catalogEntry("o3-2025-04-16"), null);
  });
});

describe("resolveModel", () => {
  it("fills catalog data and open capabilities for known models", () => {
    const resolved = resolveModel("gpt-4o");
    assert.equal(resolved.cost?.input, 2.5);
    assert.deepEqual(resolved.capabilities, { tools: true, temperature: true, reasoning: true });
    assert.deepEqual(resolved.variants, []);
    assert.deepEqual(resolved.headers, {});
  });

  it("leaves unknown models blank but capable, like before", () => {
    const resolved = resolveModel("mystery-model");
    assert.equal(resolved.cost, null);
    assert.deepEqual(resolved.capabilities, { tools: true, temperature: true, reasoning: true });
    assert.equal(resolved.description, null);
  });

  it("lets per-model overrides replace catalog fields", () => {
    const resolved = resolveModel("gpt-4o", {
      cost: { input: 1, output: 2 },
      capabilities: { tools: false },
      variants: [{ id: "x", label: "X" }],
    });
    assert.equal(resolved.cost?.input, 1);
    assert.equal(resolved.capabilities.tools, false);
    assert.equal(resolved.capabilities.temperature, true);
    assert.deepEqual(
      resolved.variants.map((v) => v.id),
      ["x"],
    );
  });

  it("merges provider defaults under per-model headers and bodies", () => {
    const resolved = resolveModel(
      "m",
      { headers: { B: "model" }, body: { b: 2 } },
      { headers: { A: "provider", B: "provider" }, body: { a: 1, b: 1 } },
    );
    assert.deepEqual(resolved.headers, { A: "provider", B: "model" });
    assert.deepEqual(resolved.body, { a: 1, b: 2 });
  });

  it("exposes catalog variants with their bodies", () => {
    const resolved = resolveModel("o3");
    assert.deepEqual(
      resolved.variants.map((v) => v.id),
      ["low", "medium", "high"],
    );
    assert.equal((resolved.variants[2]?.body as Record<string, unknown> | undefined)?.["reasoning_effort"], "high");
  });
});
