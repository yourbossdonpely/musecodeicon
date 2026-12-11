import { useEffect, useRef, useState } from "react";
import { shallowEqual, useApp, useController } from "../../app/context.js";
import { getBrowserPane } from "../../app/browserPane.js";
import { activeBrowserTab, browserCloseTab, EMPTY_BROWSER_TABS, isSearchQuery, normalizeUrl, pageContextFromSnapshot, parseConsoleEntries, type BrowserConsoleEntry } from "../../model/browser.js";
import type { BrowserDownloadEvent, BrowserPaneRect, ResearchResult } from "../../types.js";
import { ArrowClockwiseIcon, ArrowLeftIcon, ArrowRightIcon, ArrowSquareOutIcon, GlobeIcon, PlusIcon, RobotIcon, TerminalWindowIcon, XIcon } from "../ui/icons.js";
import { Tip } from "../ui/overlays.js";
import { IconButton, Spinner } from "../ui/primitives.js";

/** Measures the page area in logical pixels for the native pane to cover. */
function measurePage(el: HTMLElement | null): BrowserPaneRect {
  const box = el?.getBoundingClientRect();
  return { x: box?.left ?? 0, y: box?.top ?? 0, width: box?.width ?? 0, height: box?.height ?? 0 };
}

/** A tab chip's short label: the page's host, or the blank tab's name. */
function tabLabel(url: string | null): string {
  if (!url) {
    return "New tab";
  }
  try {
    return new URL(url).hostname || url;
  } catch {
    return url.slice(0, 24);
  }
}

/** A download row's file name: the saved path's tail, falling back to the URL's tail. */
function downloadName(download: BrowserDownloadEvent): string {
  const fromPath = download.destination.split(/[\\/]/).filter(Boolean).at(-1);
  if (fromPath) {
    return fromPath;
  }
  try {
    return new URL(download.url).pathname.split("/").filter(Boolean).at(-1) ?? download.url;
  } catch {
    return download.url;
  }
}

/**
 * The in-app browser tab. On the desktop shell the page is a native webview pane the
 * shell draws over the page area; everywhere else (or when the pane fails) an iframe
 * renders instead. Research results and the empty state always render in the UI itself.
 */
export function BrowserView(props: { sessionId: string }) {
  const controller = useController();
  const tabsState = useApp((s) => s.browserTabs[props.sessionId] ?? EMPTY_BROWSER_TABS, shallowEqual);
  const tab = activeBrowserTab(tabsState);
  const mcpServers = useApp((s) => s.mcpServers);
  const pane = getBrowserPane();
  const [address, setAddress] = useState(tab.current ?? "");
  const [results, setResults] = useState<ResearchResult[] | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [mcpChecked, setMcpChecked] = useState(false);
  const [nativeFailed, setNativeFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [consoleEntries, setConsoleEntries] = useState<BrowserConsoleEntry[] | null>(null);
  const [consoleBusy, setConsoleBusy] = useState(false);
  const [downloads, setDownloads] = useState<BrowserDownloadEvent[]>([]);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const shownRef = useRef(false);
  const currentRef = useRef(tab.current);
  currentRef.current = tab.current;
  const native = pane !== null && !nativeFailed;
  const showPage = !results && !searching && tab.current !== null;

  useEffect(() => {
    setAddress(tab.current ?? "");
  }, [tab.current]);
  useEffect(() => {
    if (mcpServers === null && !mcpChecked) {
      void controller.loadMcpServers(true).finally(() => setMcpChecked(true));
    }
  }, [controller, mcpServers, mcpChecked]);

  // The native pane lives only while a page (not results, not the empty state) shows.
  // Navigations inside it report back through events; our own go through show/navigate calls.
  useEffect(() => {
    if (!pane || nativeFailed || !showPage) {
      if (shownRef.current) {
        shownRef.current = false;
        if (pane && !nativeFailed) {
          void pane.hide().catch(() => undefined);
        }
      }
      return;
    }
    let cancelled = false;
    void pane
      .show(currentRef.current, measurePage(pageRef.current))
      .then(
        () => {
          if (!cancelled) {
            shownRef.current = true;
          }
        },
        () => {
          if (!cancelled) {
            setNativeFailed(true);
          }
        },
      );
    const stopNav = pane.onNavigated((url) => controller.browserSync(props.sessionId, url));
    const stopLoad = pane.onLoaded((url) => controller.browserSync(props.sessionId, url));
    const stopNew = pane.onNewWindow((url) => {
      controller.browserNewTab(props.sessionId, url);
      if (shownRef.current) {
        void pane.show(url, measurePage(pageRef.current)).catch(() => undefined);
      }
    });
    const stopDownload = pane.onDownload((event) => {
      setDownloads((previous) => {
        const at = previous.findIndex((download) => download.id === event.id);
        if (at < 0) {
          return [...previous.slice(-19), event];
        }
        return previous.map((download, index) => (index === at ? event : download));
      });
    });
    return () => {
      cancelled = true;
      stopNav();
      stopLoad();
      stopNew();
      stopDownload();
      shownRef.current = false;
      void pane.hide().catch(() => undefined);
    };
    // The live URL rides a ref: in-pane link clicks sync state without re-showing the pane.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pane, nativeFailed, showPage, props.sessionId, controller]);

  // The pane floats over the window, so the UI re-places it whenever the page area moves.
  useEffect(() => {
    if (!pane || nativeFailed || !showPage) {
      return;
    }
    const place = () => {
      if (shownRef.current) {
        void pane.setRect(measurePage(pageRef.current)).catch(() => undefined);
      }
    };
    const observer = new ResizeObserver(place);
    if (pageRef.current) {
      observer.observe(pageRef.current);
    }
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [pane, nativeFailed, showPage]);

  const browse = mcpServers?.find((server) => server.name.toLowerCase() === "browse");
  const agentBrowsing = mcpServers === null ? (mcpChecked ? undefined : null) : browse?.enabled === true;

  const search = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || searching) {
      return;
    }
    // Results render in the UI, so the native pane must get out of the way first.
    if (pane && shownRef.current) {
      shownRef.current = false;
      void pane.hide().catch(() => undefined);
    }
    setSearching(true);
    setQuery(trimmed);
    try {
      setResults(await controller.researchSearch(trimmed));
    } finally {
      setSearching(false);
    }
  };
  const openAddress = (url: string) => {
    controller.browserNavigate(props.sessionId, url);
    // A hidden pane is shown by the lifecycle effect; a visible one navigates here.
    if (native && pane && shownRef.current) {
      void pane.show(url, measurePage(pageRef.current)).then(
        () => undefined,
        () => setNativeFailed(true),
      );
    }
  };
  /** Points the shared native pane at a tab's page (blank tabs hide it via the lifecycle effect). */
  const showTabUrl = (url: string | null) => {
    if (native && pane && shownRef.current && url) {
      void pane.show(url, measurePage(pageRef.current)).then(
        () => undefined,
        () => setNativeFailed(true),
      );
    }
  };
  const switchTab = (index: number) => {
    controller.browserActivateTab(props.sessionId, index);
    setResults(null);
    showTabUrl(tabsState.tabs[index]?.current ?? null);
  };
  const closeTab = (index: number) => {
    const next = browserCloseTab(tabsState, index);
    controller.browserCloseTab(props.sessionId, index);
    setResults(null);
    showTabUrl(activeBrowserTab(next).current);
  };
  const newTab = () => {
    controller.browserNewTab(props.sessionId);
    setResults(null);
  };
  const submit = () => {
    if (!address.trim()) {
      return;
    }
    if (isSearchQuery(address)) {
      void search(address);
      return;
    }
    setResults(null);
    openAddress(normalizeUrl(address));
  };
  const openResult = (url: string) => {
    setResults(null);
    openAddress(url);
  };
  const goBack = () => {
    if (native && pane) {
      void pane.back().catch(() => setNativeFailed(true));
    } else {
      controller.browserBack(props.sessionId);
    }
  };
  const goForward = () => {
    if (native && pane) {
      void pane.forward().catch(() => setNativeFailed(true));
    } else {
      controller.browserForward(props.sessionId);
    }
  };
  const ask = async (url: string) => {
    if (asking) {
      return;
    }
    setAsking(true);
    try {
      // The agent reads what the page shows right now, not just its address.
      let context: string | null = null;
      if (native && pane) {
        try {
          context = pageContextFromSnapshot(await pane.snapshot());
        } catch {
          context = null;
        }
      }
      controller.askAgentAboutPage(props.sessionId, url, context);
    } finally {
      setAsking(false);
    }
  };
  const refreshConsole = async () => {
    if (!native || !pane) {
      setConsoleEntries(null);
      return;
    }
    setConsoleBusy(true);
    try {
      setConsoleEntries(parseConsoleEntries(await pane.console()));
    } catch {
      setConsoleEntries([]);
    } finally {
      setConsoleBusy(false);
    }
  };
  const clearConsole = async () => {
    if (!native || !pane) {
      return;
    }
    try {
      await pane.consoleClear();
      setConsoleEntries([]);
    } catch {
      void refreshConsole();
    }
  };
  // Opening the drawer (or changing page under it) reads the ring fresh.
  useEffect(() => {
    if (consoleOpen) {
      void refreshConsole();
    }
    // refreshConsole reads pane/native/tab.current through refs of this render; the drawer
    // re-reads on its own open/page changes, which are the deps that matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consoleOpen, tab.current]);

  return (
    <div className="flex h-full flex-col bg-bg">
      <div className="flex shrink-0 items-center gap-1 border-b border-line px-2 py-1.5">
        <Tip label="Back">
          <IconButton label="Back" disabled={!native && tab.back.length === 0} onClick={goBack}>
            <ArrowLeftIcon size={15} />
          </IconButton>
        </Tip>
        <Tip label="Forward">
          <IconButton label="Forward" disabled={!native && tab.fwd.length === 0} onClick={goForward}>
            <ArrowRightIcon size={15} />
          </IconButton>
        </Tip>
        {native ? (
          <Tip label="Reload">
            <IconButton label="Reload" disabled={!showPage} onClick={() => pane && void pane.reload().catch(() => setNativeFailed(true))}>
              <ArrowClockwiseIcon size={15} />
            </IconButton>
          </Tip>
        ) : null}
        <form
          className="flex min-w-0 flex-1 items-center"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <input
            aria-label="Address or search"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="Type an address, or search the web"
            spellCheck={false}
            className="h-7 min-w-0 flex-1 rounded-md bg-hover px-2 text-xs text-fg outline-none placeholder:text-subtle focus:ring-1 focus:ring-accent"
          />
        </form>
        {tab.current ? (
          <>
            <Tip label="Open externally">
              <a
                aria-label="Open externally"
                href={tab.current}
                target="_blank"
                rel="noreferrer"
                className="flex size-7 items-center justify-center rounded-md text-muted transition-colors duration-100 hover:bg-hover hover:text-fg"
              >
                <ArrowSquareOutIcon size={15} />
              </a>
            </Tip>
            <Tip label="Ask the agent about this page">
              <IconButton label="Ask the agent about this page" disabled={asking} onClick={() => tab.current && void ask(tab.current)}>
                <RobotIcon size={15} />
              </IconButton>
            </Tip>
            <Tip label={native ? "Page console" : "Page console (desktop pane only)"}>
              <IconButton label="Page console" disabled={asking} onClick={() => setConsoleOpen((open) => !open)}>
                <TerminalWindowIcon size={15} />
              </IconButton>
            </Tip>
          </>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5 border-b border-line px-3 py-1 text-[11px] text-subtle">
        <span className={`size-1.5 rounded-full ${agentBrowsing === null || agentBrowsing === undefined ? "bg-subtle" : agentBrowsing ? "bg-ok" : "bg-warn"}`} />
        {agentBrowsing === null
          ? "Checking whether the agent can browse…"
          : agentBrowsing === undefined
            ? "Agent browsing is unknown: the MCP list did not answer."
            : agentBrowsing
              ? "The agent can browse via the browse MCP server."
              : "The agent cannot browse: the browse MCP server is off or missing."}
      </div>
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-2 py-1">
        {tabsState.tabs.map((entry, index) => (
          <span
            key={index}
            className={`flex shrink-0 items-center gap-1 rounded-md py-1 pl-2 pr-1 text-[11px] ${
              index === tabsState.active ? "bg-accent-text/15 text-fg" : "text-muted hover:bg-hover"
            }`}
          >
            <button type="button" className="flex min-w-0 items-center gap-1.5" title={entry.current ?? "New tab"} onClick={() => switchTab(index)}>
              <GlobeIcon size={11} className="shrink-0" />
              <span className="max-w-36 truncate">{tabLabel(entry.current)}</span>
            </button>
            {tabsState.tabs.length > 1 ? (
              <button
                type="button"
                aria-label={`Close tab ${tabLabel(entry.current)}`}
                className="flex size-5 shrink-0 items-center justify-center rounded hover:bg-hover hover:text-fg"
                onClick={() => closeTab(index)}
              >
                <XIcon size={11} />
              </button>
            ) : null}
          </span>
        ))}
        <IconButton label="New tab" onClick={newTab}>
          <PlusIcon size={14} />
        </IconButton>
      </div>
      {downloads.length > 0 ? (
        <ul className="max-h-28 shrink-0 overflow-y-auto border-b border-line px-3 py-1.5">
          {downloads.map((download) => (
            <li key={download.id} className="flex items-center gap-2 py-0.5 text-[11px]">
              <span className="min-w-0 flex-1 truncate text-fg">{downloadName(download)}</span>
              <span className="shrink-0 text-subtle">
                {download.phase === "finished" ? (download.success ? "Saved" : "Failed") : "Downloading…"}
              </span>
              {download.phase === "finished" && download.success ? (
                <button
                  type="button"
                  className="shrink-0 rounded px-1.5 py-0.5 text-accent hover:bg-hover"
                  onClick={() => {
                    if (pane) {
                      void pane.revealDownload(download.id).catch(() => undefined);
                    }
                  }}
                >
                  Reveal
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1">
        {searching ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted">
            <Spinner size={16} />
            <span>Searching the web for “{query}”…</span>
          </div>
        ) : results ? (
          <ResearchResults results={results} query={query} onOpen={openResult} onAsk={(url) => void ask(url)} asking={asking} />
        ) : tab.current ? (
          native ? (
            <div ref={pageRef} aria-hidden="true" className="h-full w-full bg-bg" />
          ) : (
            <iframe title="Browser" src={tab.current} sandbox="allow-forms allow-popups allow-scripts allow-same-origin" className="h-full w-full border-0 bg-bg" />
          )
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <GlobeIcon size={28} className="text-subtle" />
            <p className="text-xs text-muted">Type an address above to browse it here, or type a question to search the web.</p>
            <p className="text-[11px] text-subtle">Some sites refuse to load inside apps; the external button always opens them in your browser.</p>
          </div>
        )}
        </div>
        {consoleOpen && tab.current && !results && !searching ? (
          <ConsoleDrawer
            native={native}
            entries={consoleEntries}
            busy={consoleBusy}
            onRefresh={() => void refreshConsole()}
            onClear={() => void clearConsole()}
            onClose={() => setConsoleOpen(false)}
          />
        ) : null}
      </div>
    </div>
  );
}

/** The page's own console and uncaught errors, recorded by the pane hook since it opened. */
function ConsoleDrawer(props: {
  native: boolean;
  entries: BrowserConsoleEntry[] | null;
  busy: boolean;
  onRefresh: () => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const levelClass = (level: BrowserConsoleEntry["level"]): string =>
    level === "error" ? "text-danger-text" : level === "warn" ? "text-warn" : "text-subtle";
  return (
    <div className="flex h-44 shrink-0 flex-col border-t border-line bg-bg">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-line px-3 py-1 text-[11px] text-muted">
        <TerminalWindowIcon size={13} />
        <span className="font-medium text-fg">Page console</span>
        <span className="flex-1" />
        <button type="button" className="rounded px-1.5 py-0.5 hover:bg-hover hover:text-fg disabled:opacity-50" disabled={!props.native || props.busy} onClick={props.onRefresh}>
          Refresh
        </button>
        <button type="button" className="rounded px-1.5 py-0.5 hover:bg-hover hover:text-fg disabled:opacity-50" disabled={!props.native || props.entries === null} onClick={props.onClear}>
          Clear
        </button>
        <IconButton label="Close console drawer" onClick={props.onClose}>
          <XIcon size={13} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-1.5">
        {!props.native ? (
          <p className="text-[11px] text-subtle">
            The console drawer needs the desktop native pane. This embedded frame cannot be read from outside.
          </p>
        ) : props.entries === null ? (
          <p className="text-[11px] text-subtle">{props.busy ? "Reading the page console…" : "Nothing read yet — Refresh."}</p>
        ) : props.entries.length === 0 ? (
          <p className="text-[11px] text-subtle">Nothing recorded yet. Console calls and errors after the pane opened appear here.</p>
        ) : (
          <ul>
            {props.entries.map((entry, index) => (
              <li key={index} className="flex items-start gap-2 py-0.5 text-[11px]">
                <span className={`w-10 shrink-0 font-medium uppercase ${levelClass(entry.level)}`}>{entry.level}</span>
                <span className="min-w-0 whitespace-pre-wrap break-words text-fg">{entry.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ResearchResults(props: { results: ResearchResult[]; query: string; onOpen: (url: string) => void; onAsk: (url: string) => void; asking: boolean }) {
  if (props.results.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <p className="text-xs text-muted">No results for “{props.query}”.</p>
      </div>
    );
  }
  return (
    <ul className="h-full overflow-y-auto px-3 py-2">
      {props.results.map((result) => (
        <li key={result.url} className="group flex items-start gap-2 rounded-md px-2 py-2 hover:bg-hover">
          <div className="min-w-0 flex-1">
            <button type="button" onClick={() => props.onOpen(result.url)} className="block w-full truncate text-left text-xs font-medium text-accent hover:underline">
              {result.title || result.url}
            </button>
            <p className="truncate text-[11px] text-subtle">{result.url}</p>
            {result.snippet ? <p className="mt-0.5 line-clamp-2 text-xs text-muted">{result.snippet}</p> : null}
          </div>
          <Tip label="Ask the agent about this page">
            <IconButton label={`Ask the agent about ${result.title || result.url}`} disabled={props.asking} onClick={() => props.onAsk(result.url)}>
              <RobotIcon size={15} />
            </IconButton>
          </Tip>
        </li>
      ))}
    </ul>
  );
}
