import { useCallback, useEffect, useRef, useState } from "react";
import { useApp, useController } from "../../app/context.js";
import { errorMessage } from "../../client.js";
import { seedTone } from "../../model/fileicons.js";
import type { SkillEntry, SkillFeedUpdateView, SkillSearchView } from "../../types.js";
import { ArrowClockwiseIcon, CheckIcon, PuzzlePieceIcon, TrashIcon } from "../ui/icons.js";
import { Button, cn } from "../ui/primitives.js";

/** One more folder of skills to keep, by typed path. The server refuses what is not a folder. */
export function SkillFolderForm() {
  const controller = useController();
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const clean = path.trim();
    if (!clean || busy) {
      return;
    }
    setBusy(true);
    try {
      await controller.addSkillFolder(clean);
      setPath("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <input
        type="text"
        value={path}
        onChange={(e) => setPath(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            void add();
          }
        }}
        placeholder="D:\skills  or  ~/skills"
        aria-label="Skill folder path"
        spellCheck={false}
        className="h-7 min-w-0 flex-1 rounded-md bg-sunken px-2 font-mono text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
      />
      <Button size="sm" variant="secondary" disabled={!path.trim() || busy} onClick={() => void add()}>
        Add
      </Button>
    </div>
  );
}

/** Kept folders with remove buttons, plus what the shared agents folder contributes. */
export function SkillFolderRows() {
  const controller = useController();
  const folders = useApp((s) => s.skillFolders);
  if (!folders) {
    return <p className="text-xs text-subtle">Loading…</p>;
  }
  return (
    <div className="flex w-full flex-col gap-1">
      <div className="flex items-center gap-2 text-xs">
        <PuzzlePieceIcon size={13} className="shrink-0 text-subtle" />
        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-muted" title={folders.agentsDir}>
          {folders.agentsDir}
        </span>
        {/* A capped scan must say so here; a bare "1,000 skills" reads as the whole folder. */}
        <span className="shrink-0 tabular-nums text-2xs text-subtle">
          {!folders.agentsFound
            ? "not found"
            : folders.agentsTruncated
              ? `${folders.agentsCount.toLocaleString()} of ${(folders.agentsTotal ?? 0).toLocaleString()} scanned`
              : `${folders.agentsCount} skill${folders.agentsCount === 1 ? "" : "s"}`}
        </span>
      </div>
      {folders.agentsTruncated ? (
        <p className="pl-5 text-2xs text-warn-text">
          Only the first {folders.agentsCount.toLocaleString()} folders are read.{" "}
          {Math.max(0, (folders.agentsTotal ?? 0) - folders.agentsCount).toLocaleString()} more were not scanned.
        </p>
      ) : null}
      {folders.folders.map((folder) => (
        <div key={folder} className="group flex items-center gap-2 text-xs">
          <PuzzlePieceIcon size={13} className={cn("shrink-0", seedTone(folder))} />
          <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg" title={folder}>
            {folder}
          </span>
          <button
            type="button"
            aria-label={`Remove ${folder}`}
            title="Stop scanning this folder"
            onClick={() => void controller.removeSkillFolder(folder)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg"
          >
            <TrashIcon size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** One more remote skill feed, by index.json URL. The server pulls it before saving. */
export function SkillFeedForm() {
  const controller = useController();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const clean = url.trim();
    if (!clean || busy) {
      return;
    }
    setBusy(true);
    try {
      await controller.addSkillFeed(clean);
      setUrl("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <input
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            void add();
          }
        }}
        placeholder="https://example.com/skills/index.json"
        aria-label="Skill feed index URL"
        spellCheck={false}
        className="h-7 min-w-0 flex-1 rounded-md bg-sunken px-2 font-mono text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
      />
      <Button size="sm" variant="secondary" disabled={!url.trim() || busy} onClick={() => void add()}>
        {busy ? "Pulling…" : "Add"}
      </Button>
    </div>
  );
}

/** Pulled feeds with refresh and remove buttons. Feed skills need one approval before they apply. */
export function SkillFeedRows() {
  const controller = useController();
  const feeds = useApp((s) => s.skillFeeds);
  const [busy, setBusy] = useState<string | null>(null);
  const [updates, setUpdates] = useState<Record<string, SkillFeedUpdateView>>({});
  const loadUpdates = useCallback(() => {
    void controller.skillFeedUpdates().then((list) => setUpdates(Object.fromEntries(list.map((update) => [update.id, update]))));
  }, [controller]);
  useEffect(() => {
    if (feeds === null) {
      void controller.loadSkillFeeds().catch(() => undefined);
    } else if (feeds.length > 0) {
      loadUpdates();
    }
  }, [controller, feeds, loadUpdates]);
  if (!feeds) {
    return <p className="text-xs text-subtle">Loading…</p>;
  }
  if (feeds.length === 0) {
    return <p className="text-xs text-subtle">No feeds yet. Remote skills ask once before they ever apply.</p>;
  }
  const refresh = async (id: string) => {
    if (busy) {
      return;
    }
    setBusy(id);
    try {
      await controller.refreshSkillFeed(id);
      loadUpdates();
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex w-full flex-col gap-1">
      {feeds.map((feed) => (
        <div key={feed.id} className="group flex items-center gap-2 text-xs">
          <PuzzlePieceIcon size={13} className={cn("shrink-0", seedTone(feed.id))} />
          <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg" title={feed.url}>
            {feed.url}
          </span>
          <span className="shrink-0 tabular-nums text-2xs text-subtle">
            {feed.skills.length} skill{feed.skills.length === 1 ? "" : "s"}
          </span>
          {updates[feed.id]?.updateAvailable ? (
            <span
              className="shrink-0 rounded bg-accent-text px-1 py-px text-2xs font-semibold text-black"
              title={`New or changed: ${updates[feed.id]?.changed.join(", ") || "feed index"}. Refresh to pull them; approval rules still apply.`}
            >
              Update
            </span>
          ) : updates[feed.id]?.error ? (
            <span className="shrink-0 text-2xs text-warn-text" title={updates[feed.id]?.error ?? undefined}>
              check failed
            </span>
          ) : null}
          <button
            type="button"
            aria-label={`Refresh ${feed.url}`}
            title="Re-pull this feed"
            disabled={busy !== null}
            onClick={() => void refresh(feed.id)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
          >
            <ArrowClockwiseIcon size={13} />
          </button>
          <button
            type="button"
            aria-label={`Remove ${feed.url}`}
            title="Stop pulling this feed"
            onClick={() => void controller.removeSkillFeed(feed.id)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg"
          >
            <TrashIcon size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * A workspace's skills for picking: click one to start typing its /command in the composer.
 *
 * Paged, one slice at a time: the folder on this machine holds far more skills than a browser should
 * hold at once, so the list grows as it is scrolled and the request carries only the page asked for.
 */
export function WorkspaceSkills(props: { sessionId: string; cwd: string; onPick: () => void; query?: string }) {
  const controller = useController();
  const selection = useApp((s) => s.sessionSkills[props.sessionId]);
  const catalogSkills = useApp((s) => s.skills[props.cwd]?.skills);
  const query = (props.query ?? "").trim();
  const [skills, setSkills] = useState<SkillEntry[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [next, setNext] = useState<number | null>(0);
  /** Folders the search has actually opened here, so a short answer can say how short it is. */
  const [examined, setExamined] = useState(0);
  /** True when the scan stopped at its folder budget with folders left unread. */
  const [capped, setCapped] = useState(false);
  /** Where a search's answer came from, and whether the index behind it was still building. */
  const [source, setSource] = useState<SkillSearchView["source"] | null>(null);
  const [indexState, setIndexState] = useState<SkillSearchView["state"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** The query the shown list answers; while a newer search runs, the old list stays up. */
  const [shownQuery, setShownQuery] = useState("");
  const sentinel = useRef<HTMLLIElement>(null);
  const busy = useRef(false);
  const runRef = useRef(0);
  // A new folder or a new search reloads from the first page, but the old list stays up until
  // the answer lands: clearing it per keystroke is what made the strip collapse and flicker.
  // Debounced like the file search, so one search runs per pause rather than per key.
  useEffect(() => {
    const run = ++runRef.current;
    let live = true;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      const term = query;
      (term === ""
        ? controller.skillPage(props.cwd, 0, term)
        : controller.searchSkills(0, term)
      )
        .then((page) => {
          if (!live || run !== runRef.current) {
            return;
          }
          setSkills(page.skills);
          setTotal(page.total);
          setNext(page.next);
          setExamined(page.examined);
          setCapped(page.capped);
          if (term !== "") {
            const search = page as SkillSearchView;
            setSource(search.source);
            setIndexState(search.state);
          } else {
            setSource(null);
            setIndexState(null);
          }
          setShownQuery(term);
        })
        .catch((caught) => {
          if (live && run === runRef.current) {
            setError(errorMessage(caught));
          }
        })
        .finally(() => {
          if (live && run === runRef.current) {
            setLoading(false);
          }
        });
    }, 160);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [controller, props.cwd, query]);
  // The next page of the LIST's query: the typed query may already have moved on.
  const loadMore = useCallback(
    async (offset: number) => {
      if (busy.current) {
        return;
      }
      busy.current = true;
      setLoading(true);
      const run = runRef.current;
      try {
        const term = shownQuery;
        // Browsing reads a page of folders; a search asks the index, which covers every folder it read.
        const page = term === "" ? await controller.skillPage(props.cwd, offset, term) : await controller.searchSkills(offset, term);
        if (run !== runRef.current) {
          return;
        }
        setSkills((previous) => [...previous, ...page.skills]);
        setTotal(page.total);
        setNext(page.next);
        setExamined((previous) => previous + page.examined);
        setCapped(page.capped);
        setError(null);
      } catch (caught) {
        if (run === runRef.current) {
          setError(errorMessage(caught));
        }
      } finally {
        busy.current = false;
        if (run === runRef.current) {
          setLoading(false);
        }
      }
    },
    [controller, props.cwd, shownQuery],
  );
  // Opening the strip is what starts the index build on a fresh install; it runs behind this list.
  useEffect(() => {
    void controller.skillIndexStatus().catch(() => undefined);
    void controller.loadSessionSkills(props.sessionId);
  }, [controller, props.sessionId]);
  // The next page is asked for when the end of the list comes into view.
  useEffect(() => {
    const node = sentinel.current;
    if (!node || next === null || next === 0 || loading) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore(next);
        }
      },
      { rootMargin: "160px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [next, loading, loadMore]);
  const pick = (skill: SkillEntry) => {
    controller.prefillComposer(props.sessionId, `/${skill.name} `);
    props.onPick();
  };
  const allowedInSession = (skill: SkillEntry): boolean => !Array.isArray(selection) || selection.includes(skill.id);
  /** Ticks a skill in or out of this session only; unticking the first one starts from the loaded catalog. */
  const toggleInSession = (skill: SkillEntry) => {
    const current = Array.isArray(selection) ? selection : (catalogSkills ?? skills).map((entry) => entry.id);
    const next = current.includes(skill.id) ? current.filter((id) => id !== skill.id) : [...current, skill.id];
    void controller.setSessionSkillSelection(props.sessionId, next);
  };
  // Empty states hold their height: the strip must not collapse while a search runs.
  if (error && skills.length === 0) {
    return <p className="flex min-h-28 items-center justify-center px-2 py-6 text-center text-xs text-subtle">{error}</p>;
  }
  if (skills.length === 0) {
    const searched = examined.toLocaleString();
    return (
      <p className="flex min-h-28 items-center justify-center px-2 py-6 text-center text-xs text-subtle">
        {loading || query !== shownQuery
          ? "Loading skills…"
          : query === ""
            ? "No skills here. Add a folder below."
            : total !== null && examined < total
              ? `No match for “${query}” in the first ${searched} of ${total.toLocaleString()} folders searched — type more of the name to narrow it.`
              : `No match for “${query}” in ${searched} folder${examined === 1 ? "" : "s"} searched.`}
      </p>
    );
  }
  const unscanned = total === null ? 0 : Math.max(0, total - examined);
  const refreshing = loading && query !== shownQuery;
  return (
    <>
      {error ? <p className="px-2 pt-1 text-2xs text-subtle">{error}</p> : null}
      <p className="px-2 pt-1 pb-0.5 text-2xs tabular-nums text-subtle">
        {shownQuery === ""
          ? `${skills.length.toLocaleString()} of ${total === null ? "…" : total.toLocaleString()} skills`
          : `${skills.length.toLocaleString()} match${skills.length === 1 ? "" : "es"} in ${examined.toLocaleString()} of ${
              total === null ? "…" : total.toLocaleString()
            } folders searched`}
        {refreshing ? " — Loading…" : ""}
      </p>
      {Array.isArray(selection) ? (
        <p className="px-2 pb-0.5 text-2xs text-subtle">
          Only {selection.length} skill{selection.length === 1 ? "" : "s"} allowed in this thread.{" "}
          <button
            type="button"
            className="underline decoration-dotted underline-offset-2 hover:text-fg"
            onClick={() => void controller.setSessionSkillSelection(props.sessionId, null)}
          >
            Use all skills
          </button>
        </p>
      ) : null}
      {shownQuery !== "" && indexState === "scanning" ? (
        <p className="px-2 pb-1 text-2xs text-subtle">
          The skill index is still being built, so this search read the folders directly.
        </p>
      ) : null}
      {shownQuery !== "" && capped && unscanned > 0 ? (
        // The scan budget is real: a folder it never opened could hold a match, so say so plainly.
        <p className="px-2 pb-1 text-2xs text-warn-text">
          The search stopped after {examined.toLocaleString()} of {total?.toLocaleString()} folders, so a match could
          still be in the {unscanned.toLocaleString()} it did not read. Scroll for more, or add more of the name.
        </p>
      ) : null}
      <ul className="max-h-64 overflow-y-auto">
      {skills.map((skill) => (
        <li key={skill.id} className="flex items-center gap-0.5 pr-1">
          <button
            type="button"
            aria-pressed={allowedInSession(skill)}
            aria-label={allowedInSession(skill) ? `Remove ${skill.name} from this thread` : `Allow ${skill.name} in this thread`}
            title={allowedInSession(skill) ? "Allowed in this thread — click to remove" : "Not allowed in this thread — click to allow"}
            onClick={() => toggleInSession(skill)}
            className={cn(
              "ml-0.5 flex size-6 shrink-0 items-center justify-center rounded-md transition-colors",
              allowedInSession(skill) ? "bg-accent-text/15 text-accent" : "text-subtle hover:bg-hover hover:text-fg",
            )}
          >
            <CheckIcon size={13} className={allowedInSession(skill) ? undefined : "opacity-30"} />
          </button>
          <button
            type="button"
            onClick={() => pick(skill)}
            title={skill.description || skill.name}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent-text/10 focus-visible:bg-accent-text/10 focus-visible:outline-none"
          >
            <PuzzlePieceIcon size={13} className={cn("shrink-0", seedTone(skill.name))} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-mono text-[11.5px] text-fg">/{skill.name}</span>
              {skill.shortDescription || skill.description ? (
                <span className={cn("block truncate text-2xs text-subtle")}>{skill.shortDescription || skill.description}</span>
              ) : null}
            </span>
            {skill.scope === "folder" ? (
              <span className="shrink-0 rounded bg-accent-text px-1 py-px text-2xs font-semibold text-black">folder</span>
            ) : null}
          </button>
        </li>
        ))}
        <li ref={sentinel} className="px-2 py-1 text-2xs text-subtle">
          {next === null
            ? shownQuery === ""
              ? "End of list"
              : `End of matches in ${examined.toLocaleString()} folder${examined === 1 ? "" : "s"}`
            : loading
              ? "Loading more…"
              : capped
                ? "Scroll to search the next folders"
                : "Scroll for more"}
        </li>
      </ul>
    </>
  );
}
