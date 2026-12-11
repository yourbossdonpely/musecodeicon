import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  META_CONTEXT_LIMIT,
  UNLISTED_MODELS,
  knownContextLimit,
  metaFamilyDescription,
  parseModelList,
} from "../src/client.js";

/**
 * The catalog drift guard (#8): every Meta model the picker can show must be describable,
 * and a chat model must carry Meta's context window. A new served model in a known family
 * passes by pattern; a new family fails here until it gets a note, instead of shipping a
 * blank picker row on release day.
 */
const MEDIA_MODELS = new Set(["sam-3.1", "muse-voice-transcribe-1.0", "muse-image-1.0"]);

describe("model catalog drift guard", () => {
  it("describes and windows every unlisted model", () => {
    for (const model of UNLISTED_MODELS) {
      assert.ok(model.description && model.description.trim().length > 0, `${model.modelId} has no picker note`);
      assert.ok(metaFamilyDescription(model.modelId), `${model.modelId} matches no family note`);
      if (MEDIA_MODELS.has(model.modelId)) {
        assert.equal(knownContextLimit(model.modelId), null, `${model.modelId} answers media, not tokens`);
      } else {
        assert.equal(knownContextLimit(model.modelId), META_CONTEXT_LIMIT, `${model.modelId} is a chat model`);
      }
    }
  });

  it("describes, windows and prices a hypothetical next version the catalog lists", () => {
    const options = parseModelList({
      models: [
        { modelId: "muse-spark-1.3" },
        { modelId: "muse-ember-1.2" },
        { modelId: "muse-wonder-1.1" },
        { modelId: "sam-3.2" },
      ],
    });
    const byId = new Map(options.map((o) => [o.modelId, o]));
    for (const id of ["muse-spark-1.3", "muse-ember-1.2", "muse-wonder-1.1", "sam-3.2"]) {
      const row = byId.get(id);
      assert.ok(row, `${id} missing from the picker`);
      assert.ok(row.description && row.description.length > 0, `${id} has no description`);
    }
    for (const id of ["muse-spark-1.3", "muse-ember-1.2", "muse-wonder-1.1"]) {
      assert.equal(byId.get(id)?.contextLimit, META_CONTEXT_LIMIT, `${id} context window`);
      assert.ok(byId.get(id)?.cost, `${id} falls back to its family price`);
    }
    assert.equal(byId.get("sam-3.2")?.contextLimit, null, "SAM answers media, not tokens");
  });

  it("lets a listed row win over the unlisted fallback, exactly once", () => {
    const options = parseModelList({
      models: [{ modelId: "muse-spark-1.3" }, { modelId: "muse-ember-1.1", displayLabel: "Catalog Ember" }],
    });
    const ember = options.filter((o) => o.modelId === "muse-ember-1.1");
    assert.equal(ember.length, 1);
    assert.equal(ember[0]?.displayLabel, "Catalog Ember");
  });
});
