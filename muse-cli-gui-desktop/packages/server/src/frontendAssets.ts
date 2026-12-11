import { readdir, readFile, rm } from "node:fs/promises";
import { basename, join, normalize, sep } from "node:path";

/**
 * Removes hashed frontend assets no shipped file references any more.
 *
 * Installers and the in-app updater overwrite files by name, so an upgrade that renames
 * `index-abc123.js` to `index-def456.js` leaves the old bundle behind forever — across enough
 * upgrades the shipped `assets/` folder accumulates megabytes of dead bundles. The server
 * prunes at startup, once per launch, which covers both install paths.
 *
 * Safety shape: only regular files under `<staticDir>/assets/` are ever candidates, only when
 * the folder looks like a shipped frontend build (`index.html` present), and only when no
 * reachable file names them. Reachability is a closure: the entry pages seed it, and every
 * reachable text file (html/css/js) that names a candidate keeps that candidate alive, so
 * lazily loaded chunks referenced from a bundle survive. Anything unreadable is kept.
 * Failures are the caller's to log; this function never throws for a single bad file.
 */
export async function pruneStaleFrontendAssets(staticDir: string): Promise<{ removed: number }> {
  const root = normalize(staticDir);
  const assetsDir = join(root, "assets");
  const inside = (path: string): boolean => path === assetsDir || path.startsWith(assetsDir + sep);

  const listFiles = async (dir: string): Promise<string[]> => {
    const found: string[] = [];
    const walk = async (current: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(current, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = join(current, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile()) {
          found.push(full);
        }
      }
    };
    await walk(dir);
    return found;
  };

  const indexPath = join(root, "index.html");
  try {
    await readFile(indexPath);
  } catch {
    return { removed: 0 };
  }

  const candidates = (await listFiles(assetsDir)).filter((path) => inside(path));
  if (candidates.length === 0) {
    return { removed: 0 };
  }
  const byBasename = new Map<string, string[]>();
  for (const path of candidates) {
    const key = basename(path);
    byBasename.set(key, [...(byBasename.get(key) ?? []), path]);
  }

  const reachable = new Set<string>();
  const queue: string[] = [indexPath];
  const scanned = new Set<string>();
  while (queue.length > 0) {
    const current = queue.shift() as string;
    if (scanned.has(current)) {
      continue;
    }
    scanned.add(current);
    if (!/\.(html|css|js|mjs)$/i.test(current)) {
      continue;
    }
    let text: string;
    try {
      text = await readFile(current, "utf8");
    } catch {
      continue;
    }
    for (const [name, paths] of byBasename) {
      if (!text.includes(name)) {
        continue;
      }
      for (const path of paths) {
        if (!reachable.has(path)) {
          reachable.add(path);
          queue.push(path);
        }
      }
    }
  }

  let removed = 0;
  for (const path of candidates) {
    if (reachable.has(path) || !inside(path)) {
      continue;
    }
    try {
      await rm(path);
      removed += 1;
    } catch {
      // A locked or vanished file is left for the next launch; pruning is best-effort.
    }
  }
  return { removed };
}
