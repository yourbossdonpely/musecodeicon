import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

/** Content hash of a SKILL.md, so the client can tell a changed skill from an approved one. */
export function skillHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** One skill found by scanning a folder: every subfolder holding a SKILL.md. */
export interface FolderSkill {
  /** `folder:<directory name>`, so folder skills never collide with Muse's own ids. */
  id: string;
  name: string;
  displayName: string;
  description: string;
  shortDescription: string | null;
  /** Absolute path of the SKILL.md; stays on the server, used to load the body. */
  path: string;
  /** sha256 of the SKILL.md as scanned; null when the body could not be read. */
  hash: string | null;
  /** Feed id when pulled from a remote feed, else null for local folders. */
  feedId: string | null;
}

/** A SKILL.md's YAML frontmatter, one `key: value` per line; quotes stripped, nothing else parsed. */
export function parseFrontmatter(text: string): { data: Record<string, string>; body: string } {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) {
    return { data: {}, body: text };
  }
  const data: Record<string, string> = {};
  for (const line of (match[1] ?? "").split("\n")) {
    const cut = line.indexOf(":");
    if (cut <= 0) {
      continue;
    }
    const key = line.slice(0, cut).trim();
    let value = line.slice(cut + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    if (key && !(key in data)) {
      data[key] = value;
    }
  }
  return { data, body: text.slice(match[0].length) };
}

/** The body without frontmatter, for what the model reads when the skill is applied. */
export function skillFileBody(text: string): string {
  return parseFrontmatter(text).body.trim();
}

/** One page of a paged scan: the skills in it, and where the next page starts. */
export interface SkillPage {
  skills: FolderSkill[];
  /** Every skill folder the scanned dirs hold, so the caller can show the real total. */
  total: number;
  /** Offset for the next page, or null once the folders have run out. */
  next: number | null;
  /** How many folders this page looked at; a search stops early rather than reading everything. */
  examined: number;
  /**
   * True when a search hit its folder budget with folders left unread, so an empty or short answer is
   * "nothing in these folders", not "nothing on this machine". The strip says so rather than implying it
   * looked everywhere.
   */
  capped: boolean;
}

/** A search reads at most this many folders before answering with what it has. */
export const MAX_SEARCH_SCAN = 20000;

/**
 * One slice of every skill folder, in order, without reading the whole folder first.
 *
 * `readdir` is cheap — tens of thousands of names in well under a second — so the total is always exact
 * and the slice only reads the SKILL.md files it actually returns. That is what makes scrolling to the
 * end of a 45,968-skill folder possible: page 46 costs the same as page 1.
 */
export async function scanSkillPage(
  dirs: string[],
  offset: number,
  limit: number,
  query = "",
  budget: number = MAX_SEARCH_SCAN,
): Promise<SkillPage> {
  // Every visible subfolder of every scanned dir, in one flat, ordered list.
  const entries: Array<{ dir: string; name: string }> = [];
  for (const dir of dirs) {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      continue;
    }
    for (const name of names.filter((entry) => !entry.startsWith(".")).sort()) {
      entries.push({ dir, name });
    }
  }
  const needle = query.trim().toLowerCase();
  const skills: FolderSkill[] = [];
  const start = Math.max(0, offset);
  let index = start;
  let examined = 0;
  for (; index < entries.length; index++) {
    if (skills.length >= limit) {
      break;
    }
    // A search is bounded: past this many folders it answers with what it found instead of stalling.
    if (needle !== "" && examined >= budget) {
      break;
    }
    const { dir, name } = entries[index] as { dir: string; name: string };
    const file = join(dir, name, "SKILL.md");
    let text: string;
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size > 1024 * 1024) {
        examined++;
        continue;
      }
      text = await readFile(file, "utf8");
    } catch {
      examined++;
      continue;
    }
    examined++;
    const { data, body } = parseFrontmatter(text);
    const skillName = data["name"]?.trim() || name;
    const description = data["description"]?.trim() || body.split("\n").map((line) => line.trim()).find((line) => line.length > 0) || "";
    if (needle !== "" && !`${name} ${skillName} ${description}`.toLowerCase().includes(needle)) {
      continue;
    }
    skills.push({
      id: `folder:${name}`,
      name: skillName,
      displayName: skillName,
      description,
      shortDescription: firstSentence(description),
      path: file,
      hash: skillHash(text),
      feedId: null,
    });
  }
  return {
    skills,
    total: entries.length,
    next: index < entries.length ? index : null,
    examined,
    capped: needle !== "" && examined >= budget && index < entries.length,
  };
}

export function firstSentence(text: string): string | null {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) {
    return null;
  }
  const cut = clean.search(/[.!?](\s|$)/);
  const sentence = (cut >= 0 ? clean.slice(0, cut + 1) : clean).trim();
  return sentence.length > 0 ? sentence : null;
}

/** Most skills any one folder contributes; keeps listings, menus and routing bounded. */
export const MAX_FOLDER_SKILLS = 1000;

/** What one folder scan found, and how much of the folder it had to leave unread. */
export interface SkillScan {
  skills: FolderSkill[];
  /** Direct, non-hidden subfolders the folder holds, whatever they turned out to contain. */
  entries: number;
  /** True when the cap stopped the scan before the folder ran out, so the count is not the total. */
  truncated: boolean;
}

/**
 * Reads one skill folder: every direct subfolder with a SKILL.md becomes a skill, named by its
 * frontmatter (`name`, else the folder name) and described by it (`description`, else the body's
 * first line). Unreadable folders and skill files are skipped, never fatal.
 *
 * The cap keeps a folder of tens of thousands of skills from stalling every listing, so the scan
 * reports what it read and whether it stopped early rather than leaving a short count to look exact.
 * `limit` exists so tests can exercise truncation without building a thousand folders.
 */
export async function scanSkillFolder(dir: string, limit: number = MAX_FOLDER_SKILLS, feedId: string | null = null): Promise<SkillScan> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return { skills: [], entries: 0, truncated: false };
  }
  const visible = entries.filter((entry) => !entry.startsWith("."));
  const found: FolderSkill[] = [];
  let truncated = false;
  for (const entry of visible.sort()) {
    if (found.length >= limit) {
      truncated = true;
      break;
    }
    const file = join(dir, entry, "SKILL.md");
    let info = null;
    try {
      info = await stat(file);
    } catch {
      continue;
    }
    if (!info.isFile() || info.size > 1024 * 1024) {
      continue;
    }
    let text = "";
    try {
      text = await readFile(file, "utf8");
    } catch {
      continue;
    }
    const { data, body } = parseFrontmatter(text);
    const name = data["name"]?.trim() || entry;
    const description = data["description"]?.trim() || body.split("\n").map((line) => line.trim()).find((line) => line.length > 0) || "";
    found.push({
      id: `${feedId ? "remote" : "folder"}:${entry}`,
      name,
      displayName: name,
      description,
      shortDescription: firstSentence(description),
      path: file,
      hash: skillHash(text),
      feedId,
    });
  }
  return { skills: found, entries: visible.length, truncated };
}
