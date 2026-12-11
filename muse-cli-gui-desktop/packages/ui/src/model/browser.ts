/** Pure helpers for the in-app browser tab: URL handling and per-thread nav history. */

export interface BrowserTabState {
  current: string | null;
  back: string[];
  fwd: string[];
}

/** One recorded console call from the page hook: its level and joined text. */
export interface BrowserConsoleEntry {
  level: "log" | "warn" | "error";
  text: string;
}

/** Parses the pane's console ring JSON; anything unparseable reads as no entries. */
export function parseConsoleEntries(raw: string): BrowserConsoleEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const entries: BrowserConsoleEntry[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (typeof record["text"] !== "string") {
      continue;
    }
    const level = record["level"];
    entries.push({
      level: level === "warn" || level === "error" ? level : "log",
      text: record["text"],
    });
  }
  return entries;
}

export const EMPTY_BROWSER_TAB: BrowserTabState = { current: null, back: [], fwd: [] };

const MAX_HISTORY = 50;

/** Adds https:// when the scheme is missing; trims whitespace. */
export function normalizeUrl(raw: string): string {
  const text = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    return text;
  }
  return `https://${text}`;
}

/** True when the omnibox text reads as a search query rather than an address. */
export function isSearchQuery(raw: string): boolean {
  const text = raw.trim();
  if (!text) {
    return true;
  }
  if (/\s/.test(text)) {
    return true;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    return false;
  }
  // Bare hosts need a dot and no leading/trailing dot; localhost is an address.
  const host = text.split("/")[0] ?? "";
  if (host.toLowerCase() === "localhost" || host.toLowerCase().startsWith("localhost:")) {
    return false;
  }
  return !(host.includes(".") && !host.startsWith(".") && !host.endsWith("."));
}

/** Navigate: pushes the current page back, clears forward, caps history. */
export function browserGo(state: BrowserTabState, url: string): BrowserTabState {
  if (url === state.current) {
    return state;
  }
  const back = state.current ? [...state.back, state.current].slice(-MAX_HISTORY) : state.back;
  return { current: url, back, fwd: [] };
}

/** Back/forward move the cursor; no-ops at either end return the state as-is. */
export function browserBack(state: BrowserTabState): BrowserTabState {
  if (state.back.length === 0 || !state.current) {
    return state;
  }
  const previous = state.back[state.back.length - 1] as string;
  return { current: previous, back: state.back.slice(0, -1), fwd: [state.current, ...state.fwd].slice(0, MAX_HISTORY) };
}

export function browserForward(state: BrowserTabState): BrowserTabState {
  if (state.fwd.length === 0 || !state.current) {
    return state;
  }
  const [next, ...rest] = state.fwd as [string, ...string[]];
  return { current: next, back: [...state.back, state.current].slice(-MAX_HISTORY), fwd: rest };
}

/** Every tab a thread's browser holds, and which one is showing. One shared native pane serves them all. */
export interface BrowserTabsState {
  tabs: BrowserTabState[];
  active: number;
}

export const EMPTY_BROWSER_TABS: BrowserTabsState = { tabs: [EMPTY_BROWSER_TAB], active: 0 };

/** The tab currently showing; an out-of-range active index reads as the last tab. */
export function activeBrowserTab(state: BrowserTabsState): BrowserTabState {
  return state.tabs[Math.min(Math.max(0, state.active), state.tabs.length - 1)] ?? EMPTY_BROWSER_TAB;
}

function withActiveTab(state: BrowserTabsState, tab: BrowserTabState): BrowserTabsState {
  const active = Math.min(Math.max(0, state.active), state.tabs.length - 1);
  return { ...state, tabs: state.tabs.map((entry, index) => (index === active ? tab : entry)) };
}

/** Navigates the active tab, recording its history. */
export function browserTabsGo(state: BrowserTabsState, url: string): BrowserTabsState {
  return withActiveTab(state, browserGo(activeBrowserTab(state), url));
}

export function browserTabsBack(state: BrowserTabsState): BrowserTabsState {
  return withActiveTab(state, browserBack(activeBrowserTab(state)));
}

export function browserTabsForward(state: BrowserTabsState): BrowserTabsState {
  return withActiveTab(state, browserForward(activeBrowserTab(state)));
}

/** Syncs the active tab to a URL the pane reached on its own (link clicks), keeping history. */
export function browserTabsSync(state: BrowserTabsState, url: string): BrowserTabsState {
  const tab = activeBrowserTab(state);
  return tab.current === url ? state : withActiveTab(state, { ...tab, current: url });
}

/**
 * Opens a new tab and activates it. A lone blank tab is reused for the navigation instead of
 * leaving an empty tab behind, so the first address a thread opens does not strand a stub.
 */
export function browserNewTab(state: BrowserTabsState, url: string | null = null): BrowserTabsState {
  if (state.tabs.length === 1 && activeBrowserTab(state).current === null && url !== null) {
    return browserTabsGo(state, url);
  }
  const tab: BrowserTabState = url === null ? EMPTY_BROWSER_TAB : browserGo(EMPTY_BROWSER_TAB, url);
  return { tabs: [...state.tabs, tab], active: state.tabs.length };
}

/** Closes one tab; the neighbor slides in, and closing the last tab leaves one blank tab. */
export function browserCloseTab(state: BrowserTabsState, index: number): BrowserTabsState {
  if (index < 0 || index >= state.tabs.length) {
    return state;
  }
  const tabs = state.tabs.filter((_, entry) => entry !== index);
  if (tabs.length === 0) {
    return EMPTY_BROWSER_TABS;
  }
  const active = index < state.active ? state.active - 1 : Math.min(state.active, tabs.length - 1);
  return { tabs, active };
}

/** Makes another tab the showing one; out-of-range indexes are ignored. */
export function browserActivateTab(state: BrowserTabsState, index: number): BrowserTabsState {
  return index < 0 || index >= state.tabs.length || index === state.active ? state : { ...state, active: index };
}

/** Renders a native pane snapshot as ask-agent prompt context; unparseable input reads as none. */
export function pageContextFromSnapshot(raw: string): string | null {
  let snap: unknown;
  try {
    snap = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!snap || typeof snap !== "object") {
    return null;
  }
  const record = snap as Record<string, unknown>;
  const lines: string[] = [];
  if (typeof record["title"] === "string" && record["title"].trim()) {
    lines.push(`Title: ${record["title"].trim()}`);
  }
  if (Array.isArray(record["headings"])) {
    for (const heading of record["headings"].slice(0, 10)) {
      if (typeof heading === "string" && heading.trim()) {
        lines.push(`# ${heading.trim()}`);
      }
    }
  }
  if (Array.isArray(record["links"])) {
    for (const link of record["links"].slice(0, 20)) {
      if (link && typeof link === "object") {
        const item = link as Record<string, unknown>;
        if (typeof item["text"] === "string" && typeof item["href"] === "string") {
          lines.push(`- ${item["text"].trim().slice(0, 120)} (${item["href"].slice(0, 300)})`);
        }
      }
    }
  }
  if (typeof record["text"] === "string" && record["text"].trim()) {
    lines.push("---", record["text"].trim().slice(0, 2500));
  }
  return lines.length > 0 ? lines.join("\n") : null;
}
