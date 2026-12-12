import type {
  ApprovalMode,
  AttachmentView,
  EnvironmentStatus,
  FeedSettings,
  ModelOption,
  ProvidersSnapshot,
  OutgoingAttachment,
  PlanUsage,
  ProjectView,
  ReasoningEffort,
  SandboxSettings,
  SessionSummary,
  ShellRun,
  SkillEntry,
  TitleSettings,
  YoloSettings,
} from "../types.js";
import type { EchoAttachment, ThreadFold } from "./fold.js";
import type { UpdateState } from "./updates.js";
import { isTaskMode, type TaskMode } from "./modes.js";

/** A tiny external store: immutable snapshots plus change listeners, read through useSyncExternalStore-style hooks. */
export class Store<T> {
  private state: T;
  private readonly listeners = new Set<() => void>();

  constructor(initial: T) {
    this.state = initial;
  }

  get = (): T => this.state;

  set = (update: (state: T) => T): void => {
    const next = update(this.state);
    if (next === this.state) {
      return;
    }
    this.state = next;
    for (const listener of [...this.listeners]) {
      listener();
    }
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

export type GroupBy = "project" | "status";
export type ThemePref = "system" | "light" | "dark";
/** Syntax colours for code blocks, independent of the app's own light or dark theme. */
export const CODE_THEMES = ["musecodeicon", "ayu", "github", "vercel", "cursor", "catppuccin"] as const;
export type CodeTheme = (typeof CODE_THEMES)[number];

/** Interface zoom as a factor of 1, in fixed steps from 70% to 200%. */
export const ZOOM_STEPS = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5, 1.75, 2] as const;
export const ZOOM_MIN = ZOOM_STEPS[0];
export const ZOOM_MAX = ZOOM_STEPS[ZOOM_STEPS.length - 1];

export interface Prefs {
  groupBy: GroupBy;
  theme: ThemePref;
  codeTheme: CodeTheme;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  collapsedProjects: string[];
  /** Settled shelves the user opened: `project:<cwd>`, or `status` for the by-status view. */
  openShelves: string[];
  /**
   * Dock cards the user collapsed, as `goal:<sessionId>` or `plan:<sessionId>`. Only the closed ones are
   * kept, so a card opens by default and a thread the user has never touched costs nothing to remember.
   */
  collapsedCards: string[];
  /**
   * Dock cards the user closed, with the same keys (plus `tasks:<sessionId>`). A closed card stays out of the dock
   * until the user brings it back from the thread's top bar.
   */
  hiddenCards: string[];
  /** Files in the "files changed" card the user kept or undid, per thread; see `model/changes.ts`. */
  settledChanges: string[];
  /** Failed-turn notices the user closed, as `<sessionId>:<turnId>`, so a reloaded thread keeps them closed. */
  dismissedTurnErrors: string[];
  /** Raise a system notification when a thread needs attention while the window does not have it. */
  notifications: boolean;
  /** Play a chime when a turn ends or a thread asks for the user, with a popup that jumps to it. */
  notifyAlerts: boolean;
  /** When the user last viewed each thread (ISO). */
  lastSeen: Record<string, string>;
  /** Activity before the first launch is treated as already seen. */
  baseline: string;
  defaultMode: ApprovalMode;
  defaultModelId: string | null;
  effort: ReasoningEffort | null;
  /** The last project a new thread was started in. */
  lastProject: string | null;
  /** Contributor-tier data use was acknowledged. */
  contributorAck: boolean;
  /** Desktop app: download new versions as they appear and install them on close. */
  autoUpdate: boolean;
  /** Desktop app: no checking, downloading or installing updates until resumed. */
  updatesPaused: boolean;
  /** Interface zoom as a factor of 1; the desktop shell has no browser chrome to do this. */
  zoom: number;
  /** The file viewer beside a thread is open. */
  filesOpen: boolean;
  filesWidth: number;
  /** The version whose release notes were last shown, so an update shows what changed once. */
  lastSeenVersion: string | null;
  /** Session statistics pills above the composer: turns, speed and token usage for the open thread. */
  showTelemetry: boolean;
  /** A finished turn's steps stay listed instead of folding into one line; for reading with a screen reader. */
  expandWork: boolean;
  /**
   * While a turn is running, Enter steers the turn instead of queueing behind it; Cmd/Ctrl+Enter
   * queues instead. Off by default, so Enter queues unless the user opts in.
   */
  steerByDefault: boolean;
  /**
   * Approval modes from before YOLO was armed, survived across a reload so switching YOLO off still
   * restores them instead of falling back to onRequest. Null when YOLO has never been armed here.
   */
  preYolo: { defaultMode: ApprovalMode; threads: Record<string, ApprovalMode | null> } | null;
  /** Read-aloud voice: null means automatic, which prefers a female English voice. */
  voice: { uri: string; rate: number } | null;
  /** What new threads do: build, plan, research or debug framing for their prompts. */
  defaultTaskMode: TaskMode;
  /** Per-thread task framing, for threads set apart from the default. */
  threadModes: Record<string, TaskMode>;
  /** Plain prompts automatically apply the folder skill they match, instead of waiting for /skill. */
  skillRouting: boolean;
  /** Approved skill content hashes by skill id; a mismatch asks again instead of applying. */
  approvedSkillVersions: Record<string, string>;
  /** Saved prompt starters, by name. */
  templates: { name: string; text: string }[];
  /** One-shot delayed sends waiting for their time; re-armed on boot, text only. */
  scheduledSends: ScheduledSend[];
  /** Compact squeezes thread and sidebar rows for small screens; comfortable is the default air. */
  density: "comfortable" | "compact";
}

/** A draft waiting for its time: sent once, then forgotten. Epoch milliseconds. */
export interface ScheduledSend {
  id: string;
  sessionId: string;
  text: string;
  at: number;
}

export const DEFAULT_FILES_WIDTH = 480;
export const FILES_WIDTH_MIN = 320;
export const FILES_WIDTH_MAX = 1200;

/** One thread's file viewer: the files it has open as tabs, which one shows, and whether the tree is up instead. */
export interface FilePanel {
  tabs: string[];
  active: string | null;
  tree: boolean;
  /** Lines a link pointed at in the active file, to scroll to and mark. */
  line: import("./files.js").LineRange | null;
  /** The panel shows the browser tab instead of files; file state underneath is kept. */
  browser: boolean;
  /** The panel shows the terminal instead of files; file state underneath is kept. */
  terminal: boolean;
}

/** An edit not yet saved, with the version of the file it started from. */
export interface FileDraft {
  content: string;
  baseMtimeMs: number | null;
}

export const DEFAULT_SIDEBAR_WIDTH = 284;
/** Narrowest the sidebar drags: below this the app's own name in its header would cut off. */
export const SIDEBAR_MIN_WIDTH = 264;

export function defaultPrefs(now = new Date().toISOString()): Prefs {
  return {
    groupBy: "project",
    // Gold on dark is the product default on every platform; light and system stay one click away.
    theme: "dark",
    codeTheme: "musecodeicon",
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    sidebarCollapsed: false,
    collapsedProjects: [],
    openShelves: [],
    collapsedCards: [],
    hiddenCards: [],
    settledChanges: [],
    dismissedTurnErrors: [],
    // Off until asked for: nobody should be interrupted by something they never turned on.
    notifications: false,
    notifyAlerts: true,
    lastSeen: {},
    baseline: now,
    defaultMode: "onRequest",
    defaultModelId: null,
    effort: null,
    lastProject: null,
    contributorAck: false,
    autoUpdate: true,
    updatesPaused: false,
    zoom: 1,
    filesOpen: false,
    filesWidth: DEFAULT_FILES_WIDTH,
    lastSeenVersion: null,
    showTelemetry: false,
    expandWork: false,
    steerByDefault: false,
    preYolo: null,
    voice: null,
    defaultTaskMode: "build",
    threadModes: {},
    skillRouting: true,
    approvedSkillVersions: {},
    templates: [],
    scheduledSends: [],
    density: "comfortable",
  };
}

export type Route =
  | { kind: "home" }
  | { kind: "new"; cwd: string | null }
  | { kind: "thread"; sessionId: string }
  | { kind: "usage" }
  | { kind: "settings" };

export interface ThreadState {
  load: "idle" | "loading" | "ready" | "error";
  error: string | null;
  readOnly: boolean;
  readOnlyReason: string | null;
  truncated: boolean;
  fold: ThreadFold;
  /** Files sent with this thread's prompts; Muse's own view keeps metadata only. */
  attachments: AttachmentView[];
  /** `!` commands MuseCodeIcon ran itself, which Muse's transcript never sees. */
  shellRuns: ShellRun[];
  /**
   * The thread shows a turn running, but its stream went quiet and reloading from history did not
   * move it on. Set once the watchdog has spent its reloads, so the view can say so instead of
   * leaving a spinner that means nothing (#42).
   */
  stalled: boolean;
  /**
   * A cached snapshot is painted while its sync is still in flight. The view
   * says so, so the snapshot landing and the fresh state replacing it never
   * reads as a jump to nowhere.
   */
  syncing: boolean;
}

export interface Toast {
  id: number;
  tone: "error" | "info" | "success";
  title: string;
  detail?: string;
  action?: { label: string; run: () => void };
  /** A running operation: spinner instead of the tone icon, and no auto-dismiss. */
  busy?: boolean;
}

export interface AppState {
  boot: "loading" | "ready" | "error";
  bootError: string | null;
  env: EnvironmentStatus | null;
  connection: "connecting" | "open" | "lost";
  projects: ProjectView[];
  sessions: Record<string, SessionSummary>;
  sessionsLoaded: boolean;
  discovering: boolean;
  route: Route;
  threads: Record<string, ThreadState>;
  models: ModelOption[];
  /** Per-session skill allowlists by session id; null = every skill may apply there. */
  sessionSkills: Record<string, string[] | null>;
  /** Saved router providers and the picker's columns; null until the first load answers. */
  providers: ProvidersSnapshot | null;
  /** Server-owned thread-title switch and model; null until the first boot load answers. */
  titleSettings: TitleSettings | null;
  /** Server-owned sandbox posture; null until the first boot load answers. */
  sandboxSettings: SandboxSettings | null;
  /** Server-owned YOLO mode; null until the first boot load answers. */
  yoloSettings: YoloSettings | null;
  /** Server-owned feed mode; null until the first boot load answers. */
  feedSettings: FeedSettings | null;
  prefs: Prefs;
  toasts: Toast[];
  paletteOpen: boolean;
  addProjectOpen: boolean;
  /** The release notes were asked for, rather than shown because the version changed. */
  whatsNewOpen: boolean;
  /** Keys of in-flight user actions, for disabling buttons: `send:<id>`, `approval:<id>`... */
  busy: Record<string, true>;
  /**
   * Approvals MuseCodeIcon answers for you rather than showing. Muse asks whenever it cannot resolve a
   * command's argv, whatever its own mode says, so this is the only way to stop being asked. It is
   * deliberately not a preference: a bypass lasts as long as the app is open and no longer.
   */
  bypassAll: boolean;
  /** Threads armed one at a time, for letting a single unattended run through. */
  bypassThreads: string[];
  /** Threads ticked for a bulk action; in-memory only, cleared by acting or by hand. */
  selectedSessions: string[];
  hostError: string | null;
  /** A prompt that could not be sent, waiting for the composer showing `key` to take it back, files and all. */
  draftHandoff: { key: string; text: string; attachments?: OutgoingAttachment[]; previews?: EchoAttachment[] } | null;
  /** App updates; null when the shell cannot update itself, as in a browser. */
  updates: UpdateState | null;
  /** Each workspace's skills for the composer's slash menu, loaded when first needed. */
  skills: Record<string, SkillsState>;
  /** Kept skill folders plus the shared agents folder; null until the first load answers. */
  skillFolders: import("../types.js").SkillFoldersView | null;
  /** Remote skill feeds; null until the first load answers. */
  skillFeeds: import("../types.js").SkillFeedView[] | null;
  /** The user's MCP servers; null until the first load answers. */
  mcpServers: import("../types.js").McpServerView[] | null;
  /** Prompts that run themselves on a daily clock; null until the first load answers. */
  schedules: import("../types.js").ScheduleView[] | null;
  /** A composer picker a slash command opened, like `/model`. */
  picker: ComposerPicker | null;
  /** The subscription window Muse last reported; null until a host has seen one. */
  planUsage: PlanUsage | null;
  /** Every account MuseCodeIcon can run; null until the first load answers. */
  accounts: import("../types.js").AccountView[] | null;
  /** True when META_API_KEY in MuseCodeIcon's environment makes every account share one Meta login. */
  metaApiKeyInherited: boolean;
  /** The in-app device-code login in progress, if any; null once closed or never started. */
  accountLogin: AccountLoginState | null;
  /** The plan window per account, from `GET /api/plan-usage` and the `plan-usage` event. */
  planUsageByAccount: import("../types.js").PlanUsageByAccount;
  /** Each thread's file viewer. */
  filePanels: Record<string, FilePanel>;
  /** In-app browser tabs by thread; absent until first opened. */
  browserTabs: Record<string, import("./browser.js").BrowserTabsState>;
  /** Unsaved edits, by `fileKey(cwd, path)`. */
  fileDrafts: Record<string, FileDraft>;
  /** Bumped when Muse edits a file, so an open view of it reloads. By `fileKey(cwd, path)`. */
  fileVersions: Record<string, number>;
  /** Folders open in each project's file tree. */
  fileTreeOpen: Record<string, string[]>;
}

/** `confirmFullAccess` is the full-access confirmation, which `/permissions full` must still pass through. */
export type ComposerPicker = "model" | "effort" | "permissions" | "confirmFullAccess" | "confirmBypass" | "confirmYolo" | "account" | "taskMode" | "templates" | "polish" | "schedule";

/** The device-code login modal's state: a device prompt waiting or done, or a runtime fallback message. */
export type AccountLoginState =
  | { accountId: string; url: string; code: string | null; status: "waiting" | "done" }
  | { accountId: string; fallback: string };

export interface SkillsState {
  status: "loading" | "ready" | "error";
  skills: SkillEntry[];
  /** How much of the local skill folders was read, so the count can say when it is capped. */
  folders?: import("../types.js").SkillFolderScan | null;
  error: string | null;
  /** When the last load finished, in platform time. */
  loadedAt: number;
}

export function initialState(prefs: Prefs): AppState {
  return {
    boot: "loading",
    bootError: null,
    env: null,
    connection: "connecting",
    projects: [],
    sessions: {},
    sessionsLoaded: false,
    discovering: false,
    route: { kind: "home" },
    threads: {},
    models: [],
    sessionSkills: {},
    providers: null,
    titleSettings: null,
    sandboxSettings: null,
    yoloSettings: null,
    feedSettings: null,
    prefs,
    toasts: [],
    paletteOpen: false,
    addProjectOpen: false,
    whatsNewOpen: false,
    busy: {},
    bypassAll: false,
    bypassThreads: [],
    selectedSessions: [],
    hostError: null,
    planUsage: null,
    accounts: null,
    metaApiKeyInherited: false,
    accountLogin: null,
    planUsageByAccount: {},
    filePanels: {},
    browserTabs: {},
    fileDrafts: {},
    fileVersions: {},
    fileTreeOpen: {},
    draftHandoff: null,
    updates: null,
    skills: {},
    skillFolders: null,
    skillFeeds: null,
    mcpServers: null,
    schedules: null,
    picker: null,
  };
}

/** Merge persisted prefs over defaults, dropping anything malformed. */
export function revivePrefs(raw: unknown, fallback: Prefs): Prefs {
  if (!raw || typeof raw !== "object") {
    return fallback;
  }
  const r = { ...(raw as Record<string, unknown>) };
  // Ultra left the picker (Muse runs it as Max), so a saved Ultra carries on as Max.
  if (r["effort"] === "ultra") {
    r["effort"] = "max";
  }
  const pick = <K extends keyof Prefs>(key: K, valid: (v: unknown) => boolean): Prefs[K] =>
    valid(r[key]) ? (r[key] as Prefs[K]) : fallback[key];
  const isApprovalMode = (v: unknown): boolean =>
    v === "onRequest" || v === "promptUnmatched" || v === "denyUnmatched" || v === "allowAll";
  const isPreYolo = (v: unknown): boolean => {
    if (v === null) {
      return true;
    }
    if (typeof v !== "object") {
      return false;
    }
    const snapshot = v as { defaultMode?: unknown; threads?: unknown };
    return (
      isApprovalMode(snapshot.defaultMode) &&
      typeof snapshot.threads === "object" &&
      snapshot.threads !== null &&
      !Array.isArray(snapshot.threads) &&
      Object.values(snapshot.threads).every((mode) => mode === null || isApprovalMode(mode))
    );
  };
  return {
    groupBy: pick("groupBy", (v) => v === "project" || v === "status"),
    theme: pick("theme", (v) => v === "system" || v === "light" || v === "dark"),
    sidebarWidth: pick("sidebarWidth", (v) => typeof v === "number" && v >= SIDEBAR_MIN_WIDTH && v <= 480),
    sidebarCollapsed: pick("sidebarCollapsed", (v) => typeof v === "boolean"),
    collapsedProjects: pick("collapsedProjects", (v) => Array.isArray(v) && v.every((x) => typeof x === "string")),
    openShelves: pick("openShelves", (v) => Array.isArray(v) && v.every((x) => typeof x === "string")),
    collapsedCards: pick("collapsedCards", (v) => Array.isArray(v) && v.every((x) => typeof x === "string")),
    hiddenCards: pick("hiddenCards", (v) => Array.isArray(v) && v.every((x) => typeof x === "string")),
    settledChanges: pick("settledChanges", (v) => Array.isArray(v) && v.every((x) => typeof x === "string")),
    dismissedTurnErrors: pick("dismissedTurnErrors", (v) => Array.isArray(v) && v.every((x) => typeof x === "string")),
    notifications: pick("notifications", (v) => typeof v === "boolean"),
    notifyAlerts: pick("notifyAlerts", (v) => typeof v === "boolean"),
    lastSeen: pick("lastSeen", (v) => typeof v === "object" && v !== null && !Array.isArray(v)),
    baseline: pick("baseline", (v) => typeof v === "string" && !Number.isNaN(Date.parse(v))),
    codeTheme: pick("codeTheme", (v) => CODE_THEMES.includes(v as CodeTheme)),
    defaultMode: pick("defaultMode", (v) => v === "onRequest" || v === "promptUnmatched" || v === "denyUnmatched" || v === "allowAll"),
    defaultModelId: pick("defaultModelId", (v) => v === null || typeof v === "string"),
    effort: pick("effort", (v) => v === null || ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"].includes(v as string)),
    lastProject: pick("lastProject", (v) => v === null || typeof v === "string"),
    contributorAck: pick("contributorAck", (v) => typeof v === "boolean"),
    autoUpdate: pick("autoUpdate", (v) => typeof v === "boolean"),
    updatesPaused: pick("updatesPaused", (v) => typeof v === "boolean"),
    zoom: pick("zoom", (v) => typeof v === "number" && Number.isFinite(v) && v >= ZOOM_MIN && v <= ZOOM_MAX),
    filesOpen: pick("filesOpen", (v) => typeof v === "boolean"),
    filesWidth: pick("filesWidth", (v) => typeof v === "number" && v >= FILES_WIDTH_MIN && v <= FILES_WIDTH_MAX),
    lastSeenVersion: pick("lastSeenVersion", (v) => v === null || typeof v === "string"),
    showTelemetry: pick("showTelemetry", (v) => typeof v === "boolean"),
    expandWork: pick("expandWork", (v) => typeof v === "boolean"),
    steerByDefault: pick("steerByDefault", (v) => typeof v === "boolean"),
    preYolo: pick("preYolo", isPreYolo),
    defaultTaskMode: pick("defaultTaskMode", isTaskMode),
    threadModes: pick(
      "threadModes",
      (v) => typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every(isTaskMode),
    ),
    skillRouting: pick("skillRouting", (v) => typeof v === "boolean"),
    approvedSkillVersions: pick(
      "approvedSkillVersions",
      (v): v is Record<string, string> =>
        typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((h) => typeof h === "string"),
    ),
    density: pick("density", (v) => v === "comfortable" || v === "compact"),
    templates: pick(
      "templates",
      (v) =>
        Array.isArray(v) &&
        v.every(
          (t) =>
            typeof t === "object" &&
            t !== null &&
            typeof (t as { name?: unknown }).name === "string" &&
            typeof (t as { text?: unknown }).text === "string",
        ),
    ),
    voice: pick(
      "voice",
      (v) =>
        v === null ||
        (typeof v === "object" &&
          v !== null &&
          typeof (v as { uri?: unknown }).uri === "string" &&
          typeof (v as { rate?: unknown }).rate === "number" &&
          (v as { rate: number }).rate >= 0.6 &&
          (v as { rate: number }).rate <= 1.5),
    ),
    scheduledSends: pick("scheduledSends", (v) => Array.isArray(v) && v.length <= 20 && v.every(isScheduledSend)),
  };
}

function isScheduledSend(v: unknown): boolean {
  if (typeof v !== "object" || v === null) {
    return false;
  }
  const send = v as Partial<ScheduledSend>;
  return (
    typeof send.id === "string" &&
    send.id.length > 0 &&
    typeof send.sessionId === "string" &&
    send.sessionId.length > 0 &&
    typeof send.text === "string" &&
    send.text.trim().length > 0 &&
    typeof send.at === "number" &&
    Number.isFinite(send.at)
  );
}
