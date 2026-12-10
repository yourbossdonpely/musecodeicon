import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { feedIdFor, pullFeed, removeFeedCache, type PulledFeed } from "../src/skillFeeds.js";

const SKILL_BODY = "---\nname: demo\ndescription: Demo skill\n---\nBody.\n";

interface FeedFile {
  status?: number;
  contentType?: string;
  body: string;
}

async function fakeFeed(files: Record<string, FeedFile>): Promise<{ server: Server; root: string }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x.test");
    const file = files[url.pathname];
    if (!file) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("missing");
      return;
    }
    res.writeHead(file.status ?? 200, { "content-type": file.contentType ?? "application/octet-stream" });
    res.end(file.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as AddressInfo).port;
  return { server, root: `http://127.0.0.1:${port}` };
}

async function withCache<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "musecodeicon-feeds-"));
  try {
    return await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("feedIdFor", () => {
  it("names a feed by its url, stably", () => {
    assert.equal(feedIdFor("https://example.com/a/index.json"), feedIdFor("https://example.com/a/index.json"));
    assert.notEqual(feedIdFor("https://example.com/a/index.json"), feedIdFor("https://example.com/b/index.json"));
    assert.match(feedIdFor("https://example.com/a/index.json"), /^[0-9a-f]{8}$/);
  });
});

describe("pullFeed", () => {
  it("pulls an index and its files into the cache", async () => {
    const { server, root } = await fakeFeed({
      "/index.json": { contentType: "application/json", body: JSON.stringify({ version: 1, skills: [{ name: "demo", version: "1.2.0", files: ["SKILL.md"] }] }) },
      "/demo/SKILL.md": { body: SKILL_BODY },
    });
    try {
      await withCache(async (dir) => {
        const pulled: PulledFeed = await pullFeed(`${root}/index.json`, { cacheDir: dir });
        assert.equal(pulled.skills.length, 1);
        assert.equal(pulled.skills[0]?.version, "1.2.0");
        assert.equal(await readFile(join(dir, pulled.id, "demo", "SKILL.md"), "utf8"), SKILL_BODY);
        const meta = JSON.parse(await readFile(join(dir, `${pulled.id}.json`), "utf8")) as { url: string };
        assert.equal(meta.url, `${root}/index.json`);
      });
    } finally {
      server.close();
    }
  });

  it("refuses traversal, absolute paths and missing manifests", async () => {
    const { server, root } = await fakeFeed({
      "/index.json": {
        contentType: "application/json",
        body: JSON.stringify({
          version: 1,
          skills: [
            { name: "evil", version: "1", files: ["../evil.md"] },
            { name: "abs", version: "1", files: ["/etc/passwd"] },
            { name: "nomanifest", version: "1", files: ["notes.md"] },
          ],
        }),
      },
    });
    try {
      await withCache(async (dir) => {
        await assert.rejects(pullFeed(`${root}/index.json`, { cacheDir: dir }), /traversal|absolute|SKILL\.md/);
      });
    } finally {
      server.close();
    }
  });

  it("refuses oversize payloads and bad shapes", async () => {
    const { server, root } = await fakeFeed({
      "/index.json": { contentType: "application/json", body: JSON.stringify({ version: 1, skills: "nope" }) },
      "/big/index.json": {
        contentType: "application/json",
        body: JSON.stringify({ version: 1, skills: [{ name: "big", version: "1", files: ["SKILL.md"] }] }),
      },
      "/big/big/SKILL.md": { body: "x".repeat(300 * 1024) },
    });
    try {
      await withCache(async (dir) => {
        await assert.rejects(pullFeed(`${root}/index.json`, { cacheDir: dir }), /skills/i);
        await assert.rejects(pullFeed(`${root}/big/index.json`, { cacheDir: dir }), /too large/i);
      });
    } finally {
      server.close();
    }
  });

  it("refuses non-http urls and unreachable hosts without hanging", async () => {
    await withCache(async (dir) => {
      await assert.rejects(pullFeed("file:///etc/index.json", { cacheDir: dir }), /https:/i);
      await assert.rejects(pullFeed("http://127.0.0.1:9/index.json", { cacheDir: dir, timeoutMs: 2000 }), /reach|fetch/i);
    });
  });

  it("removes a feed's cache without touching its neighbors", async () => {
    const { server, root } = await fakeFeed({
      "/index.json": { contentType: "application/json", body: JSON.stringify({ version: 1, skills: [{ name: "demo", version: "1", files: ["SKILL.md"] }] }) },
      "/demo/SKILL.md": { body: SKILL_BODY },
    });
    try {
      await withCache(async (dir) => {
        const pulled = await pullFeed(`${root}/index.json`, { cacheDir: dir });
        await removeFeedCache(dir, pulled.id);
        await assert.rejects(readFile(join(dir, pulled.id, "demo", "SKILL.md"), "utf8"));
        await assert.rejects(removeFeedCache(dir, ".."), /feed id/i);
      });
    } finally {
      server.close();
    }
  });
});
