import {
  MuseCodeIconError,
  parseAccounts,
  parseFeedSettings,
  parseModelList,
  parseProviders,
  parseRouter,
  parseRouterStatus,
  parseSandboxSettings,
  parseTitleSettings,
  parseYoloSettings,
  type AccountView,
  type ApprovalDecisionInput,
  type ApprovalMode,
  type AttachmentView,
  type DiagnosticReport,
  type DirectoryListing,
  type EnvironmentStatus,
  type EventHandler,
  type FeedSettings,
  type FileContent,
  type FileEntry,
  type FileListing,
  type FileSymbolView,
  type GoalAction,
  type MuseCodeIconClient,
  type MuseCodeIconEvent,
  type McpServerView,
  type ModelOption,
  type ScheduleView,
  type OmpImportResult,
  type OutputRange,
  type PlanUsage,
  type PlanUsageByAccount,
  type PolishMode,
  type ProjectView,
  type ModelOverrideView,
  type ProvidersSnapshot,
  type DiagnosticsBundle,
  type SessionSkillsView,
  type TranscriptCacheView,
  type RemoteAccessView,
  type ReasoningEffort,
  type ResearchResult,
  type RouterKind,
  type RouterStatus,
  type RouterView,
  type SandboxSettings,
  type SessionSummary,
  type ShellRun,
  type SkillCatalog,
  type SkillEntry,
  type SkillFeedView,
  type SkillFeedUpdateView,
  type SkillFoldersView,
  type SkillIndexStatusView,
  type SkillPageView,
  type SkillSearchView,
  type SubagentAction,
  type TaskAction,
  type TitleSettings,
  type TranscriptLoad,
  type TranscriptSync,
  type TurnOptions,
  type UsageReport,
  type UserInputAnswer,
  type WorkflowAction,
  type WorktreeView,
  type YoloSettings,
} from "@musecodeicon/ui";

/** Which daemon this page talks to. An empty base is the origin that served the page. */
export interface Daemon {
  base: string;
  token: string | null;
}

const DAEMON_KEY = "musecodeicon:daemon";

function stored(): Daemon | null {
  try {
    const raw = window.localStorage.getItem(DAEMON_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<Daemon>;
    return { base: typeof parsed.base === "string" ? parsed.base : "", token: typeof parsed.token === "string" ? parsed.token : null };
  } catch {
    return null;
  }
}

function remember(next: Daemon): void {
  try {
    window.localStorage.setItem(DAEMON_KEY, JSON.stringify(next));
  } catch {
    /* a browser with storage switched off still works for this session */
  }
}

/**
 * The token used to ride in the query string, which put it in history and in every shared link.
 * One is still accepted there, because that is how local links were handed out, but it is taken
 * out of the address bar immediately and kept here instead.
 */
function initial(): Daemon {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get("token");
  if (fromUrl) {
    const next: Daemon = { base: "", token: fromUrl };
    remember(next);
    params.delete("token");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
    return next;
  }
  return stored() ?? { base: "", token: null };
}

let daemon: Daemon = initial();

export function currentDaemon(): Daemon {
  return daemon;
}

/** Points this page at another daemon; the caller reloads so every open stream starts again. */
export function setDaemon(next: Daemon): void {
  daemon = { base: next.base.replace(/\/$/, ""), token: next.token };
  remember(daemon);
}

function url(path: string): string {
  return daemon.base ? `${daemon.base}${path}` : path;
}

/** Long enough for a slow local call, short enough that a wedged one never leaves the UI waiting forever. */
const CALL_TIMEOUT_MS = 60_000;
/** A `!` command may run for two minutes on the server; the wait here has to outlast that. */
const SHELL_TIMEOUT_MS = 150_000;
/** Two missed heartbeats. The server sends one every 25s, so silence this long means the stream is gone. */
const STREAM_IDLE_MS = 70_000;

async function call<T>(method: string, path: string, body?: unknown, timeoutMs = CALL_TIMEOUT_MS, signal?: AbortSignal): Promise<T> {
  let response: Response;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  let userCancelled = false;
  const onExternal = () => {
    userCancelled = true;
    abort.abort();
  };
  signal?.addEventListener("abort", onExternal, { once: true });
  try {
    response = await fetch(url(path), {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        // In a header rather than the URL, so it stays out of history, logs and shared links.
        ...(daemon.token ? { authorization: `Bearer ${daemon.token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: daemon.base ? "include" : "same-origin",
      signal: abort.signal,
    });
  } catch {
    throw new MuseCodeIconError(
      userCancelled
        ? "The request was cancelled."
        : abort.signal.aborted
          ? "The local MuseCodeIcon server took too long to answer."
          : "The local MuseCodeIcon server is not reachable. Is it still running?",
      0,
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onExternal);
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const failure = (data ?? {}) as { error?: unknown; kind?: unknown };
    throw new MuseCodeIconError(
      typeof failure.error === "string" ? failure.error : `${method} ${path} failed with ${response.status}.`,
      response.status,
      typeof failure.kind === "string" ? failure.kind : null,
    );
  }
  return data as T;
}

const enc = encodeURIComponent;

/** The MuseCodeIcon client over the local server's REST API and server-sent events. */
export class WebMuseCodeIconClient implements MuseCodeIconClient {
  private readonly handlers = new Set<EventHandler>();
  private source: EventSource | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  /** The handshake is awaited before the stream opens; this stops a second subscriber racing it. */
  private connecting = false;

  probeEnvironment(refresh = false): Promise<EnvironmentStatus> {
    return call<EnvironmentStatus>("GET", `/api/env${refresh ? "?refresh=1" : ""}`);
  }

  async installMuse(opts?: { signal?: AbortSignal }): Promise<EnvironmentStatus> {
    // Installers download hundreds of megabytes; outlast the server's own 15 minutes.
    const { env } = await call<{ ok: boolean; env: EnvironmentStatus }>("POST", "/api/env/install", {}, 16 * 60_000, opts?.signal);
    return env;
  }

  async listProjects(): Promise<ProjectView[]> {
    return (await call<{ projects: ProjectView[] }>("GET", "/api/projects")).projects;
  }

  async addProject(cwd: string, options?: { create?: boolean }): Promise<{ cwd: string; warning: string | null }> {
    const result = await call<{ project: { cwd: string }; warning: string | null }>("POST", "/api/projects", {
      cwd,
      create: options?.create === true,
    });
    return { cwd: result.project.cwd, warning: result.warning };
  }

  async cloneProject(url: string, path: string): Promise<{ cwd: string; warning: string | null }> {
    const result = await call<{ project: { cwd: string }; warning: string | null }>("POST", "/api/projects/clone", { url, path });
    return { cwd: result.project.cwd, warning: result.warning };
  }

  listDirectory(path: string): Promise<DirectoryListing> {
    return call<DirectoryListing>("GET", `/api/fs/list?path=${enc(path)}`);
  }

  async revealPath(path: string): Promise<void> {
    await call("POST", "/api/fs/reveal", { path });
  }

  async hideProject(cwd: string): Promise<void> {
    await call("DELETE", `/api/projects?cwd=${enc(cwd)}`);
  }

  async setPinned(cwd: string, pinned: boolean): Promise<void> {
    await call("PATCH", "/api/projects/pin", { cwd, pinned });
  }

  async setProjectOrder(cwds: string[]): Promise<void> {
    await call("PATCH", "/api/projects/order", { cwds });
  }

  usage(days?: number): Promise<UsageReport> {
    return call<UsageReport>("GET", `/api/usage${days ? `?days=${days}` : ""}`);
  }

  importOmpUsage(): Promise<OmpImportResult> {
    return call<OmpImportResult>("POST", "/api/usage/import-omp");
  }

  async runShellProxy(sessionId: string, command: string): Promise<ShellRun> {
    // The server lets a command run for two minutes, so this must outlast that rather than abandon it early.
    const result = await call<{ run: ShellRun }>("POST", `/api/sessions/${enc(sessionId)}/shell-proxy`, { command }, SHELL_TIMEOUT_MS);
    return result.run;
  }

  async listSessions(options?: { archived?: boolean }): Promise<SessionSummary[]> {
    return (await call<{ sessions: SessionSummary[] }>("GET", `/api/sessions${options?.archived ? "?archived=1" : ""}`)).sessions;
  }

  async discover(cwd?: string): Promise<void> {
    await call("POST", "/api/discover", cwd ? { cwd } : {});
  }

  async startSession(
    cwd: string,
    options?: { approvalMode?: ApprovalMode; modelId?: string; accountId?: string | null },
  ): Promise<SessionSummary> {
    const result = await call<{ session: SessionSummary }>("POST", "/api/sessions", {
      cwd,
      approvalMode: options?.approvalMode,
      modelId: options?.modelId,
      accountId: options?.accountId ?? undefined,
    });
    return result.session;
  }

  loadTranscript(sessionId: string): Promise<TranscriptLoad> {
    return call<TranscriptLoad>("POST", `/api/sessions/${enc(sessionId)}/resume`, {});
  }

  syncTranscript(sessionId: string, cursor: string | null): Promise<TranscriptSync> {
    return call<TranscriptSync>("POST", `/api/sessions/${enc(sessionId)}/sync`, { cursor });
  }

  async updateSession(sessionId: string, patch: { title?: string; archived?: boolean; settled?: boolean; pinned?: boolean }): Promise<SessionSummary | null> {
    return (await call<{ session: SessionSummary | null }>("PATCH", `/api/sessions/${enc(sessionId)}`, patch)).session;
  }

  async sendTurn(
    sessionId: string,
    text: string,
    options?: TurnOptions,
  ): Promise<{ turnId: string | null; disposition: string | null; attachments?: AttachmentView[] }> {
    const result = await call<{ turnId: string | null; disposition: unknown; attachments?: AttachmentView[] }>("POST", "/api/turns", {
      sessionId,
      text,
      ifBusy: options?.ifBusy,
      reasoningEffort: options?.reasoningEffort,
      displayText: options?.displayText,
      attachments: options?.attachments,
    });
    return {
      turnId: result.turnId ?? null,
      disposition: typeof result.disposition === "string" ? result.disposition : null,
      ...(result.attachments ? { attachments: result.attachments } : {}),
    };
  }

  async interruptTurn(sessionId: string, turnId?: string): Promise<void> {
    await call("POST", "/api/turns/interrupt", { sessionId, turnId });
  }

  async unqueueTurn(sessionId: string, turnId: string): Promise<void> {
    await call("POST", "/api/turns/unqueue", { sessionId, turnId });
  }

  async decideApproval(input: ApprovalDecisionInput): Promise<void> {
    await call("POST", "/api/approvals/decide", input);
  }

  async answerUserInput(sessionId: string, userInputId: string, answers: UserInputAnswer[]): Promise<void> {
    await call("POST", "/api/user-input/answer", { sessionId, userInputId, answers });
  }

  async cancelUserInput(sessionId: string, userInputId: string): Promise<void> {
    await call("POST", "/api/user-input/cancel", { sessionId, userInputId });
  }

  async clarifyUserInput(sessionId: string, userInputId: string, content: string): Promise<void> {
    await call("POST", "/api/user-input/clarify", { sessionId, userInputId, content });
  }

  async listModels(sessionId?: string): Promise<ModelOption[]> {
    const result = await call<{ models: unknown }>("GET", `/api/models${sessionId ? `?sessionId=${enc(sessionId)}` : ""}`);
    return parseModelList(result.models);
  }

  async listProviders(): Promise<ProvidersSnapshot> {
    return parseProviders(await call<unknown>("GET", "/api/providers"));
  }

  async saveProvider(input: {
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
  }): Promise<RouterView> {
    const result = await call<{ router: unknown }>("POST", "/api/providers", input);
    const router = parseRouter(result.router);
    if (!router) {
      throw new Error("The server did not return the saved router.");
    }
    return router;
  }

  async removeProvider(id: string): Promise<ProvidersSnapshot> {
    return parseProviders(await call<unknown>("DELETE", `/api/providers/${enc(id)}`));
  }

  async testProvider(id: string): Promise<RouterView> {
    const result = await call<{ router: unknown }>("POST", `/api/providers/${enc(id)}/test`);
    const router = parseRouter(result.router);
    if (!router) {
      throw new Error("The server did not return the tested router.");
    }
    return router;
  }

  async refreshProviderModels(id: string): Promise<RouterView> {
    const result = await call<{ router: unknown }>("POST", `/api/providers/${enc(id)}/models`);
    const router = parseRouter(result.router);
    if (!router) {
      throw new Error("The server did not return the refreshed router.");
    }
    return router;
  }

  async switchProvider(id: string | null): Promise<ProvidersSnapshot> {
    return parseProviders(await call<unknown>("POST", "/api/providers/switch", { id }));
  }

  async switchVariant(variant: { routerId: string; modelId: string; variantId: string } | null): Promise<ProvidersSnapshot> {
    return parseProviders(await call<unknown>("POST", "/api/providers/variant", { variant }));
  }

  async routerStatus(): Promise<RouterStatus> {
    return parseRouterStatus(await call<unknown>("GET", "/api/router/status"));
  }

  async diagnosticsBundle(): Promise<DiagnosticsBundle> {
    return call<DiagnosticsBundle>("GET", "/api/diagnostics/bundle");
  }

  async getSessionSkills(sessionId: string): Promise<SessionSkillsView> {
    return call<SessionSkillsView>("GET", `/api/skills/session?sessionId=${encodeURIComponent(sessionId)}`);
  }

  async setSessionSkills(sessionId: string, ids: string[] | null): Promise<SessionSkillsView> {
    return call<SessionSkillsView>("POST", "/api/skills/session", { sessionId, ids });
  }

  async getTranscriptCache(): Promise<TranscriptCacheView> {
    return call<TranscriptCacheView>("GET", "/api/transcript-cache");
  }

  async clearTranscriptCache(): Promise<TranscriptCacheView> {
    return call<TranscriptCacheView>("POST", "/api/transcript-cache/clear", {});
  }

  async remoteAccess(): Promise<RemoteAccessView> {
    return call<RemoteAccessView>("GET", "/api/remote-access");
  }

  async startLmStudio(input: { model?: string; id?: string } = {}): Promise<{ ok: boolean; detail: string; router?: RouterView }> {
    const result = await call<{ ok?: unknown; detail?: unknown; router?: unknown }>("POST", "/api/router/start", input);
    const router = result.router === undefined ? undefined : (parseRouter(result.router) ?? undefined);
    return {
      ok: result.ok === true,
      detail: typeof result.detail === "string" ? result.detail : "",
      ...(router ? { router } : {}),
    };
  }

  async getTitleSettings(): Promise<TitleSettings> {
    return parseTitleSettings(await call<unknown>("GET", "/api/title-settings"));
  }

  async setTitleSettings(patch: { enabled?: boolean; modelId?: string | null }): Promise<TitleSettings> {
    return parseTitleSettings(await call<unknown>("PATCH", "/api/title-settings", patch));
  }

  async getSandboxSettings(): Promise<SandboxSettings> {
    return parseSandboxSettings(await call<unknown>("GET", "/api/sandbox-settings"));
  }

  async setSandboxSettings(patch: { disabled?: boolean }): Promise<SandboxSettings> {
    return parseSandboxSettings(await call<unknown>("PATCH", "/api/sandbox-settings", patch));
  }

  async listAccounts(): Promise<AccountView[]> {
    return parseAccounts(await call<unknown>("GET", "/api/accounts"));
  }

  async createAccount(id: string, options?: { name?: string; seedFromDefault?: boolean }): Promise<{ id: string; name: string }> {
    const res = await call<{ account: { id: string; name: string } }>("POST", "/api/accounts", {
      id,
      name: options?.name,
      seedFromDefault: options?.seedFromDefault ?? false,
    });
    return res.account;
  }

  async renameAccount(id: string, name: string): Promise<void> {
    await call("PATCH", `/api/accounts/${enc(id)}`, { name });
  }

  async removeAccount(id: string): Promise<void> {
    await call("DELETE", `/api/accounts/${enc(id)}`);
  }

  async setProjectDefaultAccount(cwd: string, accountId: string | null): Promise<void> {
    await call("PATCH", "/api/projects/default-account", { cwd, accountId });
  }

  async accountsHealth(): Promise<{ metaApiKeyInherited: boolean }> {
    return call<{ metaApiKeyInherited: boolean }>("GET", "/api/accounts/health");
  }

  async loginAccount(id: string): Promise<{ url: string; code: string | null } | { fallback: string }> {
    return call<{ url: string; code: string | null } | { fallback: string }>("POST", `/api/accounts/${enc(id)}/login`);
  }

  async getYoloSettings(): Promise<YoloSettings> {
    return parseYoloSettings(await call<unknown>("GET", "/api/yolo-settings"));
  }

  async setYoloSettings(patch: { enabled?: boolean }): Promise<YoloSettings> {
    return parseYoloSettings(await call<unknown>("PATCH", "/api/yolo-settings", patch));
  }

  async getFeedSettings(): Promise<FeedSettings> {
    return parseFeedSettings(await call<unknown>("GET", "/api/feed-settings"));
  }

  async setFeedSettings(patch: { catchUp?: boolean }): Promise<FeedSettings> {
    return parseFeedSettings(await call<unknown>("PATCH", "/api/feed-settings", patch));
  }

  async setSessionModel(sessionId: string, modelId: string): Promise<void> {
    await call("POST", `/api/sessions/${enc(sessionId)}/model`, { model: { modelId } });
  }

  async setApprovalMode(sessionId: string, mode: ApprovalMode): Promise<void> {
    await call("POST", `/api/sessions/${enc(sessionId)}/approval-mode`, { mode });
  }

  async compact(sessionId: string, opts?: { signal?: AbortSignal }): Promise<{ noop: boolean; reason: string | null }> {
    const { result } = await call<{ result: { status?: unknown; reason?: unknown } | null }>(
      "POST",
      `/api/sessions/${enc(sessionId)}/compact`,
      {},
      CALL_TIMEOUT_MS,
      opts?.signal,
    );
    return { noop: result?.status === "noop", reason: typeof result?.reason === "string" ? result.reason : null };
  }

  async runShell(sessionId: string, command: string): Promise<void> {
    await call("POST", `/api/sessions/${enc(sessionId)}/shell`, { command });
  }

  async forkSession(sessionId: string, turnId?: string): Promise<SessionSummary> {
    return (await call<{ session: SessionSummary }>("POST", `/api/sessions/${enc(sessionId)}/fork`, turnId ? { turnId } : {})).session;
  }

  async sideChat(sessionId: string): Promise<SessionSummary> {
    return (await call<{ session: SessionSummary }>("POST", `/api/sessions/${enc(sessionId)}/side`, {})).session;
  }

  listSkills(cwd: string, sessionId?: string): Promise<SkillCatalog> {
    return call<SkillCatalog>("GET", `/api/slash?cwd=${enc(cwd)}${sessionId ? `&sessionId=${enc(sessionId)}` : ""}`);
  }

  searchSkills(offset: number, q: string): Promise<SkillSearchView> {
    const query = q.trim() === "" ? "" : `&q=${enc(q.trim())}`;
    return call<SkillSearchView>("GET", `/api/skills/search?offset=${offset}&limit=200${query}`);
  }
  skillIndexStatus(): Promise<SkillIndexStatusView> {
    return call<SkillIndexStatusView>("GET", `/api/skills/index`);
  }
  async searchSkillEntries(q: string, limit = 40): Promise<SkillEntry[]> {
    return (await call<{ skills: SkillEntry[] }>("GET", `/api/skills/matches?q=${enc(q)}&limit=${limit}`)).skills;
  }
  async lookupSkill(name: string): Promise<SkillEntry | null> {
    return (await call<{ skill: SkillEntry | null }>("GET", `/api/skills/lookup?name=${enc(name)}`)).skill;
  }
  listSkillPage(cwd: string, offset: number, q: string): Promise<SkillPageView> {
    const query = q.trim() === "" ? "" : `&q=${enc(q.trim())}`;
    return call<SkillPageView>("GET", `/api/skills/page?cwd=${enc(cwd)}&offset=${offset}&limit=200${query}`);
  }

  async skillBody(cwd: string, skillId: string): Promise<string> {
    return (await call<{ body: string }>("GET", `/api/slash/skill?cwd=${enc(cwd)}&id=${enc(skillId)}`)).body;
  }

  async researchSearch(query: string): Promise<ResearchResult[]> {
    return (await call<{ results: ResearchResult[] }>("POST", "/api/research/search", { query })).results;
  }

  async figmaMeta(url: string): Promise<{ title: string | null; author: string | null; url: string }> {
    return call("POST", "/api/figma/meta", { url });
  }

  async openFolder(cwd: string, target: "files" | "editor"): Promise<void> {
    await call("POST", "/api/open", { cwd, target });
  }

  async setReasoningEffort(sessionId: string, effort: ReasoningEffort): Promise<void> {
    await call("POST", `/api/sessions/${enc(sessionId)}/effort`, { reasoningEffort: effort });
  }

  async goal(sessionId: string, action: GoalAction, objective?: string): Promise<{ turnId: string | null }> {
    const result = await call<{ turnId?: string | null }>("POST", `/api/sessions/${enc(sessionId)}/goal`, { action, objective });
    return { turnId: result.turnId ?? null };
  }

  async polishText(text: string, mode: PolishMode): Promise<string> {
    return (await call<{ text: string }>("POST", "/api/polish", { text, mode })).text;
  }

  async subagent(sessionId: string, action: SubagentAction, subagentId: string, options?: { reason?: string; body?: string }): Promise<void> {
    await call("POST", `/api/sessions/${enc(sessionId)}/subagent`, { action, subagentId, reason: options?.reason, body: options?.body });
  }

  async task(sessionId: string, action: TaskAction, taskId?: string): Promise<void> {
    await call("POST", `/api/sessions/${enc(sessionId)}/tasks`, { action, taskId });
  }

  async workflow(sessionId: string, action: WorkflowAction, workflowRunId: string, child?: { childId: string; attempt: number }): Promise<void> {
    await call("POST", `/api/sessions/${enc(sessionId)}/workflow`, { action, workflowRunId, childId: child?.childId, attempt: child?.attempt });
  }

  async readOutput(sessionId: string, itemId: string, outputRef: string, offset = 0): Promise<OutputRange> {
    const path = `/api/sessions/${enc(sessionId)}/output?itemId=${enc(itemId)}&outputRef=${enc(outputRef)}&offset=${offset}`;
    return (await call<{ output: OutputRange }>("GET", path)).output;
  }

  async planUsage(): Promise<{ usage: PlanUsage | null; byAccount: PlanUsageByAccount }> {
    const res = await call<{ usage: PlanUsage | null; byAccount?: PlanUsageByAccount }>("GET", "/api/plan-usage");
    return { usage: res.usage, byAccount: res.byAccount ?? {} };
  }

  listFiles(cwd: string, path: string): Promise<FileListing> {
    return call<FileListing>("GET", `/api/files/list?cwd=${enc(cwd)}&path=${enc(path)}`);
  }

  readFile(cwd: string, path: string): Promise<FileContent> {
    return call<FileContent>("GET", `/api/files/read?cwd=${enc(cwd)}&path=${enc(path)}`);
  }

  async listFileSymbols(cwd: string, path: string): Promise<FileSymbolView[]> {
    return (await call<{ symbols: FileSymbolView[] }>("GET", `/api/files/symbols?cwd=${enc(cwd)}&path=${enc(path)}`)).symbols;
  }

  readFileSymbol(cwd: string, path: string, name: string): Promise<{ snippet: string; line: number }> {
    return call("GET", `/api/files/symbol?cwd=${enc(cwd)}&path=${enc(path)}&name=${enc(name)}`);
  }

  writeFile(cwd: string, path: string, content: string, baseMtimeMs: number | null): Promise<{ path: string; size: number; mtimeMs: number }> {
    return call("PUT", "/api/files/write", { cwd, path, content, baseMtimeMs });
  }

  revertChanges(cwd: string, path: string, steps: { before: string | null; after: string }[]): Promise<{ path: string; outcome: "reverted" | "deleted" }> {
    return call("POST", "/api/files/revert", { cwd, path, steps });
  }

  createShare(input: { title: string; project: string; messages: { role: string; text: string }[] }, opts?: { signal?: AbortSignal }): Promise<{ id: string; url: string }> {
    return call("POST", "/api/shares", input, CALL_TIMEOUT_MS, opts?.signal);
  }

  exportThread(sessionId: string, markdown: string): Promise<{ path: string }> {
    return call("POST", "/api/threads/export", { sessionId, markdown });
  }

  async listWorktrees(cwd: string): Promise<WorktreeView[]> {
    return (await call<{ worktrees: WorktreeView[] }>("GET", `/api/worktrees?cwd=${encodeURIComponent(cwd)}`)).worktrees;
  }

  addWorktree(cwd: string, branch: string): Promise<{ path: string; branch: string; created: boolean }> {
    return call("POST", "/api/worktrees", { cwd, branch });
  }

  async removeWorktree(cwd: string, path: string, force?: boolean): Promise<void> {
    await call("DELETE", "/api/worktrees", { cwd, path, force: force ?? false });
  }

  async pruneWorktrees(cwd: string): Promise<void> {
    await call("POST", "/api/worktrees/prune", { cwd });
  }

  diagnose(cwd: string, paths: string[], opts?: { signal?: AbortSignal }): Promise<DiagnosticReport> {
    return call("POST", "/api/diagnostics", { cwd, paths }, CALL_TIMEOUT_MS, opts?.signal);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await call("DELETE", `/api/sessions/${enc(sessionId)}`);
  }

  listSkillFolders(): Promise<SkillFoldersView> {
    return call("GET", "/api/skills/folders");
  }

  addSkillFolder(path: string): Promise<SkillFoldersView> {
    return call("POST", "/api/skills/folders", { path });
  }

  removeSkillFolder(path: string): Promise<SkillFoldersView> {
    return call("DELETE", `/api/skills/folders?path=${encodeURIComponent(path)}`);
  }

  async listSkillFeeds(): Promise<SkillFeedView[]> {
    return (await call<{ feeds: SkillFeedView[] }>("GET", "/api/skills/feeds")).feeds;
  }

  async addSkillFeed(url: string): Promise<SkillFeedView> {
    return (await call<{ feed: SkillFeedView }>("POST", "/api/skills/feeds", { url })).feed;
  }

  async removeSkillFeed(id: string): Promise<void> {
    await call("DELETE", `/api/skills/feeds/${encodeURIComponent(id)}`);
  }

  async refreshSkillFeed(id: string): Promise<SkillFeedView> {
    return (await call<{ feed: SkillFeedView }>("POST", `/api/skills/feeds/${encodeURIComponent(id)}/refresh`, {})).feed;
  }

  async checkSkillFeedUpdates(): Promise<SkillFeedUpdateView[]> {
    return (await call<{ feeds: SkillFeedUpdateView[] }>("GET", "/api/skills/feeds/updates")).feeds;
  }

  async listMcpServers(): Promise<McpServerView[]> {
    return (await call<{ servers: McpServerView[] }>("GET", "/api/mcp")).servers;
  }

  async addMcpServer(input: { name: string; url?: string; command?: string; args?: string[] }): Promise<McpServerView[]> {
    return (await call<{ servers: McpServerView[] }>("POST", "/api/mcp", input)).servers;
  }

  async removeMcpServer(name: string): Promise<McpServerView[]> {
    return (await call<{ servers: McpServerView[] }>("DELETE", `/api/mcp?name=${encodeURIComponent(name)}`)).servers;
  }

  async listSchedules(): Promise<ScheduleView[]> {
    return (await call<{ schedules: ScheduleView[] }>("GET", "/api/schedules")).schedules;
  }

  async addSchedule(input: { sessionId: string; prompt: string; time: string; days?: number[] }): Promise<ScheduleView> {
    return (await call<{ schedule: ScheduleView }>("POST", "/api/schedules", input)).schedule;
  }

  async setScheduleEnabled(id: string, enabled: boolean): Promise<ScheduleView> {
    return (await call<{ schedule: ScheduleView }>("PATCH", `/api/schedules/${encodeURIComponent(id)}`, { enabled })).schedule;
  }

  async removeSchedule(id: string): Promise<void> {
    await call("DELETE", `/api/schedules/${encodeURIComponent(id)}`);
  }

  async searchFiles(cwd: string, query: string): Promise<FileEntry[]> {
    return (await call<{ files: FileEntry[] }>("GET", `/api/files/search?cwd=${enc(cwd)}&q=${enc(query)}`)).files;
  }

  async openFileExternally(cwd: string, path: string): Promise<void> {
    await call("POST", "/api/files/open", { cwd, path });
  }

  fileUrl(cwd: string, path: string): string {
    return this.assetUrl(`/api/files/raw?cwd=${enc(cwd)}&path=${enc(path)}`);
  }

  /**
   * A server path the browser loads by itself, like an attachment's bytes. It carries no token: the
   * cookie from the handshake is what lets these through, so nothing secret ends up in an `img` tag.
   */
  assetUrl(path: string): string {
    return url(path);
  }

  subscribe(handler: EventHandler): () => void {
    this.handlers.add(handler);
    void this.connect();
    return () => {
      this.handlers.delete(handler);
      if (this.handlers.size === 0) {
        this.stopWatchdog();
        this.source?.close();
        this.source = null;
      }
    };
  }

  private async connect(): Promise<void> {
    if (this.source || this.connecting) {
      return;
    }
    this.connecting = true;
    try {
      // EventSource cannot send a header, so the token buys a cookie first and the stream uses that.
      if (daemon.token) {
        await call("POST", "/api/auth", { token: daemon.token });
      }
    } catch {
      // Let the stream try anyway: an unauthenticated daemon needs no handshake, and a real refusal
      // surfaces as a lost connection rather than a silent nothing.
    } finally {
      this.connecting = false;
    }
    if (this.source || this.handlers.size === 0) {
      return;
    }
    const source = new EventSource(url("/api/events"), { withCredentials: Boolean(daemon.base) });
    source.addEventListener("musecodeicon", (message) => {
      this.touch();
      try {
        this.dispatch(JSON.parse((message as MessageEvent<string>).data) as MuseCodeIconEvent);
      } catch {
        /* ignore malformed frames */
      }
    });
    // The server's heartbeat: proof the stream is still carrying, and nothing else.
    source.addEventListener("ping", () => this.touch());
    source.addEventListener("open", () => this.touch());
    source.addEventListener("error", () => this.dispatch({ type: "connection", state: "lost" }));
    this.source = source;
    this.touch();
  }

  /** Restarts the idle timer. A stream that says nothing for two missed heartbeats is treated as dead. */
  private touch(): void {
    this.stopWatchdog();
    this.watchdog = setTimeout(() => this.revive(), STREAM_IDLE_MS);
  }

  private stopWatchdog(): void {
    if (this.watchdog !== null) {
      clearTimeout(this.watchdog);
      this.watchdog = null;
    }
  }

  /**
   * A dead stream the browser cannot see: a proxy can hold the connection open long after its upstream has
   * gone, so no `error` ever fires and the app sits on a transcript that stopped moving. Tearing it down by
   * hand and opening a new one brings back `hello`, which is what makes the app reload what it missed.
   */
  private revive(): void {
    this.stopWatchdog();
    this.source?.close();
    this.source = null;
    this.dispatch({ type: "connection", state: "lost" });
    if (this.handlers.size > 0) {
      void this.connect();
    }
  }

  private dispatch(event: MuseCodeIconEvent): void {
    for (const handler of [...this.handlers]) {
      handler(event);
    }
  }
}
