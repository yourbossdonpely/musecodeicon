import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pruneStaleFrontendAssets } from "../src/frontendAssets.js";

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

describe("stale frontend asset pruning", () => {
  it("keeps referenced bundles (including lazy chunks) and removes orphans", async () => {
    const dir = await mkdtemp(join(tmpdir(), "musecodeicon-frontend-"));
    const assets = join(dir, "assets");
    await mkdir(assets, { recursive: true });
    await writeFile(
      join(dir, "index.html"),
      '<script type="module" src="/assets/index-abc123.js"></script><link rel="stylesheet" href="/assets/index-def456.css">',
    );
    await writeFile(join(assets, "index-abc123.js"), 'import("./chunk-lazy789.js");');
    await writeFile(join(assets, "index-def456.css"), "body{}");
    await writeFile(join(assets, "chunk-lazy789.js"), "export const lazy = 1;");
    await writeFile(join(assets, "index-old000.js"), "dead bundle from two upgrades ago");
    await writeFile(join(assets, "index-old111.css"), ".dead{}");

    const result = await pruneStaleFrontendAssets(dir);
    assert.equal(result.removed, 2);
    assert.ok(await exists(join(assets, "index-abc123.js")), "entry bundle kept");
    assert.ok(await exists(join(assets, "chunk-lazy789.js")), "lazy chunk kept via the entry bundle");
    assert.ok(await exists(join(assets, "index-def456.css")), "stylesheet kept");
    assert.ok(!(await exists(join(assets, "index-old000.js"))), "orphan bundle removed");
    assert.ok(!(await exists(join(assets, "index-old111.css"))), "orphan stylesheet removed");
  });

  it("does nothing outside a shipped frontend build", async () => {
    const dir = await mkdtemp(join(tmpdir(), "musecodeicon-notfrontend-"));
    const assets = join(dir, "assets");
    await mkdir(assets, { recursive: true });
    await writeFile(join(assets, "keep-me.js"), "not referenced, but no index.html marks this folder as ours");
    const result = await pruneStaleFrontendAssets(dir);
    assert.equal(result.removed, 0);
    assert.ok(await exists(join(assets, "keep-me.js")));
  });

  it("tolerates a missing assets folder", async () => {
    const dir = await mkdtemp(join(tmpdir(), "musecodeicon-empty-"));
    await writeFile(join(dir, "index.html"), "<html></html>");
    assert.deepEqual(await pruneStaleFrontendAssets(dir), { removed: 0 });
  });
});
