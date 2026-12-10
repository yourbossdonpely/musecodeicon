import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { INDEX_TTL_MS, SkillIndex } from "../src/skillIndex.js";

async function warmCache() {
  const dir = await mkdtemp(join(tmpdir(), "musecodeicon-skillindex-"));
  const skills = join(dir, "skills");
  await mkdir(join(skills, "demo"), { recursive: true });
  await writeFile(join(skills, "demo", "SKILL.md"), "---\nname: demo\ndescription: Demo skill\n---\nBody.\n");
  const cacheFile = join(dir, "index.json");
  const warm = new SkillIndex({ dirs: () => [skills], cacheFile });
  await warm.ensure();
  await warm.settle();
  return { skills, cacheFile };
}

describe("skill index cache", () => {
  it("ignores a cache missing the fields the scan consults", async () => {
    const { skills, cacheFile } = await warmCache();
    const cached = JSON.parse(await readFile(cacheFile, "utf8")) as Record<string, unknown>;
    delete cached["dirs"];
    delete cached["indexedAt"];
    await writeFile(cacheFile, JSON.stringify(cached));
    const index = new SkillIndex({ dirs: () => [skills], cacheFile });
    const status = await index.ensure();
    assert.equal(status.state, "scanning", "a partial cache never serves; a fresh scan starts");
    await index.settle();
  });

  it("reuses a complete cache without rescanning", async () => {
    const { skills, cacheFile } = await warmCache();
    const index = new SkillIndex({ dirs: () => [skills], cacheFile });
    const status = await index.ensure();
    assert.equal(status.state, "ready");
    assert.equal(status.complete, true);
  });

  it("hashes each SKILL.md as scanned so clients can spot changed versions", async () => {
    const { skills, cacheFile } = await warmCache();
    const index = new SkillIndex({ dirs: () => [skills], cacheFile });
    await index.ensure();
    await index.settle();
    const text = await readFile(join(skills, "demo", "SKILL.md"), "utf8");
    const want = createHash("sha256").update(text, "utf8").digest("hex");
    assert.equal(index.search("demo", 0, 10)?.skills[0]?.hash, want);
  });

  it("does not rescan an unchanged library on the old fifteen-minute timer", async () => {
    const { skills, cacheFile } = await warmCache();
    const cached = JSON.parse(await readFile(cacheFile, "utf8")) as Record<string, unknown>;
    // Old enough to trip the previous fifteen-minute rule, far short of the daily refresh.
    cached["indexedAt"] = Date.now() - 16 * 60 * 1000;
    await writeFile(cacheFile, JSON.stringify(cached));
    const index = new SkillIndex({ dirs: () => [skills], cacheFile });
    assert.equal((await index.ensure()).state, "ready", "an unchanged library costs one readdir, not a rescan");
  });

  it("adds a folder installed outside the app without re-reading the others", async () => {
    const { skills, cacheFile } = await warmCache();
    await mkdir(join(skills, "added"), { recursive: true });
    await writeFile(join(skills, "added", "SKILL.md"), "---\nname: added\ndescription: Added later\n---\nBody.\n");
    // Editing an existing skill is the daily refresh's job; installing a folder is not.
    await writeFile(join(skills, "demo", "SKILL.md"), "---\nname: demo\ndescription: Edited on disk\n---\nBody.\n");
    const index = new SkillIndex({ dirs: () => [skills], cacheFile });
    assert.equal((await index.ensure()).state, "scanning", "a new folder starts an incremental scan");
    await index.settle();
    assert.equal(index.search("added", 0, 10)?.skills[0]?.id, "folder:added");
    assert.equal(index.search("demo", 0, 10)?.skills[0]?.description, "Demo skill", "the untouched folder kept its entry");
  });

  it("re-reads every folder on the daily refresh, so an edited skill is seen", async () => {
    const { skills, cacheFile } = await warmCache();
    const cached = JSON.parse(await readFile(cacheFile, "utf8")) as Record<string, unknown>;
    cached["indexedAt"] = Date.now() - INDEX_TTL_MS - 1000;
    await writeFile(cacheFile, JSON.stringify(cached));
    await writeFile(join(skills, "demo", "SKILL.md"), "---\nname: demo\ndescription: Edited on disk\n---\nBody.\n");
    const index = new SkillIndex({ dirs: () => [skills], cacheFile });
    assert.equal((await index.ensure()).state, "scanning", "a day-old index is refreshed in the background");
    await index.settle();
    assert.equal(index.search("demo", 0, 10)?.skills[0]?.description, "Edited on disk");
  });

  it("finds a skill by name before the index is built", async () => {
    const dir = await mkdtemp(join(tmpdir(), "musecodeicon-skillfind-"));
    const skills = join(dir, "skills");
    await mkdir(join(skills, "alsk1992-router"), { recursive: true });
    await writeFile(join(skills, "alsk1992-router", "SKILL.md"), "---\nname: router\ndescription: Route requests\n---\nBody.\n");
    const index = new SkillIndex({ dirs: () => [skills], cacheFile: null });
    // No `ensure()` first: the cold path reads likely folders directly.
    assert.equal((await index.find("router"))?.id, "folder:alsk1992-router");
    assert.equal((await index.find("folder:alsk1992-router"))?.name, "router");
    assert.equal(await index.find("missing"), null);
  });
});
