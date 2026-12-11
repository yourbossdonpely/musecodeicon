import type {
  ApprovalMode,
  DiagnosticReport,
  EnvironmentStatus,
  FeedSettings,
  FileContent,
  FileEntry,
  FileSymbolView,
  FileListing,
  GoalAction,
  McpServerView,
  MuseCodeIconEvent,
  IfBusy,
  ModelOption,
  OutgoingAttachment,
  OutputRange,
  PlanUsage,
  ProjectView,
  ReasoningEffort,
  SandboxSettings,
  ScheduleView,
  SessionSummary,
  SkillCatalog,
  SkillEntry,
  SkillFeedView,
  SkillFeedUpdateView,
  SkillFoldersView,
  SkillIndexStatusView,
  SkillPageView,
  SkillSearchView,
  SubagentAction,
  TaskAction,
  TitleSettings,
  TranscriptLoad,
  TranscriptSync,
  UserInputAnswer,
  WorkflowAction,
  WorktreeView,
  YoloSettings,
  ModelOverrideView,
  PickerColumn,
  PickerModel,
  ProvidersSnapshot,
  DiagnosticsBundle,
  SessionSkillsView,
  TranscriptCacheView,
  RemoteAccessView,
  ResearchResult,
  RouterKind,
  RouterStatus,
  RouterView,
} from "./types.js";
import { listedPrice } from "./model/pricing.js";

/** An error from the MuseCodeIcon server, carrying the MSP error kind when there is one. */
export class MuseCodeIconError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly kind: string | null = null,
  ) {
    super(message);
    this.name = "MuseCodeIconError";
  }
}

export function errorKind(error: unknown): string | null {
  return error instanceof MuseCodeIconError ? error.kind : null;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export type EventHandler = (event: MuseCodeIconEvent) => void;

export interface TurnOptions {
  ifBusy?: IfBusy;
  reasoningEffort?: ReasoningEffort;
  /** What the transcript shows in place of the text the model gets, like `/plan tidy the API`. */
  displayText?: string;
  /** Files the user attached: images reach the model, anything else lands in the workspace as a mention. */
  attachments?: OutgoingAttachment[];
}

export interface ApprovalDecisionInput {
  sessionId: string;
  approvalId: string;
  requirementId: unknown;
  choiceId: string;
  feedback?: string | null;
}

/** Everything the UI needs from a transport. The web and desktop shells both implement it over REST and SSE. */
export interface MuseCodeIconClient {
  probeEnvironment(refresh?: boolean): Promise<EnvironmentStatus>;
  /** Runs Meta's official Muse installer, then returns the re-probed environment. Takes minutes. */
  installMuse(opts?: { signal?: AbortSignal }): Promise<EnvironmentStatus>;
  listProjects(): Promise<ProjectView[]>;
  /** `create` makes the folder first when it does not exist. */
  addProject(cwd: string, options?: { create?: boolean }): Promise<{ cwd: string; warning: string | null }>;
  cloneProject(url: string, path: string): Promise<{ cwd: string; warning: string | null }>;
  listDirectory(path: string): Promise<import("./types.js").DirectoryListing>;
  /** Opens a folder in the OS file manager. */
  revealPath(path: string): Promise<void>;
  hideProject(cwd: string): Promise<void>;
  setPinned(cwd: string, pinned: boolean): Promise<void>;
  /** The order the user dragged the sidebar's projects into. */
  setProjectOrder(cwds: string[]): Promise<void>;
  /** Token usage across every thread the server has seen, for the usage page. */
  usage(days?: number): Promise<import("./types.js").UsageReport>;
  /** Imports OMP sessions made through the `muse-code` provider into the usage page. */
  importOmpUsage(): Promise<import("./types.js").OmpImportResult>;
  listSessions(options?: { archived?: boolean }): Promise<SessionSummary[]>;
  discover(cwd?: string): Promise<void>;
  startSession(cwd: string, options?: { approvalMode?: ApprovalMode; modelId?: string; accountId?: string | null }): Promise<SessionSummary>;
  loadTranscript(sessionId: string): Promise<TranscriptLoad>;
  /** What changed since a cached snapshot: nothing, or a full load to replace it with. */
  syncTranscript(sessionId: string, cursor: string | null): Promise<TranscriptSync>;
  /**
   * A server path the browser loads by itself, like an attachment's bytes, returned with whatever the
   * client's own calls carry: a token-protected server refuses a bare one.
   */
  assetUrl(path: string): string;
  updateSession(sessionId: string, patch: { title?: string; archived?: boolean; settled?: boolean; pinned?: boolean }): Promise<SessionSummary | null>;
  /** `attachments` come back saved, so the open thread can show them without waiting for a reload. */
  sendTurn(
    sessionId: string,
    text: string,
    options?: TurnOptions,
  ): Promise<{ turnId: string | null; disposition: string | null; attachments?: import("./types.js").AttachmentView[] }>;
  interruptTurn(sessionId: string, turnId?: string): Promise<void>;
  unqueueTurn(sessionId: string, turnId: string): Promise<void>;
  decideApproval(input: ApprovalDecisionInput): Promise<void>;
  answerUserInput(sessionId: string, userInputId: string, answers: UserInputAnswer[]): Promise<void>;
  cancelUserInput(sessionId: string, userInputId: string): Promise<void>;
  clarifyUserInput(sessionId: string, userInputId: string, content: string): Promise<void>;
  listModels(sessionId?: string): Promise<ModelOption[]>;
  /** Every saved router plus the model picker's per-provider columns. */
  listProviders(): Promise<ProvidersSnapshot>;
  /** Saves a router and probes it; the answer is the router as Settings now shows it. */
  saveProvider(input: {
    id?: string;
    name?: string;
    kind: RouterKind;
    baseUrl?: string;
    apiKey?: string;
    apiKeyEnv?: string[];
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
    modelOverrides?: Record<string, ModelOverrideView>;
    enabled?: boolean;
  }): Promise<RouterView>;
  /** Forgets a router; it leaves the picker immediately. */
  removeProvider(id: string): Promise<ProvidersSnapshot>;
  /** Re-probes a router and caches its models. */
  testProvider(id: string): Promise<RouterView>;
  /** The Settings Test button and the picker's Refresh share this. */
  refreshProviderModels(id: string): Promise<RouterView>;
  /** Routes threads through a router, or back to Meta with null. */
  switchProvider(id: string | null): Promise<ProvidersSnapshot>;
  /** Selects a model variant, or clears the selection with null. */
  switchVariant(variant: { routerId: string; modelId: string; variantId: string } | null): Promise<ProvidersSnapshot>;
  /** Adapter and LM Studio health. */
  routerStatus(): Promise<RouterStatus>;
  /** The sanitized diagnostics bundle Settings hands to a bug report (counts/states only). */
  diagnosticsBundle(): Promise<DiagnosticsBundle>;
  /** Cold-starts LM Studio (and loads a model when one is named). */
  startLmStudio(input?: { model?: string; id?: string }): Promise<{ ok: boolean; detail: string; router?: RouterView }>;
  getTitleSettings(): Promise<TitleSettings>;
  setTitleSettings(patch: { enabled?: boolean; modelId?: string | null }): Promise<TitleSettings>;
  getSandboxSettings(): Promise<SandboxSettings>;
  setSandboxSettings(patch: { disabled?: boolean }): Promise<SandboxSettings>;
  /** One session's skill allowlist; null ids = every skill may apply in that session. */
  getSessionSkills(sessionId: string): Promise<SessionSkillsView>;
  setSessionSkills(sessionId: string, ids: string[] | null): Promise<SessionSkillsView>;
  /** Instant-open transcript cache footprint, and clearing it. */
  getTranscriptCache(): Promise<TranscriptCacheView>;
  clearTranscriptCache(): Promise<TranscriptCacheView>;
  /** How a phone browser reaches this daemon; never carries the token. */
  remoteAccess(): Promise<RemoteAccessView>;
  /** Every aonia profile MuseCodeIcon can run, with its non-secret identity. */
  listAccounts(): Promise<import("./types.js").AccountView[]>;
  /** Makes a profile; `seedFromDefault` copies settings.json and trust.json from the default login. */
  createAccount(id: string, options?: { name?: string; seedFromDefault?: boolean }): Promise<{ id: string; name: string }>;
  renameAccount(id: string, name: string): Promise<void>;
  removeAccount(id: string): Promise<void>;
  /** Sets which account new threads in a project default to; null clears it. */
  setProjectDefaultAccount(cwd: string, accountId: string | null): Promise<void>;
  /** Whether META_API_KEY in the environment makes every account share one Meta login. */
  accountsHealth(): Promise<{ metaApiKeyInherited: boolean }>;
  /** Starts a device-code sign-in for an account; a WSL runtime returns a fallback instead of a link. */
  loginAccount(id: string): Promise<{ url: string; code: string | null } | { fallback: string }>;
  getYoloSettings(): Promise<YoloSettings>;
  setYoloSettings(patch: { enabled?: boolean }): Promise<YoloSettings>;
  getFeedSettings(): Promise<FeedSettings>;
  setFeedSettings(patch: { catchUp?: boolean }): Promise<FeedSettings>;
  setSessionModel(sessionId: string, modelId: string): Promise<void>;
  setApprovalMode(sessionId: string, mode: ApprovalMode): Promise<void>;
  /** `noop` when Muse had nothing to summarize; `reason` is its snake_case explanation. */
  compact(sessionId: string, opts?: { signal?: AbortSignal }): Promise<{ noop: boolean; reason: string | null }>;
  /** Runs a shell command in the session's workspace; its output arrives as a `userShell` item. */
  runShell(sessionId: string, command: string): Promise<void>;
  /** Runs a `!` command in the workspace from MuseCodeIcon itself, for hosts that cannot run one. */
  runShellProxy(sessionId: string, command: string): Promise<import("./types.js").ShellRun>;
  /** Branches a thread into a new one carrying every completed turn. */
  forkSession(sessionId: string, turnId?: string): Promise<SessionSummary>;
  /** Opens an empty side chat beside a thread. Nothing in it flows back into the thread. */
  sideChat(sessionId: string): Promise<SessionSummary>;
  /** With a loaded session, Muse's own list for it; otherwise the workspace's list from the CLI. */
  listSkills(cwd: string, sessionId?: string): Promise<SkillCatalog>;
  /** One page of every skill folder on this machine, so the picker can scroll past the first thousand. */
  listSkillPage(cwd: string, offset: number, q: string): Promise<SkillPageView>;
  /** Matches across the whole-folder index, or from a scan while the index is being built. */
  searchSkills(offset: number, q: string): Promise<SkillSearchView>;
  /** Where the index stands; asking starts a build when there is none. */
  skillIndexStatus(): Promise<SkillIndexStatusView>;
  /** Matches across every skill folder for the composer's dynamic /skill list; no paths. */
  searchSkillEntries(q: string, limit?: number): Promise<SkillEntry[]>;
  /** One folder skill by name or id, even when the capped catalog never listed it. */
  lookupSkill(name: string): Promise<SkillEntry | null>;
  /** The full instructions of a skill, without its frontmatter. */
  skillBody(cwd: string, skillId: string): Promise<string>;
  /** Searches the web for the in-app browser tab; refused for blank queries. */
  researchSearch(query: string): Promise<ResearchResult[]>;
  /** A Figma design's title and author for the /figma mention; nulls when unreachable. */
  figmaMeta(url: string): Promise<{ title: string | null; author: string | null; url: string }>;
  openFolder(cwd: string, target: "files" | "editor"): Promise<void>;
  /** The session's standing reasoning effort, which is what Muse applies to its turns. */
  setReasoningEffort(sessionId: string, effort: ReasoningEffort): Promise<void>;
  /** `set` and `edit` need the objective. A verb that wakes a turn returns its id. */
  goal(sessionId: string, action: GoalAction, objective?: string): Promise<{ turnId: string | null }>;
  /** Rewrites a draft with one cheap model call; the caller applies it or keeps typing. */
  polishText(text: string, mode: import("./types.js").PolishMode): Promise<string>;
  /** A control on a `subagent` item. `body` is the message or follow-up task text. */
  subagent(sessionId: string, action: SubagentAction, subagentId: string, options?: { reason?: string; body?: string }): Promise<void>;
  /** `background` and `stop` take the tool call's item id; `stopAll` stops every background task in the session. */
  task(sessionId: string, action: TaskAction, taskId?: string): Promise<void>;
  /** `cancel` stops the run; `skip` and `retry` act on one child at its current attempt. */
  workflow(sessionId: string, action: WorkflowAction, workflowRunId: string, child?: { childId: string; attempt: number }): Promise<void>;
  /** One page of a tool's full stored output, from `offset` bytes in. */
  readOutput(sessionId: string, itemId: string, outputRef: string, offset?: number): Promise<OutputRange>;
  /** The window Muse last saw for the default login, plus a per-account map; empty until a host has seen one. */
  planUsage(): Promise<{ usage: PlanUsage | null; byAccount: import("./types.js").PlanUsageByAccount }>;
  /** One folder of a project, folders first. `path` is relative to the project; "" is its root. */
  listFiles(cwd: string, path: string): Promise<FileListing>;
  /** A project file: text inline, media described. `path` may also be absolute inside the project. */
  readFile(cwd: string, path: string): Promise<FileContent>;
  /** Saves text back. Refused with kind `fileChanged` when the file moved on since `baseMtimeMs`. */
  writeFile(cwd: string, path: string, content: string, baseMtimeMs: number | null): Promise<{ path: string; size: number; mtimeMs: number }>;
  /**
   * Takes back what a thread's edits did to one file, `steps` latest first. Refused with kind `revertConflict` when the
   * file no longer holds exactly what the thread wrote; a file the thread created is deleted when git says it is new.
   */
  revertChanges(cwd: string, path: string, steps: { before: string | null; after: string }[]): Promise<{ path: string; outcome: "reverted" | "deleted" }>;
  /** Files whose path contains every word of `query`. */
  searchFiles(cwd: string, query: string): Promise<FileEntry[]>;
  /** Opens a project file in the OS's default app. */
  openFileExternally(cwd: string, path: string): Promise<void>;
  /** Where the browser loads a project file's bytes from, for images, video, audio and PDFs. */
  fileUrl(cwd: string, path: string): string;
  /** Named definitions in a project file, for `@file#symbol` mentions. */
  listFileSymbols(cwd: string, path: string): Promise<FileSymbolView[]>;
  /** One definition's block; refused for unknown files and symbols. */
  readFileSymbol(cwd: string, path: string, name: string): Promise<{ snippet: string; line: number }>;
  /** Publishes a read-only replay page for a thread; the link dies with the daemon. */
  createShare(input: { title: string; project: string; messages: { role: string; text: string }[] }, opts?: { signal?: AbortSignal }): Promise<{ id: string; url: string }>;
  /** Writes a thread's handoff file into its project folder; refused for unknown threads and oversized bodies. */
  exportThread(sessionId: string, markdown: string): Promise<{ path: string }>;
  /** A project's git checkouts; refused when it is not a git repository. */
  listWorktrees(cwd: string): Promise<WorktreeView[]>;
  /** Checks a branch out into `.worktrees/`; refused for bad names and taken folders. */
  addWorktree(cwd: string, branch: string): Promise<{ path: string; branch: string; created: boolean }>;
  /** Removes a checkout; refused for the main tree and lived-in checkouts unless forced. */
  removeWorktree(cwd: string, path: string, force?: boolean): Promise<void>;
  /** Drops git's admin files for deleted checkouts. */
  pruneWorktrees(cwd: string): Promise<void>;
  /** Syntax-checks project files and reports what each installed checker found. */
  diagnose(cwd: string, paths: string[], opts?: { signal?: AbortSignal }): Promise<DiagnosticReport>;
  /** Deletes a thread and everything kept for it. Refused while a turn is running. */
  deleteSession(sessionId: string): Promise<void>;
  /** Extra folders scanned for skills, kept on the server. */
  listSkillFolders(): Promise<SkillFoldersView>;
  /** Keeps a folder of skills; refused when it is not a readable folder. */
  addSkillFolder(path: string): Promise<SkillFoldersView>;
  /** Stops scanning a skill folder. */
  removeSkillFolder(path: string): Promise<SkillFoldersView>;
  /** Remote skill feeds. */
  listSkillFeeds(): Promise<SkillFeedView[]>;
  /** Adds a feed by index.json URL and pulls it now; refused for bad urls and failed pulls. */
  addSkillFeed(url: string): Promise<SkillFeedView>;
  /** Stops pulling a feed and drops its cache. */
  removeSkillFeed(id: string): Promise<void>;
  /** Re-pulls a feed in place. */
  refreshSkillFeed(id: string): Promise<SkillFeedView>;
  /** Compares every feed's live index with its last pull; applies nothing. */
  checkSkillFeedUpdates(): Promise<SkillFeedUpdateView[]>;
  /** The user's MCP servers. */
  listMcpServers(): Promise<McpServerView[]>;
  /** Adds an MCP server to user settings: a URL, or a command with arguments. */
  addMcpServer(input: { name: string; url?: string; command?: string; args?: string[] }): Promise<McpServerView[]>;
  /** Removes an MCP server from user settings. */
  removeMcpServer(name: string): Promise<McpServerView[]>;
  /** Prompts that run themselves in threads on a daily clock. */
  listSchedules(): Promise<ScheduleView[]>;
  /** Schedules a prompt in a thread. Refused for unknown threads and bad times. */
  addSchedule(input: { sessionId: string; prompt: string; time: string; days?: number[] }): Promise<ScheduleView>;
  /** Turns a schedule on or off. */
  setScheduleEnabled(id: string, enabled: boolean): Promise<ScheduleView>;
  /** Forgets a schedule. */
  removeSchedule(id: string): Promise<void>;
  /** Subscribe to server events; returns an unsubscribe function. */
  subscribe(handler: EventHandler): () => void;
}

/** Parse the title-settings endpoint; malformed answers fall back to on with no model. */
export function parseTitleSettings(value: unknown): TitleSettings {
  const r = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    enabled: typeof r["enabled"] === "boolean" ? r["enabled"] : true,
    modelId: typeof r["modelId"] === "string" && r["modelId"].trim() ? r["modelId"] : null,
  };
}

/** Parse the sandbox-settings endpoint; malformed answers fall back to sandbox-on. */
export function parseSandboxSettings(value: unknown): SandboxSettings {
  const r = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    disabled: r["disabled"] === true,
  };
}

/** Parse the accounts endpoint; malformed entries and non-string ids are dropped. */
export function parseAccounts(value: unknown): import("./types.js").AccountView[] {
  const list = (value as { accounts?: unknown })?.accounts;
  if (!Array.isArray(list)) {
    return [];
  }
  return list.flatMap((raw) => {
    const a = raw as Record<string, unknown>;
    if (typeof a["id"] !== "string") {
      return [];
    }
    return [{
      id: a["id"],
      name: typeof a["name"] === "string" ? a["name"] : a["id"],
      hasLogin: a["hasLogin"] === true,
      email: typeof a["email"] === "string" ? a["email"] : null,
      lastUsedAt: typeof a["lastUsedAt"] === "string" ? a["lastUsedAt"] : null,
    }];
  });
}

/** Parse the yolo-settings endpoint; malformed answers fall back to YOLO-off. */
export function parseYoloSettings(value: unknown): YoloSettings {
  const r = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    enabled: r["enabled"] === true,
  };
}

/** Parse the feed-settings endpoint; malformed answers fall back to catch-up off. */
export function parseFeedSettings(value: unknown): FeedSettings {
  const r = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    catchUp: r["catchUp"] === true,
  };
}

/** Parse the providers endpoint; malformed entries are dropped rather than shown. */
export function parseProviders(value: unknown): ProvidersSnapshot {
  const root = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const rawRouters = Array.isArray(root["routers"]) ? root["routers"] : [];
  const routers: RouterView[] = rawRouters.flatMap((raw) => {
    const router = parseRouter(raw);
    return router ? [router] : [];
  });
  const rawColumns = Array.isArray(root["columns"]) ? root["columns"] : [];
  const columns: PickerColumn[] = rawColumns.flatMap((raw) => {
    const column = (raw ?? {}) as Record<string, unknown>;
    if (typeof column["providerId"] !== "string") {
      return [];
    }
    const models: PickerModel[] = Array.isArray(column["models"]) ? column["models"].flatMap((m) => parsePickerModel(m)) : [];
    if (models.length === 0) {
      return [];
    }
    return [{
      providerId: column["providerId"],
      name: typeof column["name"] === "string" ? column["name"] : column["providerId"],
      kind: (typeof column["kind"] === "string" ? column["kind"] : "openai-compatible") as RouterKind,
      models,
    }];
  });
  const meta = (root["metaDefaults"] ?? {}) as Record<string, unknown>;
  const rawVariant = (root["activeVariant"] ?? {}) as Record<string, unknown>;
  const activeVariant =
    typeof rawVariant["routerId"] === "string" && typeof rawVariant["modelId"] === "string" && typeof rawVariant["variantId"] === "string"
      ? { routerId: rawVariant["routerId"], modelId: rawVariant["modelId"], variantId: rawVariant["variantId"] }
      : null;
  return {
    activeId: typeof root["activeId"] === "string" ? root["activeId"] : null,
    activeVariant,
    routers,
    columns,
    metaDefaults: {
      provider: typeof meta["provider"] === "string" ? meta["provider"] : null,
      model: typeof meta["model"] === "string" ? meta["model"] : null,
    },
  };
}

function parsePickerModel(value: unknown): PickerModel[] {
  if (typeof value === "string") {
    return [{ id: value, description: null, cost: null, contextLimit: null, outputLimit: null, capabilities: { tools: true, temperature: true, reasoning: true }, variants: [] }];
  }
  const model = (value ?? {}) as Record<string, unknown>;
  if (typeof model["id"] !== "string") {
    return [];
  }
  const caps = (model["capabilities"] ?? {}) as Record<string, unknown>;
  const variants = Array.isArray(model["variants"]) ? model["variants"] : [];
  return [{
    id: model["id"],
    description: typeof model["description"] === "string" ? model["description"] : null,
    cost: parseCost(model["cost"]),
    contextLimit: typeof model["contextLimit"] === "number" ? model["contextLimit"] : null,
    outputLimit: typeof model["outputLimit"] === "number" ? model["outputLimit"] : null,
    capabilities: {
      tools: caps["tools"] !== false,
      temperature: caps["temperature"] !== false,
      reasoning: caps["reasoning"] !== false,
    },
    variants: variants.flatMap((entry) => {
      const item = (entry ?? {}) as Record<string, unknown>;
      if (typeof item["id"] !== "string" || typeof item["label"] !== "string") {
        return [];
      }
      return [{ id: item["id"], label: item["label"], effort: typeof item["effort"] === "string" ? item["effort"] : null }];
    }),
  }];
}

function parseOverride(value: unknown): ModelOverrideView | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const item = value as Record<string, unknown>;
  const headers = item["headers"];
  const out: ModelOverrideView = {};
  if (headers && typeof headers === "object" && !Array.isArray(headers)) {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
      if (typeof v === "string") {
        clean[k] = v;
      }
    }
    if (Object.keys(clean).length > 0) {
      out.headers = clean;
    }
  }
  if (item["body"] && typeof item["body"] === "object" && !Array.isArray(item["body"])) {
    out.body = (item["body"] ?? {}) as Record<string, unknown>;
  }
  const cost = parseCost(item["cost"]);
  if (cost) {
    out.cost = { ...cost };
  }
  const limits = (item["limits"] ?? {}) as Record<string, unknown>;
  if (typeof limits["context"] === "number" || typeof limits["output"] === "number") {
    out.limits = {
      ...(typeof limits["context"] === "number" ? { context: limits["context"] } : {}),
      ...(typeof limits["output"] === "number" ? { output: limits["output"] } : {}),
    };
  }
  const caps = (item["capabilities"] ?? {}) as Record<string, unknown>;
  const capabilities: NonNullable<ModelOverrideView["capabilities"]> = {};
  for (const key of ["tools", "temperature", "reasoning"] as const) {
    if (typeof caps[key] === "boolean") {
      capabilities[key] = caps[key];
    }
  }
  if (Object.keys(capabilities).length > 0) {
    out.capabilities = capabilities;
  }
  if (Array.isArray(item["variants"])) {
    const variants = (item["variants"] as unknown[]).flatMap((entry) => {
      const v = (entry ?? {}) as Record<string, unknown>;
      if (typeof v["id"] !== "string" || typeof v["label"] !== "string") {
        return [];
      }
      return [{
        id: v["id"],
        label: v["label"],
        ...(typeof v["effort"] === "string" ? { effort: v["effort"] } : {}),
        ...(v["body"] && typeof v["body"] === "object" && !Array.isArray(v["body"]) ? { body: v["body"] as Record<string, unknown> } : {}),
      }];
    });
    if (variants.length > 0) {
      out.variants = variants;
    }
  }
  return out;
}

/** Parse one router; null when it has no id. */
export function parseRouter(value: unknown): RouterView | null {
  const router = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  if (typeof router["id"] !== "string") {
    return null;
  }
  const probe = router["lastProbe"];
  const lastProbe =
    probe && typeof probe === "object" && typeof (probe as Record<string, unknown>)["ok"] === "boolean"
      ? {
          ok: (probe as Record<string, unknown>)["ok"] === true,
          at: typeof (probe as Record<string, unknown>)["at"] === "number" ? ((probe as Record<string, unknown>)["at"] as number) : 0,
          detail: typeof (probe as Record<string, unknown>)["detail"] === "string" ? ((probe as Record<string, unknown>)["detail"] as string) : "",
        }
      : null;
  const overrides = router["modelOverrides"];
  const modelOverrides: Record<string, ModelOverrideView> = {};
  if (overrides && typeof overrides === "object" && !Array.isArray(overrides)) {
    for (const [id, entry] of Object.entries(overrides as Record<string, unknown>)) {
      const parsed = parseOverride(entry);
      if (parsed && Object.keys(parsed).length > 0) {
        modelOverrides[id] = parsed;
      }
    }
  }
  const headers = router["headers"];
  const cleanHeaders: Record<string, string> = {};
  if (headers && typeof headers === "object" && !Array.isArray(headers)) {
    for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
      if (typeof v === "string") {
        cleanHeaders[k] = v;
      }
    }
  }
  return {
    id: router["id"],
    name: typeof router["name"] === "string" ? router["name"] : router["id"],
    kind: (typeof router["kind"] === "string" ? router["kind"] : "openai-compatible") as RouterKind,
    baseUrl: typeof router["baseUrl"] === "string" ? router["baseUrl"] : "",
    enabled: router["enabled"] === true,
    apiKeyEnv: Array.isArray(router["apiKeyEnv"]) ? router["apiKeyEnv"].filter((v): v is string => typeof v === "string") : [],
    hasKey: router["hasKey"] === true,
    headers: cleanHeaders,
    body: router["body"] && typeof router["body"] === "object" && !Array.isArray(router["body"]) ? (router["body"] as Record<string, unknown>) : {},
    modelOverrides,
    models: Array.isArray(router["models"]) ? router["models"].filter((m): m is string => typeof m === "string") : [],
    configured: router["configured"] === true,
    healthy: router["healthy"] === true,
    active: router["active"] === true,
    inPicker: router["inPicker"] === true,
    lastProbe,
  };
}

/** Parse the router-status endpoint; a malformed answer reads as "down". */
export function parseRouterStatus(value: unknown): RouterStatus {
  const root = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const adapter = (root["adapter"] ?? {}) as Record<string, unknown>;
  const lm = (root["lmStudio"] ?? {}) as Record<string, unknown>;
  return {
    adapter: {
      listening: adapter["listening"] === true,
      port: typeof adapter["port"] === "number" ? (adapter["port"] as number) : null,
      providerId: typeof adapter["providerId"] === "string" ? (adapter["providerId"] as string) : null,
    },
    lmStudio: {
      available: lm["available"] === true,
      running: lm["running"] === true,
      detail: typeof lm["detail"] === "string" ? (lm["detail"] as string) : "",
    },
    activeId: typeof root["activeId"] === "string" ? (root["activeId"] as string) : null,
  };
}

/** Parse a raw `model/list` result into picker options. */
export function parseModelList(value: unknown): ModelOption[] {
  const root = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const list = Array.isArray(root["models"]) ? root["models"] : Array.isArray(value) ? value : [];
  const options: ModelOption[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const r = entry as Record<string, unknown>;
    const modelId = typeof r["modelId"] === "string" ? r["modelId"] : null;
    if (!modelId) {
      continue;
    }
    const catalogDescription = typeof r["description"] === "string" ? r["description"] : null;
    // Muse's catalog rows carry no description of their own, so a Meta row gets its family note —
    // by family pattern, not per-id, so next version's row is described the day the catalog lists it.
    const description = catalogDescription ?? metaFamilyDescription(modelId);
    options.push({
      modelId,
      displayLabel: typeof r["displayLabel"] === "string" && r["displayLabel"] ? r["displayLabel"] : modelId,
      description,
      isDefault: r["isDefault"] === true,
      isActive: r["isActive"] === true,
      contextLimit: typeof r["contextLimit"] === "number" ? r["contextLimit"] : knownContextLimit(modelId),
      outputLimit: typeof r["outputLimit"] === "number" ? r["outputLimit"] : null,
      // Muse's catalog carries no prices today, so the published table stands in when it lists none.
      cost: parseCost(r["cost"]) ?? listedPrice(modelId),
      contributor: /contributor/i.test(modelId) || /product improvement/i.test(catalogDescription ?? ""),
    });
  }
  return withUnlistedModels(options);
}

const CONTRIBUTOR_NOTE = "Your content, including inter-session messages, may be used for product improvement.";
const FULL_NOTE = "Our most advanced model, for critical workflows. Muse Code subscription: Power Usage and Maximum Usage plans.";
const WONDER_NOTE = "Most capable model: complex software engineering and long-horizon agentic work, planning and delegating across many steps.";
const SPARK_NOTE = "Agentic coding at scale: multi-step tool loops, software engineering and long-context reasoning.";
const SPARK_11_NOTE = "Original Spark version: agentic coding at scale, multi-step tool loops and long-context reasoning.";
const EMBER_11_NOTE = "Newer Ember: stronger multi-step tool workflows and richer visual and 3D code outputs. Free through Dec 15.";
const EMBER_NOTE = "Efficient model for high-volume repeated work: sub-agent tasks, tool calls and routing, at the lowest price.";
const SAM_NOTE = "Segments objects in images and video; answers boxes and masks.";
const VOICE_NOTE = "Turns speech into text, live or from a recording.";
const IMAGE_NOTE = "Generates and edits images from a text prompt.";

/** Meta's published context window: Spark, Wonder and Ember all serve 1,048,576 tokens. */
export const META_CONTEXT_LIMIT = 1_048_576;

/**
 * The picker note for a Meta model family, matched by pattern so a version the catalog lists
 * tomorrow is described today. This is the drift guard's other half: unknown families return
 * null, and the guard test fails until they get a note here.
 */
export function metaFamilyDescription(modelId: string): string | null {
  if (/^muse-wonder-full-/i.test(modelId)) return FULL_NOTE;
  if (/^muse-wonder-/i.test(modelId)) return WONDER_NOTE;
  if (/^muse-spark-1\.1(?:[.-]|$)/i.test(modelId)) return SPARK_11_NOTE;
  if (/^muse-spark-/i.test(modelId)) return SPARK_NOTE;
  if (/^muse-ember-1\.1(?:[.-]|$)/i.test(modelId)) return EMBER_11_NOTE;
  if (/^muse-ember-/i.test(modelId)) return EMBER_NOTE;
  if (/^sam-/i.test(modelId)) return SAM_NOTE;
  if (/^muse-voice-transcribe-/i.test(modelId)) return VOICE_NOTE;
  if (/^muse-image-/i.test(modelId)) return IMAGE_NOTE;
  return null;
}

/**
 * The context window for a Meta chat model id, or null when the id takes no chat context
 * (SAM, Voice Transcribe and Image answer media, not tokens) or is not Meta's at all.
 */
export function knownContextLimit(modelId: string): number | null {
  return /^muse-(spark|wonder|ember)/i.test(modelId) ? META_CONTEXT_LIMIT : null;
}

/**
 * Models Meta serves that Muse's catalog does not list yet. Muse Wonder (12 Oct 2026) answers on the Meta API and
 * runs through `muse serve` when a session picks it, but `model/list` on Muse 1.4.6 still returns only Spark rows.
 * The Wonder ids were checked against the live API. Muse Wonder Full's id is the one Meta's model page prints;
 * Muse itself refuses it on plans without it. Ember 1.1 (7 Dec 2026, free through Dec 15) and Spark 1.1 are the
 * newest and oldest versions Muse's catalog does not list; SAM, Voice Transcribe and Image are Meta's other served
 * models. The last three answer media rather than chat, so they carry no context window. A catalog row with the
 * same id always wins, so these drop out on their own once Muse lists them.
 */
export const UNLISTED_MODELS: { modelId: string; description: string | null }[] = [
  { modelId: "muse-wonder-1.0", description: WONDER_NOTE },
  { modelId: "muse-wonder-1.0-contributor", description: CONTRIBUTOR_NOTE },
  { modelId: "muse-wonder-full-1.0", description: FULL_NOTE },
  { modelId: "muse-ember-1.1", description: EMBER_11_NOTE },
  { modelId: "muse-ember-1.0", description: EMBER_NOTE },
  { modelId: "sam-3.1", description: SAM_NOTE },
  { modelId: "muse-voice-transcribe-1.0", description: VOICE_NOTE },
  { modelId: "muse-image-1.0", description: IMAGE_NOTE },
  { modelId: "muse-spark-1.1", description: SPARK_11_NOTE },
];

/** Put the unlisted Meta models first, but only when the catalog is Meta's own (it lists Muse Spark). */
function withUnlistedModels(options: ModelOption[]): ModelOption[] {
  if (!options.some((m) => m.modelId.startsWith("muse-spark-"))) {
    return options;
  }
  const listed = new Set(options.map((m) => m.modelId));
  const extra: ModelOption[] = UNLISTED_MODELS.filter((m) => !listed.has(m.modelId)).map((m) => ({
    modelId: m.modelId,
    displayLabel: m.modelId,
    description: m.description,
    isDefault: false,
    isActive: false,
    contextLimit: knownContextLimit(m.modelId),
    outputLimit: null,
    cost: listedPrice(m.modelId),
    contributor: /contributor/i.test(m.modelId),
  }));
  return [...extra, ...options];
}

/** Catalog prices arrive as decimal strings per million tokens. */
function parseCost(value: unknown): ModelOption["cost"] {
  if (!value || typeof value !== "object") {
    return null;
  }
  const r = value as Record<string, unknown>;
  const amount = (v: unknown): number | null => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
    return Number.isFinite(n) ? n : null;
  };
  const input = amount(r["input"]);
  const output = amount(r["output"]);
  if (input === null || output === null) {
    return null;
  }
  return { input, output, cached: amount(r["cached"]) ?? input, currency: typeof r["currency"] === "string" ? r["currency"] : null };
}
