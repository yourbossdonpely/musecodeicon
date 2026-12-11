// Versioned skill feeds: an index.json plus SKILL.md files pulled into a local
// cache. Feeds are untrusted input: urls are restricted like router endpoints,
// every file path is traversal-checked, payloads are capped, and each pull
// lands via an atomic directory swap so readers never see a half-written feed.

import { createHash, randomBytes } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, posix, sep } from "node:path";

export class SkillFeedError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SkillFeedError";
  }
}

export interface FeedSkillEntry {
  name: string;
  version: string;
  files: string[];
}

export interface PulledFeed {
  id: string;
  url: string;
  skills: FeedSkillEntry[];
  pulledAt: number;
}

export interface FeedMeta {
  id: string;
  url: string;
  pulledAt: number;
  skills: Array<{ name: string; version: string }>;
}

/** A feed's cache key: deterministic, so re-adding a url refreshes instead of duplicating. */
export function feedIdFor(url: string): string {
  return createHash("sha256").update(url, "utf8").digest("hex").slice(0, 8);
}

const INDEX_MAX_BYTES = 1024 * 1024;
const FILE_MAX_BYTES = 256 * 1024;
const TOTAL_MAX_BYTES = 10 * 1024 * 1024;
const MAX_SKILLS = 200;
const MAX_FILES = 50;
const MAX_HOPS = 5;
const SKILL_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const FEED_ID = /^[0-9a-f]{8}$/;

function feedUrlProblem(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Feed URLs must be https:, or http: on loopback or private ranges.";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "Feed URLs must be https:, or http: on loopback or private ranges.";
  }
  if (url.username || url.password) {
    return "Feed URLs carry no credentials.";
  }
  const host = url.hostname.toLowerCase();
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
  if (url.protocol === "http:") {
    const isPrivate =
      loopback || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^127\./.test(host);
    if (!isPrivate) {
      return "Feed URLs must be https:, or http: on loopback or private ranges.";
    }
  }
  if (host === "169.254.169.254" || host === "metadata.google.internal") {
    return "That address is a cloud metadata endpoint, not a skill feed.";
  }
  return null;
}

async function readCapped(response: Response, maxBytes: number, what: string): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new SkillFeedError(502, `${what} is too large.`);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (!response.body) {
    return "";
  }
  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      throw new SkillFeedError(502, `${what} is too large.`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Follows redirects by hand so every hop is validated before it is fetched. */
async function fetchFeed(url: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const problem = feedUrlProblem(current);
    if (problem) {
      throw new SkillFeedError(400, problem);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(current, { redirect: "manual", signal: controller.signal });
      if (response.status < 300 || response.status >= 400) {
        return response;
      }
      const next = response.headers.get("location");
      try {
        await response.body?.cancel();
      } catch {
        /* already gone */
      }
      if (!next) {
        throw new SkillFeedError(502, "The feed redirected without a target.");
      }
      current = new URL(next, current).href;
    } catch (error) {
      if (error instanceof SkillFeedError) {
        throw error;
      }
      if ((error as { name?: string }).name === "AbortError") {
        throw new SkillFeedError(502, "The feed did not answer in time.");
      }
      throw new SkillFeedError(502, "Could not reach the feed.");
    } finally {
      clearTimeout(timer);
    }
  }
  throw new SkillFeedError(502, "The feed redirected too many times.");
}

function checkFilePath(skill: string, file: string): void {
  if (typeof file !== "string" || file.length === 0 || file.length > 256 || file.includes("\\")) {
    throw new SkillFeedError(502, `Skill "${skill}" lists an invalid file path.`);
  }
  if (file.startsWith("/") || /^[a-zA-Z]:/.test(file)) {
    throw new SkillFeedError(502, `Skill "${skill}" lists an absolute file path.`);
  }
  const parts = posix.normalize(file).split("/");
  if (parts.includes("..") || parts.includes("")) {
    throw new SkillFeedError(502, `Skill "${skill}" lists a file with directory traversal.`);
  }
}

function parseIndex(text: string): Array<{ name: string; version: string; files: string[] }> {
  let body: unknown;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    throw new SkillFeedError(502, "The feed index is not valid JSON.");
  }
  const root = (body ?? {}) as Record<string, unknown>;
  if (root["version"] !== 1) {
    throw new SkillFeedError(502, 'The feed index needs "version": 1.');
  }
  if (!Array.isArray(root["skills"])) {
    throw new SkillFeedError(502, 'The feed index needs a "skills" list.');
  }
  if (root["skills"].length > MAX_SKILLS) {
    throw new SkillFeedError(502, `The feed lists more than ${MAX_SKILLS} skills.`);
  }
  return (root["skills"] as unknown[]).map((entry) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const name = item["name"];
    const version = item["version"];
    const files = item["files"];
    if (typeof name !== "string" || !SKILL_NAME.test(name)) {
      throw new SkillFeedError(502, "A feed skill needs a lowercase name.");
    }
    if (typeof version !== "string" || version.length > 32) {
      throw new SkillFeedError(502, `Skill "${name}" needs a short version string.`);
    }
    if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) {
      throw new SkillFeedError(502, `Skill "${name}" needs 1 to ${MAX_FILES} files.`);
    }
    for (const file of files) {
      checkFilePath(name, file as string);
    }
    if (!files.includes("SKILL.md")) {
      throw new SkillFeedError(502, `Skill "${name}" has no SKILL.md.`);
    }
    return { name, version, files: files as string[] };
  });
}

export async function pullFeed(
  url: string,
  opts: { fetchImpl?: typeof fetch; cacheDir: string; timeoutMs?: number },
): Promise<PulledFeed> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 15000;
  const id = feedIdFor(url);
  const index = await fetchFeed(url, fetchImpl, timeoutMs);
  if (index.status < 200 || index.status >= 300) {
    throw new SkillFeedError(502, `The feed answered ${index.status}.`);
  }
  const skills = parseIndex(await readCapped(index, INDEX_MAX_BYTES, "The feed index"));
  const root = new URL(".", url).href;
  const staging = join(opts.cacheDir, `.staging-${id}-${randomBytes(4).toString("hex")}`);
  let total = 0;
  try {
    for (const skill of skills) {
      for (const file of skill.files) {
        const response = await fetchFeed(new URL(`${skill.name}/${file}`, root).href, fetchImpl, timeoutMs);
        if (response.status < 200 || response.status >= 300) {
          throw new SkillFeedError(502, `Skill "${skill.name}" is missing ${file}.`);
        }
        const text = await readCapped(response, FILE_MAX_BYTES, `Skill "${skill.name}" file ${file}`);
        total += text.length;
        if (total > TOTAL_MAX_BYTES) {
          throw new SkillFeedError(502, "The feed is too large.");
        }
        const dest = join(staging, skill.name, file);
        if (!dest.startsWith(staging + sep)) {
          throw new SkillFeedError(502, `Skill "${skill.name}" lists a file with directory traversal.`);
        }
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, text, "utf8");
      }
    }
    // Swap the whole feed at once: readers never see a half-pulled skill, and a
    // failed swap restores the previous pull instead of leaving nothing.
    const target = join(opts.cacheDir, id);
    const backup = join(opts.cacheDir, `.backup-${id}`);
    await mkdir(opts.cacheDir, { recursive: true });
    await rm(backup, { recursive: true, force: true });
    await rename(target, backup).catch(() => undefined);
    try {
      await rename(staging, target);
    } catch (error) {
      await rename(backup, target).catch(() => undefined);
      throw error instanceof SkillFeedError ? error : new SkillFeedError(502, "Could not store the pulled feed.");
    }
    await rm(backup, { recursive: true, force: true });
    const meta: FeedMeta = { id, url, pulledAt: Date.now(), skills: skills.map((s) => ({ name: s.name, version: s.version })) };
    await writeFile(join(opts.cacheDir, `${id}.json`), JSON.stringify(meta), "utf8");
    return { id, url, skills, pulledAt: meta.pulledAt };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** What one update check found: names added, version-changed, or removed since the last pull. */
export interface FeedUpdateCheck {
  id: string;
  url: string;
  updateAvailable: boolean;
  changed: string[];
  checkedAt: number;
}

/**
 * Compares a feed's live index against the last pull's meta — index only, nothing is
 * downloaded or applied, so checking can never change what skills do. A never-pulled feed
 * reports every remote skill as changed.
 */
export async function checkFeedUpdate(
  url: string,
  meta: FeedMeta | null,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<FeedUpdateCheck> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 15000;
  const index = await fetchFeed(url, fetchImpl, timeoutMs);
  if (index.status < 200 || index.status >= 300) {
    throw new SkillFeedError(502, `The feed answered ${index.status}.`);
  }
  const remote = parseIndex(await readCapped(index, INDEX_MAX_BYTES, "The feed index"));
  const known = new Map((meta?.skills ?? []).map((skill) => [skill.name, skill.version]));
  const remoteNames = new Set(remote.map((skill) => skill.name));
  const changed = remote.filter((skill) => known.get(skill.name) !== skill.version).map((skill) => skill.name);
  const removed = [...known.keys()].filter((name) => !remoteNames.has(name));
  return {
    id: feedIdFor(url),
    url,
    updateAvailable: meta === null || changed.length > 0 || removed.length > 0,
    changed: [...changed, ...removed],
    checkedAt: Date.now(),
  };
}

/** Drops a feed's cache and meta; a missing feed is already gone. */
export async function removeFeedCache(cacheDir: string, feedId: string): Promise<void> {
  if (!FEED_ID.test(feedId)) {
    throw new SkillFeedError(400, "That is not a feed id.");
  }
  await rm(join(cacheDir, feedId), { recursive: true, force: true });
  await rm(join(cacheDir, `${feedId}.json`), { force: true });
}
