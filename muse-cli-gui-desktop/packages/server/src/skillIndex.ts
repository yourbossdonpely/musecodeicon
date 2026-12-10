import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { firstSentence, parseFrontmatter, type FolderSkill } from "./skills.js";

/** Bumped when the cached shape changes, so an old file is rebuilt rather than misread. */
const INDEX_VERSION = 3;
/**
 * How long a cached index may go without a full content refresh.
 *
 * A full refresh re-reads every SKILL.md, so it is a once-a-day job, not a timer: the shapes below
 * make an untouched library cost one `readdir`, however long the app has been running.
 */
export const INDEX_TTL_MS = 24 * 60 * 60 * 1000;
/**
 * How often the cheap folder listing is repeated. Adding or removing a skill directory changes the
 * signature, which starts an incremental scan; checking at most every half minute keeps typing in
 * the composer from re-reading a 53,000-name directory per keystroke.
 */
const DIR_CHECK_MS = 30_000;
/** Skill files read at once: enough parallel reads to hide the latency of tens of thousands of them. */
const READ_CONCURRENCY = 16;

/** Where an index stands: what it holds, how much of the folder it managed to read, and why not. */
export interface SkillIndexStatus {
  /** `scanning` while a build runs; it can serve a previous build at the same time. */
  state: "idle" | "scanning" | "ready";
  /** Folders the index has opened; equal to `total` only when nothing was missed. */
  scanned: number;
  /** Folders on disk when the index was built. */
  total: number;
  /** True when every folder on disk was read, so a short answer really is the whole answer. */
  complete: boolean;
  indexedAt: number | null;
  /** Where the cache lives, or null for a server that keeps it in memory only. */
  cacheFile: string | null;
  /** Why the last build failed, when it did; the previous index stays in use if there was one. */
  error: string | null;
}

/** One page of matches from the index, with what it covers so a count never passes for a total. */
export interface SkillSearchResult {
  skills: FolderSkill[];
  /** Folders the index read when it was built. */
  examined: number;
  /** Folders on disk at that moment. */
  total: number;
  /** Offset of the next page of matches, or null at the end of them. */
  next: number | null;
  complete: boolean;
  indexedAt: number;
}

interface CachedIndex {
  version: number;
  dirs: string[];
  /** Fingerprint of the visible folder names, so an unchanged library is never re-read. */
  signature: string;
  indexedAt: number;
  total: number;
  read: number;
  skills: FolderSkill[];
}

/** One visible skill folder, before its SKILL.md is read. */
interface FolderEntry {
  dir: string;
  name: string;
}

/** The folders on disk and the signature that says whether their set has changed. */
interface FolderListing {
  entries: FolderEntry[];
  signature: string;
}

/**
 * Every skill folder on the machine, read once in the background and kept in memory, with a copy on
 * disk so the next start is instant.
 *
 * The paged scan in `skills.ts` reads a slice per request and stops a search at a folder budget. This
 * exists for the other job: a search that covers the whole folder without making the strip wait. It
 * is built off the request path, published in one assignment so a half-built index is never served,
 * and it reports how much it read so a partial index cannot pass for a complete one.
 *
 * Freshness is not a short timer. An unchanged library costs one `readdir` every half minute; a
 * folder installed or removed on disk is added or dropped incrementally; and only the daily refresh
 * re-reads files, so a running app never rescans tens of thousands of SKILL.md files every quarter
 * hour.
 */
export class SkillIndex {
  private data: CachedIndex | null = null;
  private scan: Promise<void> | null = null;
  private load: Promise<void> | null = null;
  private progress = { read: 0, total: 0 };
  private error: string | null = null;
  /** The last folder listing, reused for `DIR_CHECK_MS` so a keystroke does not repeat it. */
  private listing: (FolderListing & { dirs: string[]; at: number }) | null = null;
  /** A listing already in flight, so two callers share one readdir pass. */
  private listingInFlight: { dirs: string[]; promise: Promise<FolderListing> } | null = null;

  constructor(private readonly options: { dirs: () => string[]; cacheFile: string | null }) {}

  status(): SkillIndexStatus {
    const data = this.data;
    return {
      state: this.scan ? "scanning" : data ? "ready" : "idle",
      scanned: data ? data.read : this.progress.read,
      total: data ? data.total : this.progress.total,
      complete: data ? data.read >= data.total : false,
      indexedAt: data?.indexedAt ?? null,
      cacheFile: this.options.cacheFile,
      error: this.error,
    };
  }

  /**
   * Answer with the index, starting (or refreshing) a build when there is none.
   *
   * Never waits for a scan: the first call of a fresh install returns `scanning` and the build runs
   * behind it, so the cache can serve an older copy in the meantime instead of blocking the strip.
   */
  async ensure(): Promise<SkillIndexStatus> {
    if (!this.data) {
      this.load ??= this.readCache();
      await this.load;
    }
    const dirs = this.options.dirs();
    const listing = await this.folders(dirs);
    const data = this.data;
    const stale =
      data === null ||
      !sameDirs(data.dirs, dirs) ||
      data.signature !== listing.signature ||
      data.indexedAt + INDEX_TTL_MS < Date.now();
    if (stale) {
      // Installing or removing a skill is incremental: folders already indexed keep their entries.
      // Only the daily refresh re-reads everything, which is what picks up edits inside a skill.
      const full = data === null || data.indexedAt + INDEX_TTL_MS < Date.now();
      this.startScan(dirs, listing, full ? null : data);
    }
    return this.status();
  }

  /** Matches across the whole index; null when there is nothing built yet. */
  search(query: string, offset: number, limit: number): SkillSearchResult | null {
    const data = this.data;
    if (!data) {
      return null;
    }
    const needle = query.trim().toLowerCase();
    // An empty query browses in folder order. A search ranks exact and prefix names above
    // description matches, so `/skill router` puts `router` before every router-adjacent skill.
    const matches = needle === "" ? data.skills : rankMatches(data.skills, needle);
    const start = Math.max(0, offset);
    const skills = matches.slice(start, start + limit);
    const end = start + skills.length;
    return {
      skills,
      examined: data.read,
      total: data.total,
      next: end < matches.length ? end : null,
      complete: data.read >= data.total,
      indexedAt: data.indexedAt,
    };
  }

  /**
   * Exact folder skill by id, name, display name or short name; null while no index is built.
   * `/skill <name>` uses this so a skill past the catalog's cap is still reachable.
   */
  lookup(reference: string): FolderSkill | null {
    const wanted = normalizeReference(reference);
    if (!wanted || !this.data) {
      return null;
    }
    return this.data.skills.find((skill) => matchesReference(skill, wanted)) ?? null;
  }

  /**
   * Exact lookup that also answers before the index exists.
   *
   * The index is the complete answer once built. While it builds, folder names are cheap to read
   * and a skill usually shares its name with its folder, so likely folders are read directly
   * instead of making the user wait for a 53,000-folder scan to finish.
   */
  async find(reference: string): Promise<FolderSkill | null> {
    const fromIndex = this.lookup(reference);
    if (fromIndex) {
      return fromIndex;
    }
    const wanted = normalizeReference(reference);
    if (!wanted) {
      return null;
    }
    for (const dir of this.options.dirs()) {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch {
        continue;
      }
      const candidates = names
        .filter((name) => !name.startsWith("."))
        .filter((name) => name.toLowerCase().includes(wanted))
        .sort((a, b) => Number(b.toLowerCase() === wanted) - Number(a.toLowerCase() === wanted) || a.localeCompare(b));
      // A broad reference must not read the world; exact/near folder names are read first.
      for (const name of candidates.slice(0, 120)) {
        const skill = await readSkillFile(join(dir, name, "SKILL.md"), name);
        if (skill && matchesReference(skill, wanted)) {
          return skill;
        }
      }
    }
    return null;
  }

  /** The cached index no longer describes the folders, so the next `ensure()` rebuilds it. */
  invalidate(): void {
    // The old index stays as the reuse source: the next scan reads only folders that are new.
    this.listing = null;
    this.listingInFlight = null;
    this.progress = { read: 0, total: 0 };
    this.error = null;
  }

  /** Waits for a running build; for tests, which cannot poll a background scan. */
  async settle(): Promise<void> {
    while (this.scan) {
      await this.scan;
    }
  }

  /** The visible folders and their signature, listing at most once per `DIR_CHECK_MS`. */
  private async folders(dirs: string[]): Promise<FolderListing> {
    const ready = this.listing;
    if (ready && sameDirs(ready.dirs, dirs) && Date.now() - ready.at < DIR_CHECK_MS) {
      return { entries: ready.entries, signature: ready.signature };
    }
    const flight = this.listingInFlight;
    if (flight && sameDirs(flight.dirs, dirs)) {
      return flight.promise;
    }
    const promise = this.listFolders(dirs).then(
      (listing) => {
        this.listing = { ...listing, dirs: [...dirs], at: Date.now() };
        this.listingInFlight = null;
        return listing;
      },
      (error: unknown) => {
        this.listingInFlight = null;
        throw error;
      },
    );
    this.listingInFlight = { dirs: [...dirs], promise };
    return promise;
  }

  private async listFolders(dirs: string[]): Promise<FolderListing> {
    const entries: FolderEntry[] = [];
    // `readdir` is metadata-only; hashing the names is far cheaper than opening 53,000 files.
    const signature = createHash("sha1");
    for (const dir of dirs) {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch {
        names = [];
      }
      signature.update(dir).update("\0");
      for (const name of names.filter((entry) => !entry.startsWith(".")).sort()) {
        entries.push({ dir, name });
        signature.update(name).update("\0");
      }
    }
    return { entries, signature: signature.digest("hex") };
  }

  private startScan(dirs: string[], listing: FolderListing, previous: CachedIndex | null): void {
    if (this.scan) {
      return;
    }
    this.error = null;
    this.scan = this.build(dirs, listing, previous)
      .catch((error: unknown) => {
        this.error = error instanceof Error ? error.message : String(error);
      })
      .finally(() => {
        this.scan = null;
      });
  }

  private async build(dirs: string[], listing: FolderListing, previous: CachedIndex | null): Promise<void> {
    const { entries, signature } = listing;
    this.progress = { read: 0, total: entries.length };
    // A folder whose name was already indexed keeps its entry: installing one skill should not
    // re-read the other 53,000. The daily full refresh passes no `previous`, so edits are seen too.
    const known = new Map<string, FolderSkill>();
    for (const skill of previous?.skills ?? []) {
      known.set(skill.id, skill);
    }
    // Filled by index so the index keeps folder order however the reads interleave.
    const found: Array<FolderSkill | null> = new Array<FolderSkill | null>(entries.length).fill(null);
    let cursor = 0;
    const worker = async (): Promise<void> => {
      while (cursor < entries.length) {
        const at = cursor;
        cursor += 1;
        const entry = entries[at] as FolderEntry;
        found[at] = known.get(`folder:${entry.name}`) ?? (await readSkillFile(join(entry.dir, entry.name, "SKILL.md"), entry.name));
        this.progress.read += 1;
      }
    };
    const workers = Math.min(READ_CONCURRENCY, Math.max(1, entries.length));
    await Promise.all(Array.from({ length: workers }, worker));
    // Published in one step: a reader never sees half a build.
    this.data = {
      version: INDEX_VERSION,
      dirs,
      signature,
      indexedAt: Date.now(),
      total: entries.length,
      read: this.progress.read,
      skills: found.filter((skill): skill is FolderSkill => skill !== null),
    };
    await this.saveCache();
  }

  private async readCache(): Promise<void> {
    const file = this.options.cacheFile;
    if (!file) {
      return;
    }
    try {
      const parsed = JSON.parse(await readFile(file, "utf8")) as CachedIndex;
      // A file from another version, or one truncated mid-write, is ignored rather than trusted.
      // Every field the scan consults is checked: dirs and signature feed the reuse tests, and
      // indexedAt the daily freshness one.
      if (
        parsed.version !== INDEX_VERSION ||
        !Array.isArray(parsed.skills) ||
        typeof parsed.read !== "number" ||
        !Array.isArray(parsed.dirs) ||
        typeof parsed.signature !== "string" ||
        typeof parsed.indexedAt !== "number"
      ) {
        return;
      }
      this.data = parsed;
    } catch {
      // No cache yet, or one that cannot be read: the scan writes a fresh one.
    }
  }

  private async saveCache(): Promise<void> {
    const file = this.options.cacheFile;
    const data = this.data;
    if (!file || !data) {
      return;
    }
    const temp = `${file}.${process.pid}.tmp`;
    try {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(temp, JSON.stringify(data), "utf8");
      await rename(temp, file);
    } catch {
      // A cache that cannot be written costs the next start a scan, not this one.
      await unlink(temp).catch(() => undefined);
    }
  }
}

/** One SKILL.md as an index entry; null when the folder holds no readable one. */
async function readSkillFile(file: string, folder: string): Promise<FolderSkill | null> {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > 1024 * 1024) {
      return null;
    }
    const text = await readFile(file, "utf8");
    const { data, body } = parseFrontmatter(text);
    const name = data["name"]?.trim() || folder;
    const description =
      data["description"]?.trim() || body.split("\n").map((line) => line.trim()).find((line) => line.length > 0) || "";
    return {
      id: `folder:${folder}`,
      name,
      displayName: name,
      description,
      shortDescription: firstSentence(description),
      path: file,
      hash: createHash("sha256").update(text, "utf8").digest("hex"),
      feedId: null,
    };
  } catch {
    return null;
  }
}

function sameDirs(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((dir, index) => dir === b[index]);
}

/** `folder:router`, `router` and `Router` all name the same skill. */
function normalizeReference(reference: string): string {
  return reference.trim().toLowerCase().replace(/^folder:/, "");
}

/** Whether a skill answers to a normalized reference, by id, name, display name or short name. */
function matchesReference(skill: FolderSkill, wanted: string): boolean {
  const id = skill.id.toLowerCase().replace(/^folder:/, "");
  const name = skill.name.toLowerCase();
  const display = skill.displayName.toLowerCase();
  const short = (name.split(":").pop() ?? name).trim();
  return id === wanted || name === wanted || display === wanted || short === wanted;
}

/** Lower is better; null means the skill does not match at all. */
function skillScore(skill: FolderSkill, needle: string): number | null {
  const name = skill.name.toLowerCase();
  const display = skill.displayName.toLowerCase();
  const id = skill.id.toLowerCase();
  if (name === needle || display === needle || id === `folder:${needle}` || id === needle) {
    return 0;
  }
  if (name.startsWith(needle) || display.startsWith(needle) || id.endsWith(`:${needle}`)) {
    return 1;
  }
  if (name.includes(needle) || display.includes(needle)) {
    return 2;
  }
  if (skill.description.toLowerCase().includes(needle)) {
    return 3;
  }
  return null;
}

/** Matches in relevance order, keeping folder order for equal scores. */
function rankMatches(skills: readonly FolderSkill[], needle: string): FolderSkill[] {
  const scored: Array<{ skill: FolderSkill; score: number; order: number }> = [];
  skills.forEach((skill, order) => {
    const score = skillScore(skill, needle);
    if (score !== null) {
      scored.push({ skill, score, order });
    }
  });
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  return scored.map((entry) => entry.skill);
}
