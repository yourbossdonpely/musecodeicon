import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MuseCodeIconError, type EventHandler, type MuseCodeIconClient } from "../src/client.js";
import { MuseCodeIconController, hashToRoute, staleThreadReason, type Platform } from "../src/model/controller.js";
import type { AppUpdater, AvailableUpdate } from "../src/model/updates.js";
import { buildTurns } from "../src/model/fold.js";
import { ZOOM_MAX, ZOOM_MIN } from "../src/model/store.js";
import type {
  ModelOverrideView,
  ProvidersSnapshot,
  RouterKind,
  RouterView,
  SessionSummary,
  SkillEntry,
  TranscriptLoad,
  UserInputRequest,
} from "../src/types.js";
import { historyEvents } from "./fixtures/probe.js";

const SESSION: SessionSummary = {
  sessionId: "s1",
  cwd: "/work/app",
  title: "Probe",
  titleSource: "auto",
  turnCount: 3,
  modelId: "muse-spark-1.3",
  origin: "musecodeicon",
  archived: false,
  createdAt: "2026-09-11T00:00:00.000Z",
  activityAt: "2026-09-11T00:00:00.000Z",
  settled: false,
  settledAt: null,
  unsettledAt: null,
  pinned: false,
  sandboxDisabled: false,
  accountId: null,
  live: null,
};

function load(overrides: Partial<TranscriptLoad> = {}): TranscriptLoad {
  return {
    session: SESSION,
    msp: { status: "idle", activeTurnId: null, modelId: "muse-spark-1.3", approvalMode: "onRequest", workspaceRoot: "/work/app", turnCount: 3 },
    events: historyEvents,
    truncated: false,
    pending: { approvals: [], userInputs: [] },
    readOnly: false,
    readOnlyReason: null,
    ...overrides,
  };
}

class FakeClient implements MuseCodeIconClient {
  handler: EventHandler | null = null;
  sent: {
    sessionId: string;
    text: string;
    ifBusy?: string;
    displayText?: string;
    attachments?: { name: string; mediaType: string; base64: string }[];
  }[] = [];
  actions: string[] = [];
  orders: string[][] = [];
  skills: SkillEntry[] = [];
  transcript: () => Promise<TranscriptLoad> = async () => load();
  sendResult: () => Promise<{ turnId: string | null; disposition: string | null }> = async () => ({ turnId: "t9", disposition: "started" });

  async probeEnvironment() {
    return { platform: "linux", wslAvailable: false, defaultDistro: null, museFound: true, musePath: "/usr/bin/muse", version: "0.2.0", persistent: true };
  }
  installCalls = 0;
  installError: Error | null = null;
  async installMuse() {
    this.installCalls += 1;
    if (this.installError) {
      const error = this.installError;
      this.installError = null;
      throw error;
    }
    return { platform: "linux", wslAvailable: false, defaultDistro: null, museFound: true, musePath: "/usr/bin/muse", version: "0.2.0", persistent: true };
  }
  projects: import("../src/types.js").ProjectView[] = [
    { cwd: "/work/app", displayName: "app", pinned: false, activityAt: SESSION.activityAt, defaultAccountId: null },
  ];
  async listProjects() {
    return [...this.projects];
  }
  async addProject(cwd: string) {
    return { cwd, warning: null };
  }
  async cloneProject(_url: string, path: string) {
    return { cwd: path, warning: null };
  }
  async listDirectory(path: string) {
    return { directory: path, parent: null, separator: "/" as const, exists: true, entries: [] };
  }
  assetUrl(path: string) {
    return path;
  }
  async revealPath() {}
  async hideProject() {}
  async setPinned() {}
  async listSessions() {
    return [SESSION];
  }
  async discover() {}
  startCalls: { cwd: string; approvalMode?: string; modelId?: string; accountId: string | null }[] = [];
  async startSession(cwd: string, options?: { approvalMode?: string; modelId?: string; accountId?: string | null }) {
    this.startCalls.push({ cwd, approvalMode: options?.approvalMode, modelId: options?.modelId, accountId: options?.accountId ?? null });
    return { ...SESSION, accountId: options?.accountId ?? null };
  }
  loadTranscript() {
    return this.transcript();
  }
  syncResult: import("../src/types.js").TranscriptSync = { status: "upToDate", activeTurnId: null, pending: { approvals: [], userInputs: [] } };
  syncCalls: (string | null)[] = [];
  async syncTranscript(_sessionId: string, cursor: string | null) {
    this.syncCalls.push(cursor);
    return this.syncResult;
  }
  updated: { sessionId: string; patch: object }[] = [];
  updateError: Error | null = null;
  async updateSession(sessionId: string, patch: object) {
    if (this.updateError) {
      const error = this.updateError;
      this.updateError = null;
      throw error;
    }
    this.updated.push({ sessionId, patch });
    return SESSION;
  }
  async sendTurn(
    sessionId: string,
    text: string,
    options?: { ifBusy?: string; displayText?: string; attachments?: { name: string; mediaType: string; base64: string }[] },
  ) {
    this.sent.push({
      sessionId,
      text,
      ifBusy: options?.ifBusy,
      displayText: options?.displayText,
      attachments: options?.attachments,
    });
    return this.sendResult();
  }
  async interruptTurn() {}
  unqueued: { sessionId: string; turnId: string }[] = [];
  unqueueError: Error | null = null;
  async unqueueTurn(sessionId: string, turnId: string) {
    if (this.unqueueError) {
      const error = this.unqueueError;
      this.unqueueError = null;
      throw error;
    }
    this.unqueued.push({ sessionId, turnId });
  }
  decided: { approvalId: string; choiceId: string }[] = [];
  async decideApproval(input: { approvalId: string; choiceId: string }) {
    this.decided.push({ approvalId: input.approvalId, choiceId: input.choiceId });
  }
  async answerUserInput() {}
  async cancelUserInput() {}
  async clarifyUserInput() {}
  async listModels() {
    return [];
  }
  /** Router providers: no routers here unless a test sets them. */
  providers: ProvidersSnapshot = { activeId: null, activeVariant: null, routers: [], columns: [], metaDefaults: { provider: "meta", model: null } };
  async listProviders() {
    return this.providers;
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
    const router: RouterView = {
      id: input.id ?? "router",
      name: input.name ?? "Router",
      kind: input.kind,
      baseUrl: input.baseUrl ?? "",
      enabled: input.enabled ?? true,
      apiKeyEnv: input.apiKeyEnv ?? [],
      hasKey: !!input.apiKey,
      headers: input.headers ?? {},
      body: input.body ?? {},
      modelOverrides: input.modelOverrides ?? {},
      models: ["m"],
      configured: true,
      healthy: true,
      active: false,
      inPicker: input.enabled ?? true,
      lastProbe: { ok: true, at: 0, detail: "1 model available." },
    };
    this.providers = { ...this.providers, routers: [router] };
    return router;
  }
  async removeProvider(id: string) {
    this.providers = { ...this.providers, routers: this.providers.routers.filter((r) => r.id !== id) };
    return this.providers;
  }
  async testProvider() {
    return this.providers.routers[0]!;
  }
  async refreshProviderModels() {
    return this.providers.routers[0]!;
  }
  switchedVariants: ({ routerId: string; modelId: string; variantId: string } | null)[] = [];
  async switchVariant(variant: { routerId: string; modelId: string; variantId: string } | null) {
    this.switchedVariants.push(variant);
    this.providers = { ...this.providers, activeVariant: variant };
    return this.providers;
  }
  async switchProvider(id: string | null) {
    this.providers = { ...this.providers, activeId: id };
    return this.providers;
  }
  async routerStatus() {
    return { adapter: { listening: false, port: null, providerId: null }, lmStudio: { available: false, running: false, detail: "" }, activeId: null };
  }
  async diagnosticsBundle() {
    return {
      generatedAt: 0,
      app: { version: "test", platform: "test", arch: "test", node: "", persistent: false },
      env: { runtime: "native", museFound: true, museSignedIn: true, wslAvailable: false, sshFound: false, tinyfishKeyed: false },
      hosts: { managed: 0, starting: 0, lastErrorPresent: false, lastErrorLength: 0, protocolErrors: 0, forwardFailures: 0 },
      store: { projects: 0, sessions: 0, transcriptCacheEntries: 0, transcriptCacheBytes: 0 },
      data: { databaseBytes: 0, skillIndexBytes: 0 },
      skills: { indexState: "ready", scanned: 0, total: 0, complete: true, indexedAgeMs: 0 },
      routers: { configured: 0, enabled: 0, healthy: 0, active: false, kinds: [] },
      tail: {},
    };
  }
  sessionSkills = new Map<string, string[] | null>();
  async getSessionSkills(sessionId: string) {
    return { sessionId, ids: this.sessionSkills.get(sessionId) ?? null };
  }
  async setSessionSkills(sessionId: string, ids: string[] | null) {
    this.sessionSkills.set(sessionId, ids);
    return { sessionId, ids };
  }
  async getTranscriptCache() {
    return { entries: 0, bytes: 0, limitEntries: 20, maxBytes: 64 * 1024 * 1024 };
  }
  async clearTranscriptCache() {
    return { entries: 0, bytes: 0, limitEntries: 20, maxBytes: 64 * 1024 * 1024 };
  }
  async remoteAccess() {
    return { host: "127.0.0.1", port: 0, lanAddresses: [] as string[], tokenRequired: false, instructions: [] as string[] };
  }
  async startLmStudio() {
    return { ok: false, detail: "not installed" };
  }
  titleSettings = { enabled: true, modelId: null as string | null };
  titleError: Error | null = null;
  titleGate: Promise<void> | null = null;
  async getTitleSettings() {
    return { ...this.titleSettings };
  }
  async setTitleSettings(patch: { enabled?: boolean; modelId?: string | null }) {
    if (this.titleGate) {
      await this.titleGate;
    }
    if (this.titleError) {
      const error = this.titleError;
      this.titleError = null;
      throw error;
    }
    this.titleSettings = {
      enabled: patch.enabled ?? this.titleSettings.enabled,
      modelId: patch.modelId !== undefined ? patch.modelId : this.titleSettings.modelId,
    };
    return { ...this.titleSettings };
  }
  sandboxSettings = { disabled: false };
  sandboxError: Error | null = null;
  sandboxGate: Promise<void> | null = null;
  sandboxCalls: (boolean | undefined)[] = [];
  async getSandboxSettings() {
    return { ...this.sandboxSettings };
  }
  async setSandboxSettings(patch: { disabled?: boolean }) {
    this.sandboxCalls.push(patch.disabled);
    if (this.sandboxGate) {
      await this.sandboxGate;
    }
    if (this.sandboxError) {
      const error = this.sandboxError;
      this.sandboxError = null;
      throw error;
    }
    this.sandboxSettings = { disabled: patch.disabled ?? this.sandboxSettings.disabled };
    return { ...this.sandboxSettings };
  }
  yoloSettings = { enabled: false };
  yoloError: Error | null = null;
  yoloGate: Promise<void> | null = null;
  yoloCalls: (boolean | undefined)[] = [];
  async getYoloSettings() {
    return { ...this.yoloSettings };
  }
  async setYoloSettings(patch: { enabled?: boolean }) {
    this.yoloCalls.push(patch.enabled);
    if (this.yoloGate) {
      await this.yoloGate;
    }
    if (this.yoloError) {
      const error = this.yoloError;
      this.yoloError = null;
      throw error;
    }
    this.yoloSettings = { enabled: patch.enabled ?? this.yoloSettings.enabled };
    return { ...this.yoloSettings };
  }
  feedSettings = { catchUp: false };
  feedError: Error | null = null;
  feedGate: Promise<void> | null = null;
  feedCalls: (boolean | undefined)[] = [];
  async getFeedSettings() {
    return { ...this.feedSettings };
  }
  async setFeedSettings(patch: { catchUp?: boolean }) {
    this.feedCalls.push(patch.catchUp);
    if (this.feedGate) {
      await this.feedGate;
    }
    if (this.feedError) {
      const error = this.feedError;
      this.feedError = null;
      throw error;
    }
    this.feedSettings = { catchUp: patch.catchUp ?? this.feedSettings.catchUp };
    return { ...this.feedSettings };
  }
  async setSessionModel() {}
  approvalModes: { sessionId: string; mode: string }[] = [];
  approvalModeFailFor: Set<string> = new Set();
  async setApprovalMode(sessionId: string, mode: string) {
    this.approvalModes.push({ sessionId, mode });
    if (this.approvalModeFailFor.has(sessionId)) {
      throw new Error(`could not set the approval mode for ${sessionId}`);
    }
  }
  async setProjectOrder(cwds: string[]) {
    this.orders.push(cwds);
  }
  async usage() {
    return { since: "2026-09-01T00:00:00.000Z", days: 30, buckets: [], threads: [] };
  }
  async importOmpUsage() {
    return { files: 0, sessions: 0, calls: 0, skipped: 0 };
  }
  async runShellProxy(sessionId: string, command: string) {
    this.actions.push(`shell-proxy:${command}`);
    return {
      id: `run-${this.actions.length}`,
      sessionId,
      command,
      exitCode: 0,
      output: `ran ${command}`,
      truncated: false,
      durationMs: 12,
      at: "2026-09-11T22:00:00.000Z",
    };
  }
  compactNoop = false;
  async compact() {
    this.actions.push("compact");
    return { noop: this.compactNoop, reason: this.compactNoop ? "no_compactable_history" : null };
  }
  async runShell(sessionId: string, command: string) {
    this.actions.push(`shell:${sessionId}:${command}`);
  }
  forkError: Error | null = null;
  async forkSession(sessionId?: string, turnId?: string) {
    if (this.forkError) {
      const error = this.forkError;
      this.forkError = null;
      throw error;
    }
    this.actions.push(turnId ? `fork:${sessionId}:${turnId}` : "fork");
    return { ...SESSION, sessionId: "s2", title: turnId ? "Probe (rollback)" : "Probe (fork)" };
  }
  async sideChat(sessionId: string) {
    this.actions.push(`side:${sessionId}`);
    return { ...SESSION, sessionId: "s3", title: "Probe (side chat)", sideOf: sessionId };
  }
  /** What the server reported about the local skill folders, when a test sets it. */
  skillScan: import("../src/types.js").SkillFolderScan | null = null;
  /** Every paged skill request the controller forwarded, so a test can see the offsets. */
  skillPages: Array<{ offset: number; q: string }> = [];
  /** Every index search the controller forwarded. */
  skillSearches: Array<{ offset: number; q: string }> = [];
  /** Skills the whole-folder index knows but the capped catalog does not list. */
  extraSkills: SkillEntry[] = [];
  /** Every exact-name lookup the controller forwarded. */
  skillLookups: string[] = [];
  async searchSkillEntries(q: string, limit = 40) {
    const needle = q.trim().toLowerCase();
    const all = [...this.skills, ...this.extraSkills];
    return (needle === "" ? all : all.filter((skill) => `${skill.name} ${skill.displayName} ${skill.description}`.toLowerCase().includes(needle))).slice(0, limit);
  }
  async lookupSkill(name: string) {
    this.skillLookups.push(name);
    const wanted = name.trim().toLowerCase().replace(/^folder:/, "");
    return (
      [...this.skills, ...this.extraSkills].find(
        (skill) => skill.id.toLowerCase() === wanted || skill.name.toLowerCase() === wanted || skill.id.toLowerCase() === `folder:${wanted}`,
      ) ?? null
    );
  }
  async searchSkills(offset: number, q: string) {
    this.skillSearches.push({ offset, q });
    const page = { skills: offset === 0 ? this.skills : [], total: this.skills.length, next: null, examined: this.skills.length, capped: false };
    return { ...page, complete: true, indexedAt: Date.now(), source: "index" as const, state: "ready" as const };
  }
  async skillIndexStatus() {
    return {
      state: "ready" as const,
      scanned: this.skills.length,
      total: this.skills.length,
      complete: true,
      indexedAt: Date.now(),
      cacheFile: null,
      error: null,
    };
  }
  async listSkillPage(_cwd: string, offset: number, q: string) {
    this.skillPages.push({ offset, q });
    return { skills: offset === 0 ? this.skills : [], total: this.skills.length, next: null, examined: this.skills.length, capped: false };
  }
  async listSkills(_cwd: string, sessionId?: string) {
    this.skillSessions.push(sessionId);
    return this.skillScan ? { skills: this.skills, error: null, folders: this.skillScan } : { skills: this.skills, error: null };
  }
  async skillBody(_cwd: string, skillId: string) {
    if (this.skillBodyError) {
      const error = this.skillBodyError;
      this.skillBodyError = null;
      throw error;
    }
    return `Instructions for ${skillId}.`;
  }
  skillBodyError: Error | null = null;
  researchValue: Array<{ url: string; title: string; snippet: string }> = [];
  researchError: Error | null = null;
  async researchSearch(_query: string) {
    if (this.researchError) {
      const error = this.researchError;
      this.researchError = null;
      throw error;
    }
    return this.researchValue;
  }
  figmaMetaValue: { title: string | null; author: string | null; url: string } | null = null;
  async figmaMeta(url: string) {
    return this.figmaMetaValue ?? { title: `Design at ${url}`, author: "Figma", url };
  }
  skillFoldersView: import("../src/types.js").SkillFoldersView = { folders: [], agentsDir: "", agentsFound: false, agentsCount: 0 };
  feeds: import("../src/types.js").SkillFeedView[] = [];
  skillFeedsError: Error | null = null;
  refreshedFeeds: string[] = [];
  async listSkillFeeds() {
    if (this.skillFeedsError) {
      throw this.skillFeedsError;
    }
    return [...this.feeds];
  }
  async addSkillFeed(url: string) {
    if (this.skillFeedsError) {
      throw this.skillFeedsError;
    }
    const feed: import("../src/types.js").SkillFeedView = { id: `f${this.feeds.length}`, url, skills: [{ name: "x", version: "1" }], pulledAt: 1 };
    this.feeds = [...this.feeds, feed];
    return feed;
  }
  async removeSkillFeed(id: string) {
    this.feeds = this.feeds.filter((feed) => feed.id !== id);
  }
  async refreshSkillFeed(id: string) {
    this.refreshedFeeds.push(id);
    const feed = this.feeds.find((entry) => entry.id === id);
    if (!feed) {
      throw new Error("no such feed");
    }
    return feed;
  }
  feedUpdates: import("../src/types.js").SkillFeedUpdateView[] = [];
  async checkSkillFeedUpdates() {
    return [...this.feedUpdates];
  }
  skillFolderError: Error | null = null;
  async listSkillFolders() {
    if (this.skillFolderError) {
      const error = this.skillFolderError;
      this.skillFolderError = null;
      throw error;
    }
    return this.skillFoldersView;
  }
  async addSkillFolder(path: string) {
    this.skillFoldersView = { ...this.skillFoldersView, folders: [...this.skillFoldersView.folders, path] };
    return this.skillFoldersView;
  }
  async removeSkillFolder(path: string) {
    this.skillFoldersView = { ...this.skillFoldersView, folders: this.skillFoldersView.folders.filter((f) => f !== path) };
    return this.skillFoldersView;
  }
  mcpServers: import("../src/types.js").McpServerView[] = [];
  mcpError: Error | null = null;
  async listMcpServers() {
    if (this.mcpError) {
      const error = this.mcpError;
      this.mcpError = null;
      throw error;
    }
    return [...this.mcpServers];
  }
  async addMcpServer(input: { name: string; url?: string; command?: string; args?: string[] }) {
    this.mcpServers = [
      ...this.mcpServers,
      { name: input.name, type: input.url ? "streamable-http" : "stdio", enabled: true, source: "user", url: input.url ?? null, command: input.command ?? null, args: input.args ?? [] },
    ];
    return [...this.mcpServers];
  }
  async removeMcpServer(name: string) {
    this.mcpServers = this.mcpServers.filter((s) => s.name !== name);
    return [...this.mcpServers];
  }
  schedules: import("../src/types.js").ScheduleView[] = [];
  async listSchedules() {
    return [...this.schedules];
  }
  async addSchedule(input: { sessionId: string; prompt: string; time: string; days?: number[] }) {
    const schedule = {
      id: `sch-${this.schedules.length + 1}`,
      sessionId: input.sessionId,
      prompt: input.prompt,
      time: input.time,
      days: input.days ?? [],
      enabled: true,
      lastRun: null,
      createdAt: new Date().toISOString(),
    };
    this.schedules = [...this.schedules, schedule];
    return schedule;
  }
  async setScheduleEnabled(id: string, enabled: boolean) {
    const schedule = this.schedules.find((s) => s.id === id);
    if (!schedule) {
      throw new Error("unknown schedule");
    }
    schedule.enabled = enabled;
    return schedule;
  }
  async removeSchedule(id: string) {
    this.schedules = this.schedules.filter((s) => s.id !== id);
  }
  async openFolder() {}
  skillSessions: (string | undefined)[] = [];
  efforts: string[] = [];
  goalError: Error | null = null;
  async setReasoningEffort(sessionId: string, effort: string) {
    this.efforts.push(`${sessionId}:${effort}`);
  }
  async goal(sessionId: string, action: string, objective?: string) {
    if (this.goalError) {
      throw this.goalError;
    }
    this.actions.push(`goal:${sessionId}:${action}${objective ? `:${objective}` : ""}`);
    return { turnId: action === "set" || action === "resume" ? "t-goal" : null };
  }
  async subagent(sessionId: string, action: string, subagentId: string, options?: { body?: string }) {
    this.actions.push(`subagent:${sessionId}:${action}:${subagentId}${options?.body ? `:${options.body}` : ""}`);
  }
  async task(sessionId: string, action: string, taskId?: string) {
    this.actions.push(`task:${sessionId}:${action}${taskId ? `:${taskId}` : ""}`);
  }
  workflowError: Error | null = null;
  async workflow(sessionId: string, action: string, workflowRunId: string, child?: { childId: string; attempt: number }) {
    if (this.workflowError) {
      throw this.workflowError;
    }
    this.actions.push(`workflow:${sessionId}:${action}:${workflowRunId}${child ? `:${child.childId}@${child.attempt}` : ""}`);
  }
  async readOutput(_sessionId: string, _itemId: string, _outputRef: string, offset = 0) {
    return { content: offset === 0 ? "first " : "second", encoding: "utf8", mediaType: "text/plain", offsetBytes: offset, byteLen: 6, eof: offset > 0 };
  }
  plan: import("../src/types.js").PlanUsage | null = null;
  planByAccount: Record<string, import("../src/types.js").PlanUsage> = {};
  async planUsage() {
    return { usage: this.plan, byAccount: this.planByAccount };
  }
  accounts: import("../src/types.js").AccountView[] = [];
  accountCalls: { kind: "create" | "rename" | "remove" | "default"; id?: string; cwd?: string; accountId?: string | null; name?: string }[] = [];
  async listAccounts() {
    return [...this.accounts];
  }
  async createAccount(id: string, options?: { name?: string; seedFromDefault?: boolean }) {
    this.accountCalls.push({ kind: "create", id, name: options?.name });
    this.accounts.push({ id, name: options?.name ?? id, hasLogin: false, email: null, lastUsedAt: null });
    return { id, name: options?.name ?? id };
  }
  async renameAccount(id: string, name: string) {
    this.accountCalls.push({ kind: "rename", id, name });
    const account = this.accounts.find((a) => a.id === id);
    if (account) {
      account.name = name;
    }
  }
  async removeAccount(id: string) {
    this.accountCalls.push({ kind: "remove", id });
    this.accounts = this.accounts.filter((a) => a.id !== id);
  }
  setProjectDefaultAccountError: Error | null = null;
  async setProjectDefaultAccount(cwd: string, accountId: string | null) {
    this.accountCalls.push({ kind: "default", cwd, accountId });
    if (this.setProjectDefaultAccountError) {
      const error = this.setProjectDefaultAccountError;
      this.setProjectDefaultAccountError = null;
      throw error;
    }
  }
  metaApiKeyInherited = false;
  async accountsHealth() {
    return { metaApiKeyInherited: this.metaApiKeyInherited };
  }
  loginAccountResult: { url: string; code: string | null } | { fallback: string } = {
    url: "https://auth.meta.com/oauth/device/?code=TEST-CODE",
    code: "TEST-CODE",
  };
  loginAccountCalls: string[] = [];
  async loginAccount(id: string) {
    this.loginAccountCalls.push(id);
    return this.loginAccountResult;
  }
  writes: { path: string; content: string; baseMtimeMs: number | null }[] = [];
  writeError: Error | null = null;
  async listFiles(_cwd: string, path: string) {
    return { path, entries: [], truncated: false };
  }
  async readFile(_cwd: string, path: string) {
    return { path, name: path, size: 3, mtimeMs: 100, kind: "markdown" as const, mediaType: "text/markdown", content: "# a", truncated: false };
  }
  async listFileSymbols() {
    return [{ name: "greet", kind: "function", line: 1 }];
  }
  async readFileSymbol(_cwd: string, _path: string, name: string) {
    if (name !== "greet") {
      throw new Error("No such symbol in that file.");
    }
    return { snippet: "export function greet() {}", line: 1 };
  }
  async writeFile(_cwd: string, path: string, content: string, baseMtimeMs: number | null) {
    if (this.writeError) {
      const error = this.writeError;
      this.writeError = null;
      throw error;
    }
    this.writes.push({ path, content, baseMtimeMs });
    return { path, size: content.length, mtimeMs: 200 };
  }
  async searchFiles() {
    return [];
  }
  async openFileExternally() {}
  async revertChanges() {
    return { path: "", outcome: "reverted" as const };
  }

  deleted: string[] = [];
  deleteError: Error | null = null;
  async deleteSession(sessionId: string) {
    if (this.deleteError) {
      const error = this.deleteError;
      this.deleteError = null;
      throw error;
    }
    this.deleted.push(sessionId);
  }
  polished: { text: string; mode: string }[] = [];
  polishResult: string | null = null;
  polishError: Error | null = null;
  async polishText(text: string, mode: string) {
    if (this.polishError) {
      const error = this.polishError;
      this.polishError = null;
      throw error;
    }
    this.polished.push({ text, mode });
    return this.polishResult ?? text;
  }
  diagnoses: { cwd: string; paths: string[] }[] = [];
  diagnoseResult: import("../src/types.js").DiagnosticReport = { checked: 0, skipped: [], issues: [] };
  diagnoseError: Error | null = null;
  async diagnose(cwd: string, paths: string[]) {
    if (this.diagnoseError) {
      const error = this.diagnoseError;
      this.diagnoseError = null;
      throw error;
    }
    this.diagnoses.push({ cwd, paths });
    return this.diagnoseResult;
  }
  shares: { title: string; project: string; messages: { role: string; text: string }[] }[] = [];
  shareError: Error | null = null;
  async createShare(input: { title: string; project: string; messages: { role: string; text: string }[] }) {
    if (this.shareError) {
      const error = this.shareError;
      this.shareError = null;
      throw error;
    }
    this.shares.push(input);
    return { id: "demo", url: "http://127.0.0.1:3127/share/demo" };
  }
  exports: { sessionId: string; markdown: string }[] = [];
  exportError: Error | null = null;
  async exportThread(sessionId: string, markdown: string) {
    if (this.exportError) {
      const error = this.exportError;
      this.exportError = null;
      throw error;
    }
    this.exports.push({ sessionId, markdown });
    return { path: "musecodeicon-thread-probe.md" };
  }
  worktrees: import("../src/types.js").WorktreeView[] = [
    { path: "/repo", branch: "main", bare: false, detached: false, locked: false, lockReason: null, prunable: null, head: "a" },
  ];
  worktreeError: Error | null = null;
  worktreeCalls: string[] = [];
  async listWorktrees() {
    if (this.worktreeError) {
      const error = this.worktreeError;
      this.worktreeError = null;
      throw error;
    }
    return [...this.worktrees];
  }
  async addWorktree(cwd: string, branch: string) {
    this.worktreeCalls.push(`add:${cwd}:${branch}`);
    if (this.worktreeError) {
      const error = this.worktreeError;
      this.worktreeError = null;
      throw error;
    }
    return { path: `${cwd}/.worktrees/x`, branch, created: true };
  }
  async removeWorktree(cwd: string, path: string, force?: boolean) {
    this.worktreeCalls.push(`remove:${cwd}:${path}:${force === true}`);
    if (this.worktreeError) {
      const error = this.worktreeError;
      this.worktreeError = null;
      throw error;
    }
  }
  async pruneWorktrees(cwd: string) {
    this.worktreeCalls.push(`prune:${cwd}`);
    if (this.worktreeError) {
      const error = this.worktreeError;
      this.worktreeError = null;
      throw error;
    }
  }
  fileUrl(cwd: string, path: string) {
    return `/raw?${cwd}&${path}`;
  }
  subscribe(handler: EventHandler) {
    this.handler = handler;
    return () => {
      this.handler = null;
    };
  }
}

function platform(hash = ""): Platform & { hash: string } {
  const state = {
    hash,
    loadPrefs: () => null,
    savePrefs: () => {},
    readHash: () => state.hash,
    writeHash: (next: string) => {
      state.hash = next;
    },
    onHashChange: () => () => {},
    now: () => Date.now(),
    schedule: (fn: () => void) => setTimeout(fn, 0),
    cancel: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    // Nothing is watching a test, which is also what lets one exercise what gets announced.
    focused: () => false,
  };
  return state;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 15));

// Drains pending microtasks without ever crossing a real timer tick. The fake platform's `schedule`
// collapses every real delay to 0ms, toast auto-dismiss included, so `settle()` would let a toast this
// test wants to inspect land and expire before either check runs. This only waits long enough for a
// fire-and-forget chain (like `pushThreadModes`) to finish adding it.
async function flushMicrotasks(ticks = 20): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
  }
}

async function started(client: FakeClient, hash = "#/t/s1") {
  const controller = new MuseCodeIconController(client, platform(hash));
  const stop = controller.start();
  await settle();
  await settle();
  return { controller, stop };
}

describe("MuseCodeIconController", () => {
  it("boots, lists threads and opens the one in the URL", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const state = controller.store.get();
    assert.equal(state.boot, "ready");
    assert.deepEqual(state.route, { kind: "thread", sessionId: "s1" });
    assert.equal(state.threads["s1"]?.load, "ready");
    assert.equal(buildTurns(state.threads["s1"]!.fold).length, 3);
    stop();
  });

  it("warms the last project's host after boot, so the first touch is instant", async () => {
    const client = new FakeClient();
    const warmed: (string | null)[] = [];
    client.discover = async (cwd?: string) => {
      warmed.push(cwd ?? null);
    };
    const shell = platform("#/");
    shell.loadPrefs = () => ({ lastProject: "/work/app" });
    const controller = new MuseCodeIconController(client, shell);
    const stop = controller.start();
    await settle();
    await settle();
    assert.ok(warmed.includes("/work/app"), `warmed: ${JSON.stringify(warmed)}`);
    stop();
  });

  it("paints a cached snapshot, then merges an up-to-date sync", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ cached: true, headCursor: "cur-1", msp: null });
    client.syncResult = {
      status: "upToDate",
      activeTurnId: "t1",
      pending: {
        approvals: [{ approvalId: "a1", sessionId: "s1", availableChoices: [], currentRequirementId: null, subject: {} } as never],
        userInputs: [],
      },
    };
    const { controller, stop } = await started(client);
    assert.deepEqual(client.syncCalls, ["cur-1"]);
    const thread = controller.store.get().threads["s1"];
    assert.equal(thread?.load, "ready");
    assert.equal(thread?.fold.activeTurnId, "t1");
    assert.ok(thread?.fold.approvals["a1"], "synced requests land in the painted fold");
    stop();
  });

  it("replaces the snapshot when a sync resets", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ cached: true, headCursor: "cur-1", msp: null });
    client.syncResult = { status: "reset", load: load({ events: [] }) };
    const { controller, stop } = await started(client);
    assert.deepEqual(client.syncCalls, ["cur-1"]);
    assert.equal(buildTurns(controller.store.get().threads["s1"]!.fold).length, 0);
    stop();
  });

  it("marks syncing while a cached snapshot converges, then clears it", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.transcript = async () => load({ cached: true, headCursor: "cur-1", msp: null });
    let resolveSync!: (value: import("../src/types.js").TranscriptSync) => void;
    client.syncTranscript = () => new Promise((resolve) => (resolveSync = resolve));
    const loading = controller.loadThread("s1");
    await settle();
    assert.equal(controller.store.get().threads["s1"]?.load, "ready");
    assert.equal(controller.store.get().threads["s1"]?.syncing, true);
    resolveSync({ status: "upToDate", activeTurnId: null, pending: { approvals: [], userInputs: [] } });
    await loading;
    await settle();
    assert.equal(controller.store.get().threads["s1"]?.syncing, false);
    stop();
  });

  it("clears syncing when the sync fails and keeps the snapshot", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.transcript = async () => load({ cached: true, headCursor: "cur-1", msp: null });
    client.syncTranscript = async () => {
      throw new Error("sync away");
    };
    await controller.loadThread("s1");
    await settle();
    const thread = controller.store.get().threads["s1"];
    assert.equal(thread?.syncing, false);
    assert.ok(thread!.fold.order.length > 0, "the painted snapshot stands");
    stop();
  });

  it("lands home on a hash it cannot decode", async () => {
    assert.deepEqual(hashToRoute("#/t/%E0%A4%A"), { kind: "home" });
    assert.deepEqual(hashToRoute("#/new/%E0%A4%A"), { kind: "home" });
    assert.deepEqual(hashToRoute("#/t/s1"), { kind: "thread", sessionId: "s1" });
    assert.deepEqual(hashToRoute("#/new/%2Fwork%2Fapp"), { kind: "new", cwd: "/work/app" });
    const client = new FakeClient();
    const { controller, stop } = await started(client, "#/t/%E0%A4%A");
    assert.deepEqual(controller.store.get().route, { kind: "home" });
    assert.equal(controller.store.get().boot, "ready");
    stop();
  });

  it("lets a failed refresh reject instead of reporting success", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.listProjects = async () => {
      throw new Error("daemon away");
    };
    await assert.rejects(controller.refresh(), /daemon away/);
    await controller.discoverAll();
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not refresh threads from Muse");
    stop();
  });

  it("warms the newest unopened threads after boot", async () => {
    const client = new FakeClient();
    const at = (day: string) => `2026-09-${day}T00:00:00.000Z`;
    client.listSessions = async () => [
      { ...SESSION, sessionId: "s1", activityAt: at("11") },
      { ...SESSION, sessionId: "s2", title: "Newest", activityAt: at("14") },
      { ...SESSION, sessionId: "s3", title: "Middle", activityAt: at("12") },
      { ...SESSION, sessionId: "s4", title: "Old", archived: true, activityAt: at("15") },
      { ...SESSION, sessionId: "s5", title: "Settled", settled: true, activityAt: at("16") },
    ];
    const { controller, stop } = await started(client);
    await settle();
    await settle();
    await settle();
    const state = controller.store.get();
    assert.equal(state.threads["s1"]?.load, "ready", "the open thread loads on its own");
    assert.equal(state.threads["s2"]?.load, "ready", "newest first");
    assert.equal(state.threads["s3"]?.load, "ready");
    assert.equal(state.threads["s4"], undefined, "archived stays cold");
    assert.equal(state.threads["s5"], undefined, "settled stays cold");
    stop();
  });

  it("caps the warmup at four with pinned threads first", async () => {
    const client = new FakeClient();
    const at = (day: string) => `2026-09-${day}T00:00:00.000Z`;
    client.listSessions = async () => [
      { ...SESSION, sessionId: "s1", activityAt: at("11") },
      { ...SESSION, sessionId: "s2", activityAt: at("10") },
      { ...SESSION, sessionId: "s3", activityAt: at("12") },
      { ...SESSION, sessionId: "s4", activityAt: at("13") },
      { ...SESSION, sessionId: "s5", activityAt: at("14") },
      { ...SESSION, sessionId: "s6", activityAt: at("15") },
      { ...SESSION, sessionId: "s7", pinned: true, activityAt: at("09") },
    ];
    let loads = 0;
    const base = client.transcript;
    client.transcript = async () => {
      loads += 1;
      return base();
    };
    const { controller, stop } = await started(client);
    await settle();
    await settle();
    await settle();
    await settle();
    const state = controller.store.get();
    assert.equal(loads, 5, "the open thread plus four warmed");
    assert.equal(state.threads["s7"]?.load, "ready", "pinned jumps the queue");
    assert.equal(state.threads["s6"]?.load, "ready");
    assert.equal(state.threads["s2"], undefined, "the oldest stays cold past the cap");
    stop();
  });

  it("loads the thread-title switch at boot and flips it with rollback", async () => {
    const client = new FakeClient();
    client.titleSettings = { enabled: false, modelId: "m1" };
    const { controller, stop } = await started(client);
    assert.deepEqual(controller.store.get().titleSettings, { enabled: false, modelId: "m1" });

    await controller.setTitleEnabled(true);
    assert.deepEqual(controller.store.get().titleSettings, { enabled: true, modelId: "m1" });

    await controller.setTitleModel(null);
    assert.deepEqual(controller.store.get().titleSettings, { enabled: true, modelId: null });

    client.titleError = new Error("daemon away");
    await controller.setTitleEnabled(false);
    assert.deepEqual(controller.store.get().titleSettings, { enabled: true, modelId: null }, "a failed flip rolls back");
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Could not change thread titles/);
    stop();
  });

  it("loads the sandbox switch at boot and flips it with rollback", async () => {
    const client = new FakeClient();
    client.sandboxSettings = { disabled: true };
    const { controller, stop } = await started(client);
    assert.deepEqual(controller.store.get().sandboxSettings, { disabled: true });

    await controller.setSandboxDisabled(false);
    assert.deepEqual(controller.store.get().sandboxSettings, { disabled: false });

    client.sandboxError = new Error("daemon away");
    await controller.setSandboxDisabled(true);
    assert.deepEqual(controller.store.get().sandboxSettings, { disabled: false }, "a failed flip rolls back");
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Could not change the sandbox setting/);
    stop();
  });

  it("sends rapid sandbox flips to the server in order", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    try {
      let release!: () => void;
      client.sandboxGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const first = controller.setSandboxDisabled(true);
      const second = controller.setSandboxDisabled(false);
      try {
        await new Promise((r) => setTimeout(r, 0));
        assert.deepEqual(client.sandboxCalls, [true], "the second PATCH waits for the first");
      } finally {
        release();
      }
      await Promise.all([first, second]);
      assert.deepEqual(client.sandboxCalls, [true, false]);
      assert.deepEqual(client.sandboxSettings, { disabled: false }, "the server ends at the latest flip");
      assert.deepEqual(controller.store.get().sandboxSettings, { disabled: false });
    } finally {
      stop();
    }
  });

  it("loads the catch-up switch at boot, off unless the server says otherwise, and flips it with rollback", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.deepEqual(controller.store.get().feedSettings, { catchUp: false });

    let release!: () => void;
    client.feedGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const flip = controller.setCatchUp(true);
    assert.deepEqual(controller.store.get().feedSettings, { catchUp: true }, "the switch moves before the server answers");
    client.feedGate = null;
    release();
    await flip;
    assert.deepEqual(client.feedCalls, [true]);
    assert.deepEqual(controller.store.get().feedSettings, { catchUp: true });

    client.feedError = new Error("daemon away");
    await controller.setCatchUp(false);
    assert.deepEqual(controller.store.get().feedSettings, { catchUp: true }, "a failed flip rolls back");
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Could not change the live updates setting/);
    stop();
  });

  it("loads a catch-up switch the server already has on", async () => {
    const client = new FakeClient();
    client.feedSettings = { catchUp: true };
    const { controller, stop } = await started(client);
    assert.deepEqual(controller.store.get().feedSettings, { catchUp: true });
    stop();
  });

  it("sends rapid catch-up flips to the server in order", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    try {
      let release!: () => void;
      client.feedGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const first = controller.setCatchUp(true);
      const second = controller.setCatchUp(false);
      try {
        await new Promise((r) => setTimeout(r, 0));
        assert.deepEqual(client.feedCalls, [true], "the second PATCH waits for the first");
      } finally {
        release();
      }
      await Promise.all([first, second]);
      assert.deepEqual(client.feedCalls, [true, false]);
      assert.deepEqual(client.feedSettings, { catchUp: false }, "the server ends at the latest flip");
      assert.deepEqual(controller.store.get().feedSettings, { catchUp: false });
    } finally {
      stop();
    }
  });

  it("rolls the catch-up switch back to what the server has when two overlapping flips both fail", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    try {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      client.setFeedSettings = async (patch) => {
        client.feedCalls.push(patch.catchUp);
        await gate;
        throw new Error("daemon away");
      };
      const first = controller.setCatchUp(true);
      // Clicked again before the first has failed: what the switch shows by now is only a guess.
      const second = controller.setCatchUp(false);
      release();
      await Promise.all([first, second]);
      assert.deepEqual(client.feedCalls, [true, false]);
      assert.deepEqual(client.feedSettings, { catchUp: false }, "the server took neither");
      assert.deepEqual(controller.store.get().feedSettings, { catchUp: false }, "so the switch shows what it has, not the first flip's guess");
    } finally {
      stop();
    }
  });

  it("clears the host error and toasts when hosts restart for the sandbox switch", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.handler?.({ type: "host", key: "k", state: "failed", message: "boom" });
    assert.equal(controller.store.get().hostError, "boom");
    client.handler?.({ type: "host", key: "k", state: "restarted", message: "The Muse host restarted." });
    assert.equal(controller.store.get().hostError, null);
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Muse hosts restarted/);
    stop();
  });

  it("discards a stale title switch that resolves after a newer one", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    let release!: () => void;
    client.titleGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = controller.setTitleEnabled(false);
    client.titleGate = null;
    await controller.setTitleEnabled(true);
    release();
    await first;
    assert.deepEqual(controller.store.get().titleSettings, { enabled: true, modelId: null });
    stop();
  });

  it("sends title flips in order, never overlapping", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    let release!: () => void;
    client.titleGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: unknown[] = [];
    const real = client.setTitleSettings.bind(client);
    client.setTitleSettings = (async (patch: { enabled?: boolean; modelId?: string | null }) => {
      calls.push({ ...patch });
      return real(patch);
    }) as typeof client.setTitleSettings;
    const first = controller.setTitleEnabled(false);
    const second = controller.setTitleModel("m1");
    await settle();
    await settle();
    assert.equal(calls.length, 1, "the second PATCH waits for the first");
    release();
    await first;
    await second;
    assert.deepEqual(calls, [{ enabled: false }, { modelId: "m1" }]);
    stop();
  });

  it("loads the YOLO switch at boot and flips it with rollback", async () => {
    const client = new FakeClient();
    client.yoloSettings = { enabled: true };
    const { controller, stop } = await started(client);
    assert.deepEqual(controller.store.get().yoloSettings, { enabled: true });
    assert.equal(controller.store.get().threads["s1"]?.fold.meta.approvalMode, "allowAll", "boot under YOLO joins the open thread");
    assert.ok(
      client.approvalModes.some((p) => p.sessionId === "s1" && p.mode === "allowAll"),
      "the join is pushed to Muse",
    );

    await controller.setYoloEnabled(false);
    assert.deepEqual(controller.store.get().yoloSettings, { enabled: false });

    client.yoloError = new Error("daemon away");
    await controller.setYoloEnabled(true);
    assert.deepEqual(controller.store.get().yoloSettings, { enabled: false }, "a failed flip rolls back");
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Could not change the YOLO setting/);
    stop();
  });

  it("sends rapid YOLO flips to the server in order", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    try {
      let release!: () => void;
      client.yoloGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const first = controller.setYoloEnabled(true);
      const second = controller.setYoloEnabled(false);
      try {
        await new Promise((r) => setTimeout(r, 0));
        assert.deepEqual(client.yoloCalls, [true], "the second PATCH waits for the first");
      } finally {
        release();
      }
      await Promise.all([first, second]);
      assert.deepEqual(client.yoloCalls, [true, false]);
      assert.deepEqual(client.yoloSettings, { enabled: false }, "the server ends at the latest flip");
      assert.deepEqual(controller.store.get().yoloSettings, { enabled: false });
    } finally {
      stop();
    }
  });

  it("moves open threads to full access on YOLO and restores them after", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.setMode("denyUnmatched");
    controller.setPrefs({ defaultMode: "promptUnmatched" });
    assert.equal(controller.store.get().threads["s1"]?.fold.meta.approvalMode, "denyUnmatched");

    await controller.setYoloEnabled(true);
    const on = controller.store.get();
    assert.equal(on.prefs.defaultMode, "allowAll");
    assert.equal(on.threads["s1"]?.fold.meta.approvalMode, "allowAll");
    assert.deepEqual(client.approvalModes.at(-1), { sessionId: "s1", mode: "allowAll" });
    assert.equal(controller.bypassArmed("s1"), true);

    await controller.setYoloEnabled(false);
    const off = controller.store.get();
    assert.equal(off.prefs.defaultMode, "promptUnmatched", "the default from before arming comes back");
    assert.equal(off.threads["s1"]?.fold.meta.approvalMode, "denyUnmatched", "and so does the thread's own mode");
    assert.deepEqual(client.approvalModes.at(-1), { sessionId: "s1", mode: "denyUnmatched" });
    assert.equal(controller.bypassArmed("s1"), false);
    stop();
  });

  it("ignores a YOLO flip to the value it already has", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.setMode("denyUnmatched");

    await controller.setYoloEnabled(false);
    assert.deepEqual(client.yoloCalls, [], "no PATCH leaves for a no-op flip");
    assert.equal(controller.store.get().prefs.defaultMode, "denyUnmatched");
    assert.equal(controller.store.get().threads["s1"]?.fold.meta.approvalMode, "denyUnmatched");

    await controller.setYoloEnabled(true);
    await controller.setYoloEnabled(true);
    assert.deepEqual(client.yoloCalls, [true], "the double-click enable PATCHes once");
    stop();
  });

  it("refuses permission changes while YOLO is on", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.setYoloEnabled(true);
    const pushes = client.approvalModes.length;

    await controller.setMode("onRequest");
    assert.equal(controller.store.get().threads["s1"]?.fold.meta.approvalMode, "allowAll");
    assert.equal(client.approvalModes.length, pushes, "no mode push leaves while YOLO owns the modes");
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /YOLO is on/);
    stop();
  });

  it("refuses to change the sandbox switch while YOLO is on, with a toast", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.setYoloEnabled(true);

    await controller.setSandboxDisabled(false);
    assert.deepEqual(client.sandboxCalls, [], "no PATCH leaves while YOLO owns the sandbox posture");
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /YOLO mode is on/);
    stop();
  });

  it("joins a thread opened under YOLO to full access", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client, "#/");
    await controller.setYoloEnabled(true);
    await controller.loadThread("s1");
    assert.equal(controller.store.get().threads["s1"]?.fold.meta.approvalMode, "allowAll");
    assert.deepEqual(client.approvalModes.at(-1), { sessionId: "s1", mode: "allowAll" });
    stop();
  });

  it("stays silent about approvals a bypass answers on its own", async () => {
    const client = new FakeClient();
    const shown: string[] = [];
    const { controller, stop } = await started(client);
    controller.attachNotifier({
      permission: async () => "granted",
      request: async () => "granted",
      show: async (note) => {
        shown.push(note.tag);
      },
    });
    controller.setPrefs({ notifications: true });
    await controller.setYoloEnabled(true);
    client.handler?.({
      type: "session-status",
      sessionId: "s1",
      live: {
        activeTurnId: null,
        turnStartedAt: null,
        pendingApprovals: 1,
        pendingInputs: 0,
        lastTerminal: null,
        lastError: null,
      } as never,
    });
    await settle();
    assert.deepEqual(shown, [], "an armed thread answers, so nobody is needed");
    stop();
  });

  it("clears the host error and toasts when hosts restart for the YOLO switch", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.handler?.({ type: "host", key: "k", state: "failed", message: "boom" });
    assert.equal(controller.store.get().hostError, "boom");
    client.handler?.({ type: "host", key: "k", state: "restarted", message: "The Muse host restarted." });
    assert.equal(controller.store.get().hostError, null);
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Muse hosts restarted/);
    stop();
  });

  it("waits for the YOLO patch to land before pushing any thread's approval mode", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    let release!: () => void;
    client.yoloGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const flip = controller.setYoloEnabled(true);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(client.approvalModes.length, 0, "no mode push leaves before the PATCH resolves");
    assert.equal(controller.store.get().threads["s1"]?.fold.meta.approvalMode, "onRequest", "the thread's own mode is untouched until then");
    release();
    await flip;
    assert.deepEqual(client.approvalModes.at(-1), { sessionId: "s1", mode: "allowAll" });
    stop();
  });

  it("pushes no approval mode when the YOLO patch itself fails", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.setMode("denyUnmatched");
    const pushes = client.approvalModes.length;
    client.yoloError = new Error("daemon away");
    await controller.setYoloEnabled(true);
    assert.deepEqual(controller.store.get().yoloSettings, { enabled: false });
    assert.equal(controller.store.get().threads["s1"]?.fold.meta.approvalMode, "denyUnmatched", "the thread's mode never moved");
    assert.equal(client.approvalModes.length, pushes, "no mode push leaves for a flip that never landed");
    stop();
  });

  it("clears the pre-YOLO snapshot when the PATCH fails, so a later enable captures a fresh one", async () => {
    const client = new FakeClient();
    let saved: unknown = null;
    const shared: Platform & { hash: string } = {
      hash: "#/t/s1",
      loadPrefs: () => null,
      savePrefs: (prefs) => {
        saved = prefs;
      },
      readHash: () => shared.hash,
      writeHash: (next) => {
        shared.hash = next;
      },
      onHashChange: () => () => {},
      now: () => Date.now(),
      schedule: (fn: () => void) => setTimeout(fn, 0),
      cancel: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      focused: () => false,
    };

    const controller = new MuseCodeIconController(client, shared);
    const stop = controller.start();
    await settle();
    await settle();

    await controller.setMode("denyUnmatched");
    client.yoloError = new Error("daemon away");
    await controller.setYoloEnabled(true);
    await settle();
    assert.deepEqual(controller.store.get().yoloSettings, { enabled: false });
    assert.equal(
      (saved as { preYolo: unknown } | null)?.preYolo ?? null,
      null,
      "the failed enable's snapshot never sticks around in prefs",
    );

    // A different mode than the failed attempt saw, so a stale snapshot from that attempt would
    // be caught by this asserting the wrong value instead of passing by coincidence.
    await controller.setMode("promptUnmatched");
    await controller.setYoloEnabled(true);
    await settle();
    assert.deepEqual(controller.store.get().yoloSettings, { enabled: true });
    assert.equal(
      (saved as { preYolo: { defaultMode: string } | null } | null)?.preYolo?.defaultMode,
      "promptUnmatched",
      "a following successful enable captures a fresh snapshot",
    );

    stop();
  });

  it("starts new threads at full access under YOLO, even when the local default was never touched", async () => {
    const client = new FakeClient();
    // Boot converges the open thread through convergeThread, not applyYoloApprovals, so the default
    // mode itself is left exactly as it starts: the case a new thread must not trust.
    client.yoloSettings = { enabled: true };
    const { controller, stop } = await started(client, "");
    assert.equal(controller.store.get().prefs.defaultMode, "onRequest");
    controller.newThread();
    await controller.send("hello");
    assert.equal(client.startCalls.at(-1)?.approvalMode, "allowAll");
    assert.equal(controller.store.get().threads[SESSION.sessionId]?.fold.meta.approvalMode, "allowAll");
    stop();
  });

  it("reloads YOLO and sandbox settings after hosts restart, and restores this client when YOLO went off elsewhere", async () => {
    const client = new FakeClient();
    client.yoloSettings = { enabled: true };
    const { controller, stop } = await started(client);
    assert.equal(controller.store.get().threads["s1"]?.fold.meta.approvalMode, "allowAll", "boot under YOLO joins the open thread");

    // Another client turned YOLO off and the sandbox on; this one never called setYoloEnabled itself,
    // so a restart is the only way it learns either happened.
    client.yoloSettings = { enabled: false };
    client.sandboxSettings = { disabled: true };
    client.handler?.({ type: "host", key: "k", state: "restarted", message: "The Muse host restarted." });
    await settle();

    assert.deepEqual(controller.store.get().yoloSettings, { enabled: false });
    assert.deepEqual(controller.store.get().sandboxSettings, { disabled: true });
    assert.equal(
      controller.store.get().threads["s1"]?.fold.meta.approvalMode,
      "onRequest",
      "this client stops auto approving too, with no local snapshot to restore from",
    );
    stop();
  });

  it("keeps its pre-YOLO snapshot across a reload, so switching YOLO off afterwards still restores the real modes", async () => {
    const client = new FakeClient();
    let saved: unknown = null;
    const shared: Platform & { hash: string } = {
      hash: "#/t/s1",
      loadPrefs: () => saved,
      savePrefs: (prefs) => {
        saved = prefs;
      },
      readHash: () => shared.hash,
      writeHash: (next) => {
        shared.hash = next;
      },
      onHashChange: () => () => {},
      now: () => Date.now(),
      schedule: (fn: () => void) => setTimeout(fn, 0),
      cancel: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      focused: () => false,
    };

    const first = new MuseCodeIconController(client, shared);
    const stopFirst = first.start();
    await settle();
    await settle();
    await first.setMode("denyUnmatched");
    await first.setYoloEnabled(true);
    await settle();
    stopFirst();

    const second = new MuseCodeIconController(client, shared);
    const stopSecond = second.start();
    await settle();
    await settle();
    await second.setYoloEnabled(false);
    assert.equal(second.store.get().prefs.defaultMode, "denyUnmatched", "the real default survives the reload");
    assert.equal(second.store.get().threads["s1"]?.fold.meta.approvalMode, "denyUnmatched", "and so does the thread's own mode");
    stopSecond();
  });

  it("keeps the failed-thread toast singular for exactly one thread", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.setYoloEnabled(true);
    client.approvalModeFailFor = new Set(["s1"]);
    await controller.setYoloEnabled(false);
    // The mode push is fire-and-forget from setYoloEnabled's own promise, so the toast it ends in
    // lands a tick later than the flip itself.
    await flushMicrotasks();
    assert.match(controller.store.get().toasts.at(-1)?.detail ?? "", /^1 thread kept full access\.$/);
    stop();
  });

  it("pluralizes the failed-thread toast for more than one thread", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.loadThread("s2");
    await controller.setYoloEnabled(true);
    client.approvalModeFailFor = new Set(["s1", "s2"]);
    await controller.setYoloEnabled(false);
    await flushMicrotasks();
    assert.match(controller.store.get().toasts.at(-1)?.detail ?? "", /^2 threads kept full access\.$/);
    stop();
  });

  it("refuses /permissions full while YOLO is on, without opening the confirm dialog", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.setYoloEnabled(true);
    await controller.send("/permissions full");
    assert.equal(controller.store.get().picker, null, "the confirm dialog never opens");
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /YOLO is on/);
    stop();
  });

  it("still announces a rule-only approval even while a bypass is armed", async () => {
    const client = new FakeClient();
    const shown: string[] = [];
    const { controller, stop } = await started(client);
    controller.attachNotifier({
      permission: async () => "granted",
      request: async () => "granted",
      show: async (note) => {
        shown.push(note.tag);
      },
    });
    controller.setPrefs({ notifications: true });
    await controller.setYoloEnabled(true);
    // A rule-only choice gives autoAllow nothing to click, so it stays pending for the user.
    client.handler?.({
      type: "msp",
      sessionId: "s1",
      method: "approval/requested",
      params: {
        approvalId: "a1",
        sessionId: "s1",
        availableChoices: [{ choiceId: "c1", label: "Always allow", decision: "approved", scope: "rule", rulePreview: "echo *" }],
        subject: { kind: "shell" },
      },
      at: 1,
    });
    await settle();
    client.handler?.({
      type: "session-status",
      sessionId: "s1",
      live: {
        activeTurnId: null,
        turnStartedAt: null,
        pendingApprovals: 1,
        pendingInputs: 0,
        lastTerminal: null,
        lastError: null,
      } as never,
    });
    await settle();
    assert.deepEqual(shown, ["approval:s1"], "a rule-only approval still needs the user, even armed");
    stop();
  });

  it("keeps stream events that arrive while a thread is still loading", async () => {
    const client = new FakeClient();
    let resolve: (value: TranscriptLoad) => void = () => {};
    client.transcript = () => new Promise((r) => (resolve = r));
    const { controller, stop } = await started(client);
    client.handler?.({ type: "msp", sessionId: "s1", method: "turn/started", params: { sessionId: "s1", turnId: "live-1" }, at: 1 });
    resolve(load());
    await settle();
    assert.equal(controller.store.get().threads["s1"]?.fold.activeTurnId, "live-1");
    stop();
  });

  it("coalesces overlapping thread loads instead of losing buffered events", async () => {
    // A second load while one is in flight used to orphan the first load's buffer: every event
    // that streamed into it was dropped, and the thread never showed them (#32).
    const client = new FakeClient();
    let loads = 0;
    let resolve!: (value: TranscriptLoad) => void;
    client.transcript = () => {
      loads += 1;
      return new Promise<TranscriptLoad>((r) => (resolve = r));
    };
    const { controller, stop } = await started(client);
    client.handler?.({ type: "msp", sessionId: "s1", method: "turn/started", params: { sessionId: "s1", turnId: "live-1" }, at: 1 });
    const second = controller.loadThread("s1");
    client.handler?.({
      type: "msp",
      sessionId: "s1",
      method: "item/started",
      params: { sessionId: "s1", item: { itemId: "i1", kind: "agentMessage", status: "inProgress", revision: 1 } },
      at: 2,
    });
    resolve(load());
    await settle();
    await settle();
    await second;
    assert.equal(loads, 1, "overlapping loads share one transcript read");
    const fold = controller.store.get().threads["s1"]?.fold;
    assert.equal(fold?.activeTurnId, "live-1", "events buffered before the overlap still land");
    assert.ok(fold?.items.get("i1"), "events buffered during the overlap still land");
    stop();
  });

  it("echoes a sent prompt, marks the turn running, then drops the echo", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.send("Add a README section"), true);
    let fold = controller.store.get().threads["s1"]!.fold;
    assert.equal(fold.activeTurnId, "t9");
    assert.equal(fold.echoes[0]?.turnId, "t9");
    client.handler?.({
      type: "msp",
      sessionId: "s1",
      method: "item/completed",
      params: { sessionId: "s1", item: { itemId: "u9", kind: "userMessage", status: "completed", revision: 1, turnId: "t9", text: "Add a README section" } },
      at: 2,
    });
    await settle();
    fold = controller.store.get().threads["s1"]!.fold;
    assert.equal(fold.echoes.length, 0);
    stop();
  });

  it("shows a prompt once when it is acknowledged while its thread reloads (#55)", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    let ack!: (value: { turnId: string | null; disposition: string | null }) => void;
    client.sendResult = () => new Promise((resolve) => (ack = resolve));
    const sending = controller.send("Add a README section");
    await settle();
    assert.equal(controller.store.get().threads["s1"]!.fold.echoes.length, 1);

    // The reload starts while the prompt is still unacknowledged, and history already holds it when it lands.
    let resolveLoad!: (value: TranscriptLoad) => void;
    client.transcript = () => new Promise((resolve) => (resolveLoad = resolve));
    const reloading = controller.loadThread("s1");
    await settle();
    ack({ turnId: "t9", disposition: "started" });
    await sending;
    resolveLoad(
      load({
        msp: { status: "running", activeTurnId: "t9", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 4 },
        events: [
          ...historyEvents,
          { at: 2, method: "turn/started", params: { sessionId: "s1", turnId: "t9" } },
          {
            at: 3,
            method: "item/completed",
            params: { sessionId: "s1", item: { itemId: "u9", kind: "userMessage", status: "completed", revision: 1, turnId: "t9", text: "Add a README section" } },
          },
        ],
      }),
    );
    await reloading;
    await settle();
    const fold = controller.store.get().threads["s1"]!.fold;
    assert.equal(fold.items.get("u9")?.text, "Add a README section");
    assert.equal(fold.echoes.length, 0, "the history holds the prompt, so its local copy is gone");
    stop();
  });

  it("shows a prompt once when history misses it and the live stream brings it during the reload (#55)", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    let ack!: (value: { turnId: string | null; disposition: string | null }) => void;
    client.sendResult = () => new Promise((resolve) => (ack = resolve));
    const sending = controller.send("Add a README section");
    await settle();

    // History is read before Muse records the prompt; the prompt itself streams in while the load is out.
    let resolveLoad!: (value: TranscriptLoad) => void;
    client.transcript = () => new Promise((resolve) => (resolveLoad = resolve));
    const reloading = controller.loadThread("s1");
    await settle();
    ack({ turnId: "t9", disposition: "started" });
    await sending;
    client.handler?.({ type: "msp", sessionId: "s1", method: "turn/started", params: { sessionId: "s1", turnId: "t9" }, at: 2 });
    client.handler?.({
      type: "msp",
      sessionId: "s1",
      method: "item/completed",
      params: { sessionId: "s1", item: { itemId: "u9", kind: "userMessage", status: "completed", revision: 1, turnId: "t9", text: "Add a README section" } },
      at: 3,
    });
    resolveLoad(load({ msp: { status: "running", activeTurnId: "t9", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 4 } }));
    await reloading;
    await settle();
    const fold = controller.store.get().threads["s1"]!.fold;
    assert.equal(fold.items.get("u9")?.text, "Add a README section");
    assert.equal(fold.echoes.length, 0, "the streamed prompt replaces its local copy");
    stop();
  });

  it("queues follow-ups while a turn runs and steers on request", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    client.sendResult = async () => ({ turnId: "t2", disposition: "queued" });
    const { controller, stop } = await started(client);
    await controller.send("next thing");
    assert.equal(client.sent.at(-1)?.ifBusy, "queue");
    assert.equal(controller.store.get().threads["s1"]!.fold.echoes[0]?.disposition, "queued");
    client.sendResult = async () => ({ turnId: "t1", disposition: "steered" });
    await controller.send("actually use tabs", { steer: true });
    assert.equal(client.sent.at(-1)?.ifBusy, "steer");
    stop();
  });

  it("edits a queued message by re-queueing the new text", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    client.sendResult = async () => ({ turnId: "t2", disposition: "queued" });
    const { controller, stop } = await started(client);
    await controller.send("first thing");
    const echo = controller.store.get().threads["s1"]!.fold.echoes[0]!;
    assert.equal(echo.disposition, "queued");
    client.sendResult = async () => ({ turnId: "t3", disposition: "queued" });
    assert.equal(await controller.editQueuedMessage("s1", echo, "first thing, better"), true);
    assert.deepEqual(client.unqueued, [{ sessionId: "s1", turnId: "t2" }]);
    assert.equal(client.sent.at(-1)?.ifBusy, "queue");
    assert.equal(client.sent.at(-1)?.displayText, "first thing, better");
    const echoes = controller.store.get().threads["s1"]!.fold.echoes;
    assert.equal(echoes.length, 1);
    assert.equal(echoes[0]?.text, "first thing, better");
    assert.equal(echoes[0]?.turnId, "t3");
    stop();
  });

  it("leaves a queued message alone when the edit changes nothing or it already started", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    client.sendResult = async () => ({ turnId: "t2", disposition: "queued" });
    const { controller, stop } = await started(client);
    await controller.send("first thing");
    const echo = controller.store.get().threads["s1"]!.fold.echoes[0]!;
    assert.equal(await controller.editQueuedMessage("s1", echo, "first thing"), false);
    assert.equal(await controller.editQueuedMessage("s1", echo, "   "), false);
    assert.deepEqual(client.unqueued, []);
    assert.equal(client.sent.length, 1);
    client.unqueueError = new Error("turn started");
    assert.equal(await controller.editQueuedMessage("s1", echo, "changed"), false);
    assert.equal(client.sent.length, 1, "no re-send after a failed take");
    assert.equal(controller.store.get().toasts.at(-1)?.title, "That message already started");
    stop();
  });

  it("sends a queued message now, steered when running and started when idle", async () => {
    const running = new FakeClient();
    running.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    running.sendResult = async () => ({ turnId: "t2", disposition: "queued" });
    const startedRunning = await started(running);
    await startedRunning.controller.send("later thing");
    const echo = startedRunning.controller.store.get().threads["s1"]!.fold.echoes[0]!;
    running.sendResult = async () => ({ turnId: "t1", disposition: "steered" });
    assert.equal(await startedRunning.controller.sendQueuedNow("s1", echo), true);
    assert.deepEqual(running.unqueued, [{ sessionId: "s1", turnId: "t2" }]);
    assert.equal(running.sent.at(-1)?.ifBusy, "steer");
    startedRunning.stop();

    const idle = new FakeClient();
    idle.sendResult = async () => ({ turnId: "t9", disposition: "queued" });
    const startedIdle = await started(idle);
    await startedIdle.controller.send("solo thing", { queue: true });
    const queued = startedIdle.controller.store.get().threads["s1"]!.fold.echoes[0]!;
    assert.equal(await startedIdle.controller.sendQueuedNow("s1", queued), true);
    assert.equal(idle.sent.at(-1)?.ifBusy, undefined);
    startedIdle.stop();
  });

  it("fires batches in order, queuing behind whatever runs", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    client.sendResult = async () => ({ turnId: "t2", disposition: "queued" });
    const { controller, stop } = await started(client);
    assert.equal(await controller.sendBatch("s1", ["  first ", "", "second"]), true);
    assert.deepEqual(
      client.sent.map((s) => [s.displayText ?? s.text, s.ifBusy]),
      [
        ["first", "queue"],
        ["second", "queue"],
      ],
    );
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Queued 2 prompts");
    assert.equal(await controller.sendBatch("s1", ["   "]), false, "nothing to send");
    assert.equal(await controller.sendBatch("nope", ["x"]), false, "unknown thread");
    stop();

    const idle = new FakeClient();
    idle.sendResult = async () => ({ turnId: "t9", disposition: "started" });
    const startedIdle = await started(idle);
    assert.equal(await startedIdle.controller.sendBatch("s1", ["one", "two"]), true);
    assert.equal(idle.sent[0]?.ifBusy, undefined, "the first starts when idle");
    assert.equal(idle.sent[1]?.ifBusy, "queue");
    startedIdle.stop();
  });

  it("keeps a files-only queued message queued on send-now", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const echo = { localId: "local-1", text: "  ", turnId: "t9", disposition: "queued" as const, createdAt: 0 };
    assert.equal(await controller.sendQueuedNow("s1", echo), false);
    assert.deepEqual(client.unqueued, []);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Keeping that message queued");
    stop();
  });

  it("moves a queued message by re-queueing in the new order", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    let n = 1;
    client.sendResult = async () => ({ turnId: `t${(n += 1)}`, disposition: "queued" });
    const { controller, stop } = await started(client);
    await controller.send("first");
    await controller.send("second");
    await controller.send("third");
    const echoes = controller.store.get().threads["s1"]!.fold.echoes;
    assert.deepEqual(
      echoes.map((e) => e.turnId),
      ["t2", "t3", "t4"],
    );
    assert.equal(await controller.moveQueuedMessage("s1", echoes[0]!.localId, 2), true);
    assert.deepEqual(client.unqueued, [
      { sessionId: "s1", turnId: "t2" },
      { sessionId: "s1", turnId: "t3" },
      { sessionId: "s1", turnId: "t4" },
    ]);
    const resent = client.sent.slice(-3);
    assert.deepEqual(
      resent.map((s) => s.displayText ?? s.text),
      ["second", "third", "first"],
    );
    assert.deepEqual(
      resent.map((s) => s.ifBusy),
      ["queue", "queue", "queue"],
    );
    const moved = controller.store.get().threads["s1"]!.fold.echoes;
    assert.deepEqual(
      moved.map((e) => e.text),
      ["second", "third", "first"],
    );
    assert.ok(moved.every((e) => e.disposition === "queued"));
    stop();
  });

  it("starts the first message when the queue moves while idle", async () => {
    const client = new FakeClient();
    client.sendResult = async () => ({ turnId: "t9", disposition: "queued" });
    const { controller, stop } = await started(client);
    await controller.send("one", { queue: true });
    await controller.send("two", { queue: true });
    const echoes = controller.store.get().threads["s1"]!.fold.echoes;
    assert.equal(echoes.length, 2);
    assert.equal(await controller.moveQueuedMessage("s1", echoes[1]!.localId, 0), true);
    assert.equal(client.sent[2]?.ifBusy, undefined, "the first re-send starts when nothing runs");
    assert.equal(client.sent[3]?.ifBusy, "queue");
    assert.deepEqual(
      controller.store.get().threads["s1"]!.fold.echoes.map((e) => e.text),
      ["two", "one"],
    );
    stop();
  });

  it("refuses to reorder past files-only or attachment messages", async () => {
    const running = new FakeClient();
    running.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    running.sendResult = async () => ({ turnId: "t2", disposition: "queued" });
    const withFile = await started(running);
    await withFile.controller.send("plain words");
    await withFile.controller.send("", { attachments: [{ name: "notes.pdf", mediaType: "application/pdf", base64: "AAAC" }] });
    const first = withFile.controller.store.get().threads["s1"]!.fold.echoes[0]!;
    assert.equal(first.disposition, "queued");
    assert.equal(await withFile.controller.moveQueuedMessage("s1", first.localId, 1), false);
    assert.deepEqual(running.unqueued, []);
    assert.equal(running.sent.length, 2);
    assert.equal(withFile.controller.store.get().toasts.at(-1)?.title, "Cannot reorder past a files-only message");
    withFile.stop();

    const attached = new FakeClient();
    attached.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    attached.sendResult = async () => ({ turnId: "t3", disposition: "queued" });
    const withAttachments = await started(attached);
    await withAttachments.controller.send("look at this", {
      attachments: [{ name: "shot.png", mediaType: "image/png", base64: "AAAB" }],
      previews: [{ name: "shot.png", mediaType: "image/png", kind: "image", url: "blob:preview" }],
    });
    await withAttachments.controller.send("and this");
    const pic = withAttachments.controller.store.get().threads["s1"]!.fold.echoes[0]!;
    assert.equal(await withAttachments.controller.moveQueuedMessage("s1", pic.localId, 1), false);
    assert.deepEqual(attached.unqueued, []);
    assert.equal(withAttachments.controller.store.get().toasts.at(-1)?.title, "Cannot reorder past attached files");
    withAttachments.stop();
  });

  it("restores lifted messages when a turn starts mid-move", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    const acks: { turnId: string | null; disposition: string | null }[] = [
      { turnId: null, disposition: "queued" },
      { turnId: "tB", disposition: "queued" },
      { turnId: "tA2", disposition: "queued" },
    ];
    client.sendResult = async () => acks.shift() ?? { turnId: "tX", disposition: "queued" };
    const { controller, stop } = await started(client);
    await controller.send("unacked");
    await controller.send("doomed");
    const echoes = controller.store.get().threads["s1"]!.fold.echoes;
    assert.equal(echoes[0]?.turnId, null);
    client.unqueueError = new Error("turn started");
    assert.equal(await controller.moveQueuedMessage("s1", echoes[1]!.localId, 0), false);
    // The unacked message lifts locally without a server call, so the error lands on the second take.
    assert.deepEqual(client.unqueued, []);
    assert.equal(client.sent.at(-1)?.displayText ?? client.sent.at(-1)?.text, "unacked", "lifted text goes again where it was");
    assert.equal(client.sent.at(-1)?.ifBusy, "queue");
    assert.deepEqual(
      controller.store.get().threads["s1"]!.fold.echoes.map((e) => e.text),
      ["doomed", "unacked"],
    );
    assert.equal(controller.store.get().toasts.at(-1)?.title, "That message already started");
    stop();
  });

  it("leaves the queue alone for unknown ids, single items and no-op moves", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    client.sendResult = async () => ({ turnId: "t2", disposition: "queued" });
    const { controller, stop } = await started(client);
    await controller.send("first");
    await controller.send("second");
    const echoes = controller.store.get().threads["s1"]!.fold.echoes;
    assert.equal(await controller.moveQueuedMessage("s1", "local-404", 0), false);
    assert.equal(await controller.moveQueuedMessage("s1", echoes[0]!.localId, 0), true);
    assert.equal(await controller.moveQueuedMessage("s1", echoes[1]!.localId, 99), true, "an over-long index clamps to the end");
    assert.deepEqual(client.unqueued, []);
    assert.equal(client.sent.length, 2);
    assert.deepEqual(
      controller.store.get().threads["s1"]!.fold.echoes.map((e) => e.text),
      ["first", "second"],
    );
    stop();

    const solo = new FakeClient();
    solo.sendResult = async () => ({ turnId: "t9", disposition: "queued" });
    const startedSolo = await started(solo);
    await startedSolo.controller.send("solo", { queue: true });
    const one = startedSolo.controller.store.get().threads["s1"]!.fold.echoes[0]!;
    assert.equal(await startedSolo.controller.moveQueuedMessage("s1", one.localId, 0), true);
    assert.equal(solo.sent.length, 1);
    startedSolo.stop();
  });

  it("keeps unsent texts in the composer when a re-send fails", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    client.sendResult = async () => ({ turnId: "t2", disposition: "queued" });
    const { controller, stop } = await started(client);
    await controller.send("alpha");
    await controller.send("beta");
    const first = controller.store.get().threads["s1"]!.fold.echoes[0]!;
    client.sendResult = async () => {
      throw new Error("daemon away");
    };
    assert.equal(await controller.moveQueuedMessage("s1", first.localId, 1), false);
    assert.equal(client.unqueued.length, 2);
    assert.deepEqual(controller.store.get().draftHandoff, { key: "s1", text: "beta\n\nalpha" });
    assert.equal(controller.store.get().threads["s1"]!.fold.echoes.length, 0);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Kept 2 messages in the composer");
    stop();
  });

  it("manages worktrees and toasts failures", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.deepEqual(await controller.listWorktrees("/repo"), client.worktrees);
    const added = await controller.addWorktree("/repo", "feat/x");
    assert.equal(added?.branch, "feat/x");
    assert.equal(await controller.addWorktree("/repo", "   "), null);
    assert.equal(await controller.removeWorktree("/repo", "/repo/.worktrees/x"), true);
    assert.equal(await controller.pruneWorktrees("/repo"), true);
    assert.deepEqual(client.worktreeCalls, [
      "add:/repo:feat/x",
      "remove:/repo:/repo/.worktrees/x:false",
      "prune:/repo",
    ]);
    client.worktreeError = new Error("not a repo");
    assert.equal(await controller.listWorktrees("/repo"), null);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not list worktrees");
    client.worktreeError = new Error("taken");
    assert.equal(await controller.addWorktree("/repo", "feat/x"), null);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not create the worktree");
    client.worktreeError = new Error("lived-in");
    assert.equal(await controller.removeWorktree("/repo", "/repo/.worktrees/x"), false);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not remove the worktree");
    stop();
  });

  it("applies a review by sending the model back over its findings", async () => {
    const client = new FakeClient();
    client.transcript = async () =>
      load({
        events: [
          { method: "turn/started", params: { turnId: "t9" } },
          { method: "item/completed", params: { item: { itemId: "u1", kind: "userMessage", turnId: "t9", revision: 1, status: "completed", text: "Review these changed files for bugs:\n- a.ts" } } },
          { method: "item/completed", params: { item: { itemId: "a1", kind: "agentMessage", turnId: "t9", revision: 1, status: "completed", text: "Two findings." } } },
          { method: "turn/completed", params: { turnId: "t9", terminal: "completed" } },
        ] as never,
      });
    const { controller, stop } = await started(client);
    assert.equal(await controller.applyReview("s1"), true);
    assert.match(client.sent.at(-1)?.text ?? "", /file by file/);
    stop();
  });

  it("refuses to apply findings when nothing reviewed", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.applyReview("s1"), false);
    assert.deepEqual(client.sent, []);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Review the changes first");
    stop();
  });

  it("ticks and clears threads for bulk actions", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.toggleThreadSelected("s1");
    assert.deepEqual(controller.store.get().selectedSessions, ["s1"]);
    controller.toggleThreadSelected("s1");
    assert.deepEqual(controller.store.get().selectedSessions, []);
    controller.toggleThreadSelected("s1");
    controller.clearThreadSelection();
    assert.deepEqual(controller.store.get().selectedSessions, []);
    stop();
  });

  it("archives ticked threads with one toast and one undo", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.store.set((s) => ({ ...s, sessions: { ...s.sessions, s2: { ...SESSION, sessionId: "s2", title: "Second" } } }));
    await controller.bulkArchive(["s1", "s2", "missing"]);
    assert.deepEqual(Object.keys(controller.store.get().sessions), []);
    assert.deepEqual(controller.store.get().selectedSessions, []);
    assert.equal(client.updated.length, 2);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Archived 2 threads");
    stop();
  });

  it("rolls back bulk archives that fail and counts them", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.store.set((s) => ({ ...s, sessions: { ...s.sessions, s2: { ...SESSION, sessionId: "s2", title: "Second" } } }));
    client.updateError = new Error("daemon away");
    await controller.bulkArchive(["s1", "s2"]);
    assert.deepEqual(Object.keys(controller.store.get().sessions).sort(), ["s1"]);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Thread archived");
    stop();
  });

  it("deletes ticked threads with one summary toast", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.store.set((s) => ({ ...s, sessions: { ...s.sessions, s2: { ...SESSION, sessionId: "s2", title: "Second" } } }));
    await controller.bulkDelete(["s1", "s2"]);
    assert.deepEqual(Object.keys(controller.store.get().sessions), []);
    assert.deepEqual(client.deleted.sort(), ["s1", "s2"]);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Deleted 2 threads");
    stop();
  });

  it("pins and unpins ticked threads", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.store.set((s) => ({ ...s, sessions: { ...s.sessions, s2: { ...SESSION, sessionId: "s2", title: "Second" } } }));
    await controller.bulkPin(["s1", "s2"], true);
    assert.equal(controller.store.get().sessions["s2"]?.pinned, true);
    assert.equal(client.updated.filter((u) => (u.patch as { pinned?: boolean }).pinned === true).length, 2);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Pinned 2 threads");
    await controller.bulkPin(["s2"], false);
    assert.equal(controller.store.get().sessions["s2"]?.pinned, false);
    stop();
  });

  it("asks for follow-up suggestions on the wire while the echo stays clean", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.send("fix the footer"), true);
    const sent = client.sent.at(-1);
    assert.match(sent?.text ?? "", /\[SUGGEST\]/);
    assert.equal(sent?.displayText, "fix the footer");
    assert.equal(controller.store.get().threads["s1"]!.fold.echoes[0]?.text, "fix the footer");
    stop();
  });

  it("turns a double-pressed Enter into one send, and the duplicate still reports sent", async () => {
    const client = new FakeClient();
    const releases: ((ack: { turnId: string | null; disposition: string | null }) => void)[] = [];
    client.sendResult = () => new Promise((resolve) => {
      releases.push(resolve);
    });
    const { controller, stop } = await started(client);
    // Both arrive before either is acknowledged, the way two Enters land before the composer clears.
    const first = controller.send("check the vault");
    const second = controller.send("check the vault");
    releases.forEach((release, index) => release({ turnId: `t${9 + index}`, disposition: "started" }));
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    assert.equal(client.sent.length, 1);
    assert.equal(controller.store.get().threads["s1"]!.fold.echoes.length, 1);
    stop();
  });

  it("lets the same prompt go again once the first send settles", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.send("check the vault"), true);
    assert.equal(await controller.send("check the vault"), true);
    assert.equal(client.sent.length, 2);
    stop();
  });

  it("lets a different prompt go while one is still in flight", async () => {
    const client = new FakeClient();
    const releases: ((ack: { turnId: string | null; disposition: string | null }) => void)[] = [];
    client.sendResult = () => new Promise((resolve) => {
      releases.push(resolve);
    });
    const { controller, stop } = await started(client);
    const first = controller.send("check the vault");
    const second = controller.send("and the firewall rules");
    releases.forEach((release, index) => release({ turnId: `t${9 + index}`, disposition: "started" }));
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    assert.equal(client.sent.length, 2);
    stop();
  });

  it("releases the guard when the first send fails, so a retry goes", async () => {
    const client = new FakeClient();
    client.sendResult = async () => {
      throw new MuseCodeIconError("turn rejected", 409, "turnRejected");
    };
    const { controller, stop } = await started(client);
    assert.equal(await controller.send("check the vault"), false);
    client.sendResult = async () => ({ turnId: "t9", disposition: "started" });
    assert.equal(await controller.send("check the vault"), true);
    assert.equal(client.sent.length, 2);
    stop();
  });

  it("sends identical text with identical files once, but new files go", async () => {
    const client = new FakeClient();
    const releases: ((ack: { turnId: string | null; disposition: string | null }) => void)[] = [];
    client.sendResult = () => new Promise((resolve) => {
      releases.push(resolve);
    });
    const { controller, stop } = await started(client);
    const shot = { name: "shot.png", mediaType: "image/png", base64: "AAAA" };
    const other = { name: "other.png", mediaType: "image/png", base64: "BBBB" };
    const first = controller.send("look at this", { attachments: [shot] });
    const duplicate = controller.send("look at this", { attachments: [{ ...shot }] });
    const changed = controller.send("look at this", { attachments: [other] });
    releases.forEach((release, index) => release({ turnId: `t${9 + index}`, disposition: "started" }));
    assert.deepEqual(await Promise.all([first, duplicate, changed]), [true, true, true]);
    assert.equal(client.sent.length, 2);
    stop();
  });

  it("reports a failed send and hands the text back", async () => {
    const client = new FakeClient();
    client.sendResult = async () => {
      throw new MuseCodeIconError("input too large", 409, "inputTooLarge");
    };
    const { controller, stop } = await started(client);
    assert.equal(await controller.send("x".repeat(10)), false);
    const state = controller.store.get();
    assert.equal(state.threads["s1"]!.fold.echoes.length, 0);
    assert.equal(state.toasts.at(-1)?.title, "Message not sent");
    stop();
  });

  it("gives a failed first prompt to the new thread's composer", async () => {
    const client = new FakeClient();
    client.sendResult = async () => {
      throw new MuseCodeIconError("turn rejected", 409, "turnRejected");
    };
    const { controller, stop } = await started(client, "");
    // The new-thread composer unmounts on navigation, so it must not take the text back itself.
    assert.equal(await controller.send("Write the tests"), true);
    const state = controller.store.get();
    assert.deepEqual(state.route, { kind: "thread", sessionId: "s1" });
    assert.equal(state.toasts.at(-1)?.title, "Message not sent");
    assert.equal(controller.takeDraftHandoff("other"), null);
    assert.deepEqual(controller.takeDraftHandoff("s1"), { text: "Write the tests" });
    assert.equal(controller.store.get().draftHandoff, null);
    stop();
  });

  it("prefills the composer with a suggestion instead of sending it", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.prefillComposer("s1", "Check the edge cases");
    assert.deepEqual(controller.store.get().draftHandoff, { key: "s1", text: "Check the edge cases" });
    assert.deepEqual(client.sent, []);
    stop();
  });

  it("hands the files back with the prompt when a first send fails", async () => {
    const client = new FakeClient();
    client.sendResult = async () => {
      throw new MuseCodeIconError("turn rejected", 409, "turnRejected");
    };
    const { controller, stop } = await started(client, "");
    const attachments = [{ name: "shot.png", mediaType: "image/png", base64: "AAAA" }];
    const previews = [{ name: "shot.png", mediaType: "image/png", kind: "image" as const, url: "blob:shot" }];
    assert.equal(await controller.send("Look at this", { attachments, previews }), true);
    // Text alone would hand back a draft asking about an image that is no longer attached to it.
    assert.deepEqual(controller.takeDraftHandoff("s1"), { text: "Look at this", attachments, previews });
    stop();
  });

  it("answers approvals itself once a thread is armed, taking allow-once over a rule", async () => {
    const client = new FakeClient();
    const request = {
      approvalId: "ap1",
      sessionId: "s1",
      currentRequirementId: null,
      subject: { kind: "command", command: "git rebase --continue" },
      availableChoices: [
        { choiceId: "remember", label: "Allow and remember", decision: "approved", scope: "session", rulePreview: "git rebase *" },
        { choiceId: "once", label: "Allow once", decision: "approved", scope: "once" },
        { choiceId: "no", label: "Reject", decision: "denied", scope: "once" },
      ],
    };
    client.transcript = async () => load({ pending: { approvals: [request], userInputs: [] } });
    const { controller, stop } = await started(client);
    // Nothing is armed yet, so the request waits for the user.
    assert.equal(Object.keys(controller.store.get().threads["s1"]!.fold.approvals).length, 1);
    assert.equal(client.decided.length, 0);

    controller.setThreadBypass("s1", true);
    await settle();
    // The remembered choice would write a standing rule into Muse's own config, so it takes the plain one.
    assert.deepEqual(client.decided, [{ approvalId: "ap1", choiceId: "once" }]);
    const fold = controller.store.get().threads["s1"]!.fold;
    assert.equal(fold.approvals["ap1"], undefined);
    assert.equal(fold.resolved["ap1"]?.resolvedBy, "bypass");
    stop();
  });

  it("keeps a fresher approval that lands while its decision is out", async () => {
    const client = new FakeClient();
    const request = {
      approvalId: "ap1",
      sessionId: "s1",
      currentRequirementId: { approvalId: "ap1", sourceIndex: 1 },
      subject: { kind: "command", command: "cat a | rm b" },
      availableChoices: [{ choiceId: "once", label: "Allow once", decision: "approved", scope: "once" }],
    };
    client.transcript = async () => load({ pending: { approvals: [request], userInputs: [] } });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    client.decideApproval = (async () => {
      await gate;
      throw new MuseCodeIconError("stale", 409, "approvalRequirementStale");
    }) as typeof client.decideApproval;
    const { controller, stop } = await started(client);
    const live = controller.store.get().threads["s1"]!.fold.approvals["ap1"]!;
    const deciding = controller.decide(live, "once", null);
    await settle();
    client.handler?.({
      type: "msp",
      sessionId: "s1",
      method: "approval/updated",
      params: {
        approvalId: "ap1",
        currentRequirementId: { approvalId: "ap1", sourceIndex: 2 },
        subject: { kind: "command", command: "cat a | rm -rf b" },
        availableChoices: live.availableChoices,
      },
      at: 2,
    });
    controller.flush();
    await settle();
    release();
    await deciding;
    const kept = controller.store.get().threads["s1"]!.fold.approvals["ap1"];
    assert.equal(
      (kept?.subject as { command: string } | undefined)?.command,
      "cat a | rm -rf b",
      "the live request survives its own stale restore",
    );
    assert.equal(controller.store.get().threads["s1"]!.fold.resolved["ap1"], undefined);
    stop();
  });

  it("records which stage of a piped command it answered", async () => {
    const client = new FakeClient();
    const request = {
      approvalId: "ap2",
      sessionId: "s1",
      currentRequirementId: { approvalId: "ap2", sourceIndex: 1 },
      subject: { kind: "command", command: "cat a | rm b" },
      availableChoices: [{ choiceId: "once", label: "Allow once", decision: "approved", scope: "once" }],
    };
    client.transcript = async () => load({ pending: { approvals: [request], userInputs: [] } });
    const { controller, stop } = await started(client);
    controller.setThreadBypass("s1", true);
    await settle();
    assert.deepEqual(client.decided, [{ approvalId: "ap2", choiceId: "once" }]);
    // A later stage of the same command can still ask; a redelivered stage 1 stays answered.
    assert.equal(controller.store.get().threads["s1"]!.fold.resolved["ap2"]?.stage, 1);
    stop();
  });

  it("leaves an approval alone when the only way to allow it writes a rule", async () => {
    const client = new FakeClient();
    const request = {
      approvalId: "ap2",
      sessionId: "s1",
      currentRequirementId: null,
      subject: { kind: "command", command: "rm -rf /tmp/scratch" },
      availableChoices: [
        { choiceId: "remember", label: "Allow and remember", decision: "approved", scope: "session", rulePreview: "rm *" },
        { choiceId: "no", label: "Reject", decision: "denied", scope: "once" },
      ],
    };
    client.transcript = async () => load({ pending: { approvals: [request], userInputs: [] } });
    const { controller, stop } = await started(client);
    controller.setThreadBypass("s1", true);
    await settle();
    // That rule would outlive the bypass that wrote it, which is the one thing it promises not to do.
    assert.deepEqual(client.decided, []);
    assert.equal(Object.keys(controller.store.get().threads["s1"]!.fold.approvals).length, 1);
    stop();
  });

  it("keeps closed dock cards out until the thread brings them back", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const hidden = () => controller.store.get().prefs.hiddenCards;
    assert.deepEqual(hidden(), []);
    controller.setCardHidden("plan:s1", true);
    controller.setCardHidden("goal:s1", true);
    controller.setCardHidden("plan:s2", true);
    controller.setCardHidden("plan:s1", true);
    assert.deepEqual(hidden(), ["plan:s1", "goal:s1", "plan:s2"]);
    // Bringing one thread's cards back leaves another thread's alone.
    controller.showThreadCards("s1");
    assert.deepEqual(hidden(), ["plan:s2"]);
    controller.setCardHidden("plan:s2", false);
    assert.deepEqual(hidden(), []);
    stop();
  });

  it("reopens a closed plan panel when the plan updates", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.setCardHidden("plan:s1", true);
    controller.setCardHidden("goal:s1", true);
    client.handler?.({ type: "msp", sessionId: "s1", method: "item/delta", params: {}, at: Date.now() });
    assert.deepEqual(controller.store.get().prefs.hiddenCards, ["plan:s1", "goal:s1"]);
    client.handler?.({ type: "msp", sessionId: "s1", method: "session/todoListChanged", params: {}, at: Date.now() });
    assert.deepEqual(controller.store.get().prefs.hiddenCards, ["goal:s1"]);
    stop();
  });

  it("remembers which dock cards a thread had folded away", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const collapsed = () => controller.store.get().prefs.collapsedCards;
    // Open by default, so a thread nobody has touched costs nothing to remember.
    assert.deepEqual(collapsed(), []);

    controller.setCardOpen("goal:s1", false);
    assert.deepEqual(collapsed(), ["goal:s1"]);

    // Another thread's card is its own business.
    controller.setCardOpen("goal:s2", false);
    assert.deepEqual(collapsed(), ["goal:s1", "goal:s2"]);

    // Opening one again drops it rather than recording a second state for it.
    controller.setCardOpen("goal:s1", true);
    assert.deepEqual(collapsed(), ["goal:s2"]);

    // Closing one that is already closed leaves the list alone.
    controller.setCardOpen("goal:s2", false);
    assert.deepEqual(collapsed(), ["goal:s2"]);
    stop();
  });

  it("announces the edges of what a thread is doing, not the state it is sitting in", async () => {
    const client = new FakeClient();
    const shown: string[] = [];
    const { controller, stop } = await started(client);
    controller.attachNotifier({
      permission: async () => "granted",
      request: async () => "granted",
      show: async (note) => {
        shown.push(note.tag);
      },
    });
    controller.setPrefs({ notifications: true });
    const live = (patch: Record<string, unknown>) => ({
      activeTurnId: null,
      turnStartedAt: null,
      pendingApprovals: 0,
      pendingInputs: 0,
      lastTerminal: null,
      lastError: null,
      ...patch,
    });
    const status = async (patch: Record<string, unknown>) => {
      client.handler?.({ type: "session-status", sessionId: "s1", live: live(patch) as never });
      await settle();
    };

    // A request that has just appeared is worth saying.
    await status({ pendingApprovals: 1 });
    assert.deepEqual(shown, ["approval:s1"]);

    // The same request still sitting there is not: it was already announced once.
    await status({ pendingApprovals: 1 });
    assert.deepEqual(shown, ["approval:s1"]);

    // A turn that has just ended is an edge too, and carries whether it failed.
    await status({ activeTurnId: "t1" });
    await status({ lastTerminal: "failed", lastError: "boom" });
    assert.deepEqual(shown, ["approval:s1", "finished:s1"]);

    // A goal going quiet says so; a goal still active says nothing.
    await status({ goal: { objective: "ship", status: "active", percentComplete: 10 } });
    assert.deepEqual(shown, ["approval:s1", "finished:s1"]);
    await status({ goal: { objective: "ship", status: "complete", percentComplete: 100 } });
    assert.deepEqual(shown, ["approval:s1", "finished:s1", "goal:s1"]);
    stop();
  });

  it("chimes every edge and pops a jump toast when another thread asks", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client, "#/");
    const rang: string[] = [];
    controller.attachChime((kind) => rang.push(kind));
    const live = (patch: Record<string, unknown>) => ({
      activeTurnId: null,
      turnStartedAt: null,
      pendingApprovals: 0,
      pendingInputs: 0,
      lastTerminal: null,
      lastError: null,
      ...patch,
    });
    // No settling: toasts are read synchronously, before the test platform's instant timers expire them.
    const status = (patch: Record<string, unknown>) => {
      client.handler?.({ type: "session-status", sessionId: "s1", live: live(patch) as never });
    };
    const titles = () => controller.store.get().toasts.map((t) => t.title);

    status({ pendingInputs: 1 });
    assert.deepEqual(rang, ["ask"]);
    const popup = controller.store.get().toasts.at(-1);
    assert.equal(popup?.title, "Muse asked a question");
    assert.equal(popup?.action?.label, "Open thread");
    popup?.action?.run();
    assert.deepEqual(controller.store.get().route, { kind: "thread", sessionId: "s1" });

    // The open thread still chimes, but needs no popup to where the user already is.
    status({ pendingInputs: 0 });
    status({ pendingInputs: 1 });
    assert.deepEqual(rang, ["ask", "ask"]);
    assert.deepEqual(titles(), ["Muse asked a question"]);

    // Finished turns chime and stop there; failures ring lower.
    status({ activeTurnId: "t1" });
    status({ lastTerminal: "completed", lastError: null });
    status({ activeTurnId: "t2" });
    status({ lastTerminal: "failed", lastError: "boom" });
    assert.deepEqual(rang, ["ask", "ask", "done", "failed"]);
    assert.deepEqual(titles(), ["Muse asked a question"]);

    // One switch silences chimes and popups together.
    controller.setPrefs({ notifyAlerts: false });
    status({ pendingInputs: 0 });
    status({ pendingInputs: 1 });
    assert.deepEqual(rang, ["ask", "ask", "done", "failed"]);
    assert.deepEqual(titles(), ["Muse asked a question"]);
    stop();
  });

  it("marks a read-only thread and refuses to send into it", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ readOnly: true, readOnlyReason: "session is loaded by another host" });
    const { controller, stop } = await started(client);
    assert.equal(controller.store.get().threads["s1"]?.readOnly, true);
    assert.equal(await controller.send("hello"), false);
    assert.equal(client.sent.length, 0);
    stop();
  });

  it("runs slash commands, skills and shell lines instead of sending their text", async () => {
    const client = new FakeClient();
    client.skills = [
      { id: "bundled:plan", name: "plan", displayName: "plan", description: "Plan it.", shortDescription: null, scope: "bundled", activation: "on" },
      { id: "user:secret", name: "secret", displayName: "secret", description: "By hand.", shortDescription: null, scope: "user", activation: "user-invocable-only" },
    ];
    const { controller, stop } = await started(client);
    client.skillScan = { scanned: 1000, total: 45968, truncated: true };
    await controller.loadSkills("/work/app");
    assert.equal(controller.store.get().skills["/work/app"]?.status, "ready");
    // The scan's reach has to reach the store, or the panel can never say "1,000 of 45,968".
    assert.deepEqual(controller.store.get().skills["/work/app"]?.folders, { scanned: 1000, total: 45968, truncated: true });

    assert.equal(await controller.send("/plan tidy the API"), true);
    assert.equal(client.sent.at(-1)?.displayText, "/plan tidy the API", "the transcript shows what was typed");
    assert.match(client.sent.at(-1)?.text ?? "", /read_skill with name "bundled:plan" first, then apply it to: tidy the API$/);
    assert.equal(await controller.send("/secret go"), true);
    assert.match(client.sent.at(-1)?.text ?? "", /<skill-body id="user:secret">\nInstructions for user:secret\.\n<\/skill-body>\n\ngo$/);

    assert.equal(await controller.send("/compact"), true);
    assert.equal(await controller.send("! git status"), true);
    assert.deepEqual(client.actions, ["compact", "shell-proxy:git status"], "MuseCodeIcon runs `!` itself now");
    client.compactNoop = true;
    assert.equal(await controller.send("/compact"), true);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Nothing to compact yet");
    assert.equal(controller.store.get().toasts.at(-1)?.detail, "There is no earlier history to summarize.");

    assert.equal(await controller.send("/effort high"), true);
    assert.equal(controller.store.get().prefs.effort, "high");
    assert.equal(await controller.send("/model"), true);
    assert.equal(controller.store.get().picker, "model");
    assert.equal(await controller.send("/permissions full"), true);
    assert.equal(controller.store.get().picker, "confirmFullAccess", "full access still asks first");
    controller.closePicker("permissions");
    assert.equal(controller.store.get().picker, "confirmFullAccess", "a menu closing after the hand-off leaves the dialog open");

    const before = client.sent.length;
    assert.equal(await controller.send("/deploy now"), false);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "No command named /deploy");
    assert.equal(client.sent.length, before);
    assert.equal(await controller.send("/deploy now", { raw: true }), true);
    assert.equal(client.sent.at(-1)?.text, "/deploy now");
    assert.equal(await controller.send("/usr/bin/node crashes on start"), true, "a path is a prompt, not a command");
    assert.match(client.sent.at(-1)?.text ?? "", /^\/usr\/bin\/node crashes on start/);
    assert.match(client.sent.at(-1)?.text ?? "", /\[SUGGEST\]/);
    stop();
  });

  it("sends /figma as a titled design mention plus the request", async () => {
    const client = new FakeClient();
    client.figmaMetaValue = { title: "Landing v2", author: "Ada", url: "https://www.figma.com/design/abc123/Landing" };
    const { controller, stop } = await started(client);
    assert.equal(await controller.send("/figma https://www.figma.com/design/abc123/Landing match the hero to it"), true);
    assert.equal(client.sent.at(-1)?.displayText, "/figma https://www.figma.com/design/abc123/Landing match the hero to it");
    assert.match(
      client.sent.at(-1)?.text ?? "",
      /^Figma design "Landing v2" by Ada: https:\/\/www\.figma\.com\/design\/abc123\/Landing\n\nmatch the hero to it$/,
    );
    stop();
  });

  it("asks for the Figma link when /figma has none, and sends bare when metadata fails", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const before = client.sent.length;
    assert.equal(await controller.send("/figma not-a-link"), false);
    assert.equal(client.sent.length, before);
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Add the Figma link/);
    client.figmaMeta = async (_url: string) => {
      throw new Error("offline");
    };
    assert.equal(await controller.send("/figma https://www.figma.com/file/xyz/Spec"), true);
    assert.match(client.sent.at(-1)?.text ?? "", /^Figma design: https:\/\/www\.figma\.com\/file\/xyz\/Spec$/);
    stop();
  });

  it("waits for a workspace's skills when a skill is sent before they load", async () => {
    const client = new FakeClient();
    client.skills = [
      { id: "bundled:git", name: "git", displayName: "git", description: "Git safety.", shortDescription: null, scope: "bundled", activation: "on" },
    ];
    const { controller, stop } = await started(client);
    assert.equal(controller.store.get().skills["/work/app"], undefined);
    assert.equal(await controller.send("/git reply ok"), true);
    assert.equal(client.sent.at(-1)?.displayText, "/git reply ok");
    assert.equal(controller.store.get().skills["/work/app"]?.status, "ready");
    stop();
  });

  it("reaches a folder skill past the catalog cap by name", async () => {
    const client = new FakeClient();
    // The catalog is capped at a thousand folders; this one sorts past it and is absent.
    client.skills = [];
    client.extraSkills = [
      {
        id: "folder:late-router",
        name: "router",
        displayName: "router",
        description: "Route requests to the right model.",
        shortDescription: "Route requests",
        scope: "folder",
        activation: "user-invocable-only",
      },
    ];
    const { controller, stop } = await started(client);
    try {
      assert.equal(await controller.send("/skill router tidy the routes"), true);
      assert.deepEqual(client.skillLookups, ["router"], "the capped catalog missed it, so the index was asked");
      assert.equal(client.sent.at(-1)?.displayText, "/skill router tidy the routes");
      assert.match(client.sent.at(-1)?.text ?? "", /<skill-body id="folder:late-router">\nInstructions for folder:late-router\.\n<\/skill-body>\n\ntidy the routes$/);

      // The /name shortcut works the same way, with the arguments kept.
      assert.equal(await controller.send("/router again"), true);
      assert.match(client.sent.at(-1)?.text ?? "", /<skill-body id="folder:late-router">\nInstructions for folder:late-router\.\n<\/skill-body>\n\nagain$/);
    } finally {
      stop();
    }
  });

  it("sets, pauses, resumes and clears goals through Muse's goal commands", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.send("/goal Ship the release"), true);
    assert.deepEqual(client.actions.at(-1), "goal:s1:set:Ship the release");
    assert.equal(client.sent.length, 0, "no prompt goes to the model: the goal command starts the work");
    assert.equal(await controller.send("/goal pause"), true);
    assert.equal(client.actions.at(-1), "goal:s1:pause");
    assert.equal(await controller.send("/goal Clear"), true, "the verbs are not case-sensitive");
    assert.equal(client.actions.at(-1), "goal:s1:clear");

    assert.equal(await controller.send("/goal"), false);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Add the goal after /goal");

    // A paused goal resumes through goal/resume; a blocked one still gets a prompt to keep going.
    assert.equal(await controller.continueGoal("s1", "Ship the release", "paused"), true);
    assert.equal(client.actions.at(-1), "goal:s1:resume");
    assert.equal(await controller.continueGoal("s1", "Ship the release", "blocked"), true);
    assert.equal(client.sent.at(-1)?.displayText, "Keep working on the goal");

    assert.equal(await controller.goalAction("s1", "edit", "Ship 0.11"), true);
    assert.equal(client.actions.at(-1), "goal:s1:edit:Ship 0.11");
    stop();
  });

  it("falls back to asking the model for a goal on a host without goal commands", async () => {
    const client = new FakeClient();
    client.goalError = new MuseCodeIconError("no such method", 409, "methodNotFound");
    const { controller, stop } = await started(client);
    assert.equal(await controller.send("/goal Ship the release"), true);
    assert.equal(client.sent.at(-1)?.displayText, "/goal Ship the release");
    assert.match(client.sent.at(-1)?.text ?? "", /create_goal tool\. Objective: Ship the release/);

    client.goalError = new MuseCodeIconError("goal is finished", 409, "goalNotPaused");
    assert.equal(await controller.goalAction("s1", "pause"), false);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not pause the goal");
    stop();
  });

  it("puts the open thread on the chosen effort, and leaves it be on auto", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.send("/effort low"), true);
    await settle();
    assert.deepEqual(client.efforts, ["s1:low"]);
    controller.setEffort(null);
    await settle();
    assert.deepEqual(client.efforts, ["s1:low"], "auto keeps the thread's own level");
    assert.equal(controller.store.get().prefs.effort, null);
    stop();
  });

  it("controls background tasks, subagents and workflow children", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.taskAction("s1", "background", "item-2"), true);
    assert.equal(await controller.taskAction("s1", "stop", "item-2"), true);
    assert.equal(await controller.taskAction("s1", "stopAll"), true);
    assert.equal(await controller.subagentAction("s1", "sendMessage", "sa1", "use pnpm"), true);
    assert.equal(await controller.workflowAction("s1", "retry", "run-1", { childId: "c1", attempt: 2 }), true);
    assert.deepEqual(client.actions, [
      "task:s1:background:item-2",
      "task:s1:stop:item-2",
      "task:s1:stopAll",
      "subagent:s1:sendMessage:sa1:use pnpm",
      "workflow:s1:retry:run-1:c1@2",
    ]);

    client.workflowError = new MuseCodeIconError("stale", 409, "stale_attempt");
    assert.equal(await controller.workflowAction("s1", "skip", "run-1", { childId: "c1", attempt: 1 }), false);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "That agent already moved on");
    stop();
  });

  it("keeps the newest plan usage from boot and from the event stream", async () => {
    const client = new FakeClient();
    const reading = (percent: number, at: number) => ({
      tier: "high",
      observedAtMs: at,
      window: { usedPercent: percent, resetsAtMs: at + 1, windowDurationMins: 300 },
      weekly: { usedPercent: 3, resetsAtMs: at + 2, windowDurationMins: null },
    });
    client.plan = reading(20, 100);
    const { controller, stop } = await started(client);
    assert.equal(controller.store.get().planUsage?.window.usedPercent, 20);
    client.handler?.({ type: "plan-usage", usage: reading(35, 200), accountId: null });
    assert.equal(controller.store.get().planUsage?.window.usedPercent, 35);
    client.handler?.({ type: "plan-usage", usage: reading(1, 150), accountId: null });
    assert.equal(controller.store.get().planUsage?.window.usedPercent, 35, "an older reading does not replace a newer one");
    stop();
  });

  it("keeps per-account plan usage from the event stream, and still keeps the global reading", async () => {
    const client = new FakeClient();
    const reading = (percent: number, at: number) => ({
      tier: "high",
      observedAtMs: at,
      window: { usedPercent: percent, resetsAtMs: at + 1, windowDurationMins: 300 },
      weekly: { usedPercent: 3, resetsAtMs: at + 2, windowDurationMins: null },
    });
    const { controller, stop } = await started(client);
    client.handler?.({ type: "plan-usage", usage: reading(40, 300), accountId: "work" });
    assert.equal(controller.store.get().planUsageByAccount["work"]?.window.usedPercent, 40);
    assert.equal(controller.store.get().planUsage?.window.usedPercent, 40, "a per-account reading still updates the global");
    client.handler?.({ type: "plan-usage", usage: reading(10, 250), accountId: "work" });
    assert.equal(
      controller.store.get().planUsageByAccount["work"]?.window.usedPercent,
      40,
      "an older per-account reading does not replace a newer one",
    );
    stop();
  });

  it("merges per-account plan usage from the boot load", async () => {
    const client = new FakeClient();
    client.planByAccount = {
      work: {
        tier: "high",
        observedAtMs: 500,
        window: { usedPercent: 60, resetsAtMs: 501, windowDurationMins: 300 },
        weekly: { usedPercent: 5, resetsAtMs: 502, windowDurationMins: null },
      },
    };
    const { controller, stop } = await started(client);
    assert.equal(controller.store.get().planUsageByAccount["work"]?.window.usedPercent, 60);
    stop();
  });

  it("does not let a stale boot-load snapshot clobber a fresher per-account reading", async () => {
    const client = new FakeClient();
    const reading = (percent: number, at: number) => ({
      tier: "high",
      observedAtMs: at,
      window: { usedPercent: percent, resetsAtMs: at + 1, windowDurationMins: 300 },
      weekly: { usedPercent: 3, resetsAtMs: at + 2, windowDurationMins: null },
    });
    const { controller, stop } = await started(client);
    client.handler?.({ type: "plan-usage", usage: reading(77, 200), accountId: "work" });
    assert.equal(controller.store.get().planUsageByAccount["work"]?.window.usedPercent, 77);
    client.planByAccount = { work: reading(10, 100) };
    await controller.loadPlanUsage();
    assert.equal(
      controller.store.get().planUsageByAccount["work"]?.window.usedPercent,
      77,
      "a stale byAccount snapshot from a boot GET does not replace a newer event-derived reading",
    );
    stop();
  });

  it("holds the first reading when two accounts tie on time", async () => {
    const client = new FakeClient();
    const reading = (percent: number, at: number) => ({
      tier: "high",
      observedAtMs: at,
      window: { usedPercent: percent, resetsAtMs: at + 1, windowDurationMins: 300 },
      weekly: { usedPercent: 3, resetsAtMs: at + 2, windowDurationMins: null },
    });
    const { controller, stop } = await started(client);
    client.handler?.({ type: "plan-usage", usage: reading(40, 300), accountId: "a" });
    client.handler?.({ type: "plan-usage", usage: reading(90, 300), accountId: "b" });
    assert.equal(
      controller.store.get().planUsage?.window.usedPercent,
      40,
      "ties keep the first reading, like the server",
    );
    stop();
  });

  it("loads the account list and creates an account", async () => {
    const client = new FakeClient();
    const controller = new MuseCodeIconController(client, platform());
    await controller.loadAccounts();
    assert.deepEqual(controller.store.get().accounts?.map((a) => a.id), []);
    assert.equal(await controller.createAccount("work", "Work"), true);
    assert.ok(client.accountCalls.some((c) => c.kind === "create" && c.id === "work"));
    assert.deepEqual(controller.store.get().accounts?.map((a) => a.id), ["work"]);
  });

  it("flips metaApiKeyInherited when the client reports it", async () => {
    const client = new FakeClient();
    const controller = new MuseCodeIconController(client, platform());
    assert.equal(controller.store.get().metaApiKeyInherited, false);
    client.metaApiKeyInherited = true;
    await controller.loadAccountsHealth();
    assert.equal(controller.store.get().metaApiKeyInherited, true);
  });

  it("refreshes metaApiKeyInherited as part of loadAccounts", async () => {
    const client = new FakeClient();
    client.metaApiKeyInherited = true;
    const controller = new MuseCodeIconController(client, platform());
    await controller.loadAccounts();
    await settle();
    assert.equal(controller.store.get().metaApiKeyInherited, true);
  });

  it("begins a device-code login, waits, then flips to done once hasLogin turns true", async () => {
    const client = new FakeClient();
    client.accounts = [{ id: "work", name: "Work", hasLogin: false, email: null, lastUsedAt: null }];
    const controller = new MuseCodeIconController(client, platform());

    const login = controller.beginLogin("work");
    // The modal opens right away with an empty marker, before the server has answered.
    const pending = controller.store.get().accountLogin;
    assert.equal(pending?.accountId, "work");

    await login;
    const waiting = controller.store.get().accountLogin;
    assert.ok(waiting && "status" in waiting && waiting.status === "waiting", "resolves to the waiting device shape");
    assert.equal((waiting as { url: string }).url, "https://auth.meta.com/oauth/device/?code=TEST-CODE");
    assert.equal((waiting as { code: string | null }).code, "TEST-CODE");
    assert.equal(client.loginAccountCalls.length, 1);

    const account = client.accounts.find((a) => a.id === "work");
    assert.ok(account);
    account.hasLogin = true;

    await settle();
    const done = controller.store.get().accountLogin;
    assert.ok(done && "status" in done && done.status === "done", "the poll flips status to done once hasLogin is true");
  });

  it("stores the fallback shape when the login route reports one", async () => {
    const client = new FakeClient();
    client.accounts = [{ id: "work", name: "Work", hasLogin: false, email: null, lastUsedAt: null }];
    client.loginAccountResult = { fallback: "In-app login is not available when Muse runs in WSL." };
    const controller = new MuseCodeIconController(client, platform());

    await controller.beginLogin("work");
    const login = controller.store.get().accountLogin;
    assert.ok(login && !("status" in login));
    assert.equal((login as { fallback: string }).fallback, "In-app login is not available when Muse runs in WSL.");
  });

  it("cancelLogin clears the state and stops the poll", async () => {
    const client = new FakeClient();
    client.accounts = [{ id: "work", name: "Work", hasLogin: false, email: null, lastUsedAt: null }];
    const controller = new MuseCodeIconController(client, platform());

    await controller.beginLogin("work");
    assert.ok(controller.store.get().accountLogin);

    controller.cancelLogin();
    assert.equal(controller.store.get().accountLogin, null);

    // The poll must not resurrect state after cancel, and must not call loginAccount again.
    const account = client.accounts.find((a) => a.id === "work");
    assert.ok(account);
    account.hasLogin = true;
    await settle();
    assert.equal(controller.store.get().accountLogin, null);
    assert.equal(client.loginAccountCalls.length, 1);
  });

  it("renames and removes accounts, reloading the list each time", async () => {
    const client = new FakeClient();
    client.accounts = [{ id: "default", name: "Default", hasLogin: true, email: "a@b.com", lastUsedAt: null }];
    const { controller, stop } = await started(client);
    assert.deepEqual(controller.store.get().accounts?.map((a) => a.id), ["default"]);

    assert.equal(await controller.createAccount("work", "Work"), true);
    assert.deepEqual(controller.store.get().accounts?.map((a) => a.id), ["default", "work"]);

    assert.equal(await controller.renameAccount("work", "Work Account"), true);
    assert.equal(controller.store.get().accounts?.find((a) => a.id === "work")?.name, "Work Account");

    assert.equal(await controller.removeAccount("work"), true);
    assert.deepEqual(controller.store.get().accounts?.map((a) => a.id), ["default"]);
    stop();
  });

  it("sets a project's default account optimistically, and rolls back on failure", async () => {
    const client = new FakeClient();
    client.projects = [{ cwd: "/work/app", displayName: "app", pinned: false, activityAt: SESSION.activityAt, defaultAccountId: null }];
    const { controller, stop } = await started(client);

    await controller.setProjectDefaultAccount("/work/app", "work");
    assert.equal(controller.store.get().projects.find((p) => p.cwd === "/work/app")?.defaultAccountId, "work");
    assert.ok(client.accountCalls.some((c) => c.kind === "default" && c.cwd === "/work/app" && c.accountId === "work"));

    client.setProjectDefaultAccount = async () => {
      throw new Error("nope");
    };
    await controller.setProjectDefaultAccount("/work/app", null);
    assert.equal(
      controller.store.get().projects.find((p) => p.cwd === "/work/app")?.defaultAccountId,
      "work",
      "a refused default rolls back",
    );
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Could not set the default account/);
    stop();
  });

  it("does not let a stale rollback clobber a newer overlapping default-account write", async () => {
    const client = new FakeClient();
    client.projects = [{ cwd: "/work/app", displayName: "app", pinned: false, activityAt: SESSION.activityAt, defaultAccountId: null }];
    const { controller, stop } = await started(client);

    client.setProjectDefaultAccountError = new Error("nope");
    // Fired without awaiting: the first PATCH is queued to fail, the second to succeed. The chain
    // means the server sees them in order, so the first's rejection lands after the second's optimism.
    const first = controller.setProjectDefaultAccount("/work/app", "alpha");
    const second = controller.setProjectDefaultAccount("/work/app", "beta");
    await Promise.all([first, second]);

    assert.equal(
      controller.store.get().projects.find((p) => p.cwd === "/work/app")?.defaultAccountId,
      "beta",
      "the second call's value stands; the stale rollback from the first call's failure is dropped",
    );
    assert.equal(
      controller.store.get().toasts.some((t) => /Could not set the default account/.test(t.title)),
      false,
      "a stale rollback does not toast either",
    );
    stop();
  });

  it("starts a new thread on the project's default account", async () => {
    const client = new FakeClient();
    client.projects = [{ cwd: "/work/app", displayName: "app", pinned: false, activityAt: SESSION.activityAt, defaultAccountId: "work" }];
    const { controller, stop } = await started(client, "");
    controller.newThread("/work/app");
    assert.equal(await controller.send("hello"), true);
    assert.equal(client.startCalls.at(-1)?.accountId, "work");
    const route = controller.store.get().route;
    assert.equal(route.kind, "thread");
    const sessionId = route.kind === "thread" ? route.sessionId : "";
    assert.equal(controller.store.get().sessions[sessionId]?.accountId, "work", "the seeded session carries the account the server confirmed");
    stop();
  });

  it("asks for the open thread's own skills and reloads them when Muse says they changed", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    assert.deepEqual(client.skillSessions, ["s1"]);
    await controller.loadSkills("/work/app");
    assert.equal(client.skillSessions.length, 1, "a fresh list is reused");
    client.handler?.({ type: "msp", sessionId: "s1", method: "skill/changed", params: { sessionId: "s1" }, at: 1 });
    await settle();
    assert.equal(client.skillSessions.length, 2);
    stop();
  });

  it("opens files from paths in replies as tabs, and closes back to the tree", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const panel = () => controller.store.get().filePanels["s1"];
    assert.equal(controller.store.get().prefs.filesOpen, false);

    assert.equal(controller.openFile("s1", "/work/app/src/app.js:4-5"), true);
    assert.equal(controller.store.get().prefs.filesOpen, true, "opening a file shows the viewer");
    assert.deepEqual(panel(), { tabs: ["src/app.js"], active: "src/app.js", tree: false, line: { start: 4, end: 5 }, browser: false, terminal: false });
    controller.openFile("s1", "README.md");
    controller.openFile("s1", "src/app.js");
    assert.deepEqual(panel()?.tabs, ["src/app.js", "README.md"], "an open file is not opened twice");
    assert.equal(panel()?.active, "src/app.js");

    controller.closeFile("s1", "src/app.js");
    assert.deepEqual(panel(), { tabs: ["README.md"], active: "README.md", tree: false, line: null, browser: false, terminal: false });
    controller.closeFile("s1", "README.md");
    assert.deepEqual(panel(), { tabs: [], active: null, tree: true, line: null, browser: false, terminal: false });
    assert.equal(controller.openFile("s1", "https://github.com/yourbossdonpely/musecodeicon"), false, "a web link is not a file");
    controller.toggleFiles();
    assert.equal(controller.store.get().prefs.filesOpen, false);
    stop();
  });

  it("toggles the browser tab without losing the files panel", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.openFile("s1", "README.md");
    controller.showBrowser("s1", true);
    const panel = () => controller.store.get().filePanels["s1"];
    assert.equal(panel()?.browser, true);
    assert.deepEqual(panel()?.tabs, ["README.md"], "the files wait underneath the browser");
    controller.showBrowser("s1", false);
    assert.equal(panel()?.browser, false);
    assert.equal(panel()?.active, "README.md");
    controller.showBrowser("s1", true);
    controller.showFileTree("s1", true);
    assert.equal(panel()?.browser, false, "the tree button leaves the browser");
    controller.showBrowser("s1", true);
    controller.activateFile("s1", "README.md");
    assert.equal(panel()?.browser, false, "a file tab leaves the browser");
    controller.showTerminal("s1", true);
    assert.equal(panel()?.terminal, true, "the terminal takes the panel");
    assert.equal(panel()?.browser, false);
    controller.showBrowser("s1", true);
    assert.equal(panel()?.terminal, false, "the browser leaves the terminal");
    controller.showTerminal("s1", true);
    controller.showFileTree("s1", true);
    assert.equal(panel()?.terminal, false, "the tree button leaves the terminal");
    assert.equal(panel()?.tree, true);
    controller.showTerminal("s1", true);
    controller.showTerminal("s1", false);
    assert.equal(panel()?.terminal, false, "toggling the terminal off returns to the files");
    assert.equal(panel()?.active, "README.md", "the open file waited underneath throughout");
    stop();
  });

  it("navigates browser history per thread", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const tab = (id: string) => controller.browserActiveTab(id);
    controller.browserNavigate("s1", "https://example.com/a");
    controller.browserNavigate("s1", "https://example.com/b");
    assert.deepEqual(tab("s1"), { current: "https://example.com/b", back: ["https://example.com/a"], fwd: [] });
    controller.browserBack("s1");
    assert.equal(tab("s1")?.current, "https://example.com/a");
    controller.browserBack("s1");
    assert.equal(tab("s1")?.current, "https://example.com/a", "back at the start is a no-op");
    controller.browserForward("s1");
    assert.equal(tab("s1")?.current, "https://example.com/b");
    controller.browserForward("s1");
    assert.equal(tab("s1")?.current, "https://example.com/b", "forward at the end is a no-op");
    controller.browserNavigate("s2", "https://example.org/");
    assert.equal(tab("s2")?.current, "https://example.org/", "each thread keeps its own tab");
    assert.equal(tab("s1")?.current, "https://example.com/b");
    controller.browserNewTab("s1", "https://example.net/c");
    assert.equal(tab("s1")?.current, "https://example.net/c", "a new tab opens showing its page");
    controller.browserActivateTab("s1", 0);
    assert.equal(tab("s1")?.current, "https://example.com/b", "the first tab kept its place");
    controller.browserCloseTab("s1", 1);
    assert.equal(controller.store.get().browserTabs["s1"]?.tabs.length, 1, "closing removes the tab");
    assert.equal(tab("s1")?.current, "https://example.com/b");
    stop();
  });

  it("searches the web through the client and toasts failures as no results", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.researchValue = [{ url: "https://example.com/a", title: "A", snippet: "First." }];
    assert.deepEqual(await controller.researchSearch("opencode"), client.researchValue);
    client.researchError = new Error("offline");
    assert.deepEqual(await controller.researchSearch("opencode"), []);
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Web search failed/);
    stop();
  });

  it("asks the agent about a page by prefilling the composer", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.askAgentAboutPage("s1", "https://example.com/a");
    assert.deepEqual(controller.store.get().draftHandoff, {
      key: "s1",
      text: "Research this page thoroughly and summarize the key facts with cited sources: https://example.com/a",
    });
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Prompt ready in the composer/);
    controller.askAgentAboutPage("s1", "https://example.com/a", "Title: A\n# First");
    const handoff = controller.store.get().draftHandoff;
    assert.ok(handoff?.text.includes("https://example.com/a"), "the address stays first");
    assert.ok(handoff?.text.includes("What the page shows right now:\nTitle: A\n# First"), "the snapshot rides along");
    controller.askAgentAboutPage("s1", "https://example.com/a", "   ");
    assert.equal(controller.store.get().draftHandoff?.text, "Research this page thoroughly and summarize the key facts with cited sources: https://example.com/a");
    stop();
  });

  it("syncs the tab to URLs the native pane reaches on its own", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.browserNavigate("s1", "https://example.com/a");
    controller.browserNavigate("s1", "https://example.com/b");
    controller.browserSync("s1", "https://example.com/c");
    assert.deepEqual(controller.browserActiveTab("s1"), {
      current: "https://example.com/c",
      back: ["https://example.com/a"],
      fwd: [],
    });
    controller.browserSync("s9", "https://example.com/a");
    assert.deepEqual(controller.browserActiveTab("s9"), { current: "https://example.com/a", back: [], fwd: [] });
    stop();
  });

  it("saves a draft against the version it was opened at, and offers to overwrite a file that changed", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const key = "/work/app\nREADME.md";
    controller.setFileDraft("/work/app", "README.md", "# edited", 100);
    controller.setFileDraft("/work/app", "README.md", "# edited more", 999);
    assert.deepEqual(controller.store.get().fileDrafts[key], { content: "# edited more", baseMtimeMs: 100 }, "the base is where editing began");

    assert.equal(await controller.saveFile("/work/app", "README.md"), 200);
    assert.deepEqual(client.writes.at(-1), { path: "README.md", content: "# edited more", baseMtimeMs: 100 });
    assert.equal(controller.store.get().fileDrafts[key], undefined);
    assert.equal(controller.store.get().fileVersions[key], 1, "a view of the file reloads after a save");

    controller.setFileDraft("/work/app", "README.md", "# mine", 200);
    client.writeError = new MuseCodeIconError("changed", 409, "fileChanged");
    assert.equal(await controller.saveFile("/work/app", "README.md"), null);
    const toast = controller.store.get().toasts.at(-1);
    assert.equal(toast?.title, "This file changed on disk");
    assert.ok(controller.store.get().fileDrafts[key], "the edit is kept when the save is refused");
    toast?.action?.run();
    await settle();
    assert.deepEqual(client.writes.at(-1), { path: "README.md", content: "# mine", baseMtimeMs: null }, "overwrite skips the version check");
    stop();
  });

  it("reloads an open file when Muse edits it", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.handler?.({
      type: "msp",
      sessionId: "s1",
      method: "item/completed",
      params: {
        sessionId: "s1",
        item: {
          itemId: "e1",
          kind: "toolCall",
          status: "completed",
          revision: 2,
          tool: "edit",
          args: JSON.stringify({ path: "/work/app/src/app.js", old_string: "a", new_string: "b" }),
        },
      },
      at: 1,
    });
    await settle();
    controller.flush();
    assert.equal(controller.store.get().fileVersions["/work/app\nsrc/app.js"], 1);
    stop();
  });

  it("reads a tool's stored output page by page", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const first = await controller.readOutput("s1", "i1", "ref");
    assert.equal(first.eof, false);
    const next = await controller.readOutput("s1", "i1", "ref", first.offsetBytes + first.byteLen);
    assert.equal(next.eof, true);
    stop();
  });

  it("runs a `!` command itself and hands its output to Muse on request", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.send("!ls -la"), true);
    const run = controller.store.get().threads["s1"]?.shellRuns[0];
    assert.equal(run?.command, "ls -la");
    assert.ok(client.actions.includes("shell-proxy:ls -la"));

    assert.equal(await controller.sendShellOutput("s1", run!), true);
    const sent = client.sent.at(-1);
    assert.match(sent?.text ?? "", /I ran this in the workspace/);
    assert.match(sent?.text ?? "", /ran ls -la/);
    assert.equal(sent?.displayText, "Shared the output of `ls -la`");
    stop();
  });

  it("starts a thread beside one whose reasoning cannot be replayed", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.freshThread("s1", "pick this up again"), true);
    assert.equal(client.sent.at(-1)?.text, "pick this up again");
    assert.equal(controller.store.get().route.kind, "thread");

    // A prompt the transcript showed as `/goal …` runs as the goal command again, not as the literal text.
    const sent = client.sent.length;
    assert.equal(await controller.freshThread("s1", "/goal ship the release"), true);
    assert.equal(client.actions.at(-1), "goal:s1:set:ship the release");
    assert.equal(client.sent.length, sent);
    stop();
  });

  it("compacts a thread the provider will not take, then sends the prompt again", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.compactAndRetry("s1", "try that again");
    assert.ok(client.actions.includes("compact"), "the history is summarized first");
    assert.equal(client.sent.at(-1)?.text, "try that again");
    assert.equal(client.sent.at(-1)?.ifBusy, "queue", "the retry waits behind the compaction turn");

    let before = client.sent.length;
    await controller.compactAndRetry("s1", null);
    assert.equal(client.sent.length, before, "with no prompt to resend, it only compacts");

    // A compaction Muse refused leaves the history exactly as it was, so resending would fail the same way.
    before = client.sent.length;
    client.compactNoop = true;
    await controller.compactAndRetry("s1", "try that again");
    assert.equal(client.sent.length, before, "nothing is resent after a noop compaction");
    client.compactNoop = false;
    client.compact = async () => {
      throw new Error("no");
    };
    await controller.compactAndRetry("s1", "try that again");
    assert.equal(client.sent.length, before, "nor after one that failed");
    stop();
  });

  it("clears a failed turn's notice when the user retries it", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.handler?.({
      type: "msp",
      sessionId: "s1",
      method: "turn/completed",
      params: { sessionId: "s1", turnId: "t7", terminal: "failed", error: { kind: "rateLimit", message: "quota", retryable: true } },
      at: 5,
    });
    await settle();
    assert.equal(controller.store.get().threads["s1"]?.fold.turns["t7"]?.error?.message, "quota");

    controller.dismissTurnError("s1", "t7");
    const info = controller.store.get().threads["s1"]?.fold.turns["t7"];
    assert.equal(info?.error, undefined);
    assert.equal(info?.dismissed, true);
    // Remembered outside the fold too, which a reload rebuilds from history with the error back in it.
    assert.deepEqual(controller.store.get().prefs.dismissedTurnErrors, ["s1:t7"]);
    controller.dismissTurnError("s1", "t7");
    assert.deepEqual(controller.store.get().prefs.dismissedTurnErrors, ["s1:t7"]);
    stop();
  });

  it("reorders projects by drag, and puts them back when the server refuses", async () => {
    const client = new FakeClient();
    const project = (cwd: string) => ({ cwd, displayName: cwd.slice(6), pinned: false, activityAt: SESSION.activityAt, defaultAccountId: null });
    client.listProjects = async () => [project("/work/a"), project("/work/b"), project("/work/c")];
    const { controller, stop } = await started(client);
    const order = () => controller.store.get().projects.map((p) => p.cwd);

    await controller.reorderProjects("/work/c", "/work/a");
    assert.deepEqual(order(), ["/work/c", "/work/a", "/work/b"]);
    assert.deepEqual(client.orders.at(-1), ["/work/c", "/work/a", "/work/b"]);

    await controller.reorderProjects("/work/c", null);
    assert.deepEqual(order(), ["/work/a", "/work/b", "/work/c"], "dropping past the last row sends it to the end");

    client.setProjectOrder = async () => {
      throw new Error("nope");
    };
    await controller.reorderProjects("/work/c", "/work/a");
    assert.deepEqual(order(), ["/work/a", "/work/b", "/work/c"], "a refused move snaps back");
    stop();
  });

  it("sends attached files with a prompt, and shows them while it is in flight", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const sent = await controller.send("look at this", {
      attachments: [{ name: "shot.png", mediaType: "image/png", base64: "AAAB" }],
      previews: [{ name: "shot.png", mediaType: "image/png", kind: "image", url: "blob:preview" }],
    });
    assert.equal(sent, true);
    assert.deepEqual(client.sent.at(-1)?.attachments, [{ name: "shot.png", mediaType: "image/png", base64: "AAAB" }]);
    assert.equal(controller.store.get().threads["s1"]?.fold.echoes.at(-1)?.attachments?.[0]?.url, "blob:preview");

    assert.equal(
      await controller.send("", { attachments: [{ name: "notes.pdf", mediaType: "application/pdf", base64: "AAAC" }] }),
      true,
      "a file with no text still sends",
    );
    assert.equal(await controller.send(""), false, "nothing to send is still nothing");
    stop();
  });

  it("hands a `!` command the host could not run to the agent", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.askToRun("s1", "ls -la"), true);
    assert.match(client.sent.at(-1)?.text ?? "", /```sh\nls -la\n```/);
    assert.match(client.sent.at(-1)?.text ?? "", /your own shell works/, "the agent is told its own shell is fine");
    assert.equal(await controller.askToRun("s1", "echo '```'"), true);
    assert.match(client.sent.at(-1)?.text ?? "", /````sh\necho '```'\n````/, "a fence in the command gets a longer fence around it");
    assert.equal(await controller.askToRun("s1", "printf '~~~\\n'"), true);
    assert.match(client.sent.at(-1)?.text ?? "", /```sh\nprintf '~~~\\n'\n```/, "a tilde run in the command changes nothing");
    stop();
  });

  it("forks a thread and opens the fork", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    // Opening the fork loads its transcript, which carries the fork's own summary.
    client.transcript = async () => load({ session: { ...SESSION, sessionId: "s2", title: "Probe (fork)" } });
    assert.equal(await controller.send("/fork"), true);
    const state = controller.store.get();
    assert.deepEqual(state.route, { kind: "thread", sessionId: "s2" });
    assert.equal(state.sessions["s2"]?.title, "Probe (fork)");
    assert.equal(state.toasts.at(-1)?.title, "Forked into a new thread");
    stop();
  });

  it("shares a thread and hands back its link", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const url = await controller.shareThread("s1");
    assert.equal(url, "http://127.0.0.1:3127/share/demo");
    assert.equal(client.shares.length, 1);
    const share = client.shares[0]!;
    assert.equal(share.title, "Probe");
    assert.equal(share.project, "/work/app");
    assert.deepEqual(share.messages.slice(0, 2), [
      { role: "user", text: "Reply with exactly one word: pong" },
      { role: "assistant", text: "pong" },
    ]);
    for (const message of share.messages) {
      assert.ok(message.role === "user" || message.role === "assistant");
      assert.ok(message.text.trim(), "no blank message is shared");
    }
    stop();
  });

  it("shares nothing when the thread has no conversation yet", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ events: [] });
    const { controller, stop } = await started(client);
    assert.equal(await controller.shareThread("s1"), null);
    assert.deepEqual(client.shares, []);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Nothing to share yet");
    stop();
  });

  it("toasts when publishing a share fails", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.shareError = new Error("daemon away");
    assert.equal(await controller.shareThread("s1"), null);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not share the thread");
    stop();
  });

  it("exports a thread to a handoff file", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.exportThread("s1"), "musecodeicon-thread-probe.md");
    assert.equal(client.exports.length, 1);
    const saved = client.exports[0]!;
    assert.equal(saved.sessionId, "s1");
    assert.ok(saved.markdown.startsWith("<!-- musecodeicon-handoff v1 -->"));
    assert.match(saved.markdown, /Reply with exactly one word: pong/);
    assert.match(saved.markdown, /```json handoff-data/);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Thread exported");
    stop();
  });

  it("exports nothing when the thread has no conversation yet", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ events: [] });
    const { controller, stop } = await started(client);
    assert.equal(await controller.exportThread("s1"), null);
    assert.deepEqual(client.exports, []);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Nothing to export yet");
    stop();
  });

  it("resumes an imported handoff as a new thread with its transcript first", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.resumeImportedThread("/work/app", {
      version: 1,
      title: "Old work",
      cwd: "/work/app",
      modelId: null,
      exportedAt: "",
      turns: [{ prompt: "fix it", reply: "fixed" }],
    });
    assert.equal(client.startCalls.at(-1)?.cwd, "/work/app");
    const sent = client.sent.at(-1)!;
    assert.match(sent.text, /Old work/);
    assert.match(sent.text, /fix it/);
    assert.equal(sent.displayText, 'Resumed "Old work" (1 turn)');
    stop();
  });

  it("checks a thread's edited files and hands back the report", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.diagnoseResult = { checked: 2, skipped: [], issues: [{ file: "bad.js", line: 1, message: "boom", tool: "node" }] };
    const report = await controller.diagnoseFiles("s1", ["bad.js", "good.json"]);
    assert.deepEqual(report, client.diagnoseResult);
    assert.deepEqual(client.diagnoses, [{ cwd: "/work/app", paths: ["bad.js", "good.json"] }]);
    stop();
  });

  it("runs terminal commands into the thread's shell runs", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.runCommand("s1", "ls -la"), true);
    const runs = controller.store.get().threads["s1"]?.shellRuns ?? [];
    assert.equal(runs.length, 1);
    assert.equal(runs[0]?.command, "ls -la");
    assert.equal(runs[0]?.output, "ran ls -la");
    stop();
  });

  it("asks Muse to review the thread's edited files", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.reviewChanges("s1", ["src/a.ts", "src/b.ts"]), true);
    const sent = client.sent.at(-1)!;
    assert.ok(sent.text.includes("Review these changed files"));
    assert.ok(sent.text.includes("- src/a.ts") && sent.text.includes("- src/b.ts"));
    assert.equal(await controller.reviewChanges("s1", []), false);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Nothing to review");
    stop();
  });

  it("checks nothing when the thread edited no files", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.diagnoseFiles("s1", []), null);
    assert.deepEqual(client.diagnoses, []);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Nothing to check");
    stop();
  });

  it("toasts when checking files fails", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.diagnoseError = new Error("daemon away");
    assert.equal(await controller.diagnoseFiles("s1", ["a.js"]), null);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not check the files");
    stop();
  });

  it("frames plain prompts with the thread's task mode", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.setTaskMode("s1", "plan");
    assert.equal(await controller.send("fix the footer"), true);
    const sent = client.sent.at(-1)!;
    assert.match(sent.text, /^MODE: You are in READ-ONLY PLANNING mode\./);
    assert.ok(sent.text.includes("fix the footer"));
    assert.equal(sent.displayText, "fix the footer", "the transcript keeps the clean text");
    stop();
  });

  it("leaves raw and slash sends unframed", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.setTaskMode("s1", "debug");
    assert.equal(await controller.send("exact bytes", { raw: true }), true);
    assert.equal(client.sent.at(-1)?.text, "exact bytes");
    assert.equal(await controller.send("/compact"), true);
    assert.ok(client.actions.includes("compact"));
    assert.ok(client.sent.every((s) => !s.text.startsWith("MODE:")), "no framing leaks into commands");
    stop();
  });

  it("deletes a thread and leaves it when it is open", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.deleteThread("s1");
    const state = controller.store.get();
    assert.deepEqual(client.deleted, ["s1"]);
    assert.equal(state.sessions["s1"], undefined);
    assert.equal(state.threads["s1"], undefined);
    assert.deepEqual(state.route, { kind: "new", cwd: "/work/app" });
    assert.equal(state.toasts.at(-1)?.title, "Thread deleted");
    stop();
  });

  it("routes a plain prompt through its folder skill", async () => {
    const client = new FakeClient();
    client.skills = [
      {
        id: "folder:docker",
        name: "docker",
        displayName: "docker",
        description: "Build and run containers",
        shortDescription: null,
        scope: "folder",
        activation: "user-invocable-only",
      },
    ];
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    assert.equal(await controller.send("rebuild the docker images"), true);
    const sent = client.sent.at(-1)!;
    assert.ok(sent.text.includes('<skill-body id="folder:docker">'), "the body rides along");
    assert.ok(sent.text.includes("Instructions for folder:docker."));
    assert.equal(sent.displayText, "rebuild the docker images");
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Applied skill: docker");
    stop();
  });

  it("honors a session skill allowlist: excluded skills neither route nor list", async () => {
    const client = new FakeClient();
    client.skills = [
      {
        id: "folder:docker",
        name: "docker",
        displayName: "docker",
        description: "Build and run containers",
        shortDescription: null,
        scope: "folder",
        activation: "user-invocable-only",
      },
    ];
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    await controller.setSessionSkillSelection("s1", []);
    await controller.send("rebuild the docker images");
    const excluded = client.sent.at(-1)!;
    assert.ok(!excluded.text.includes("skill-body"), "an excluded skill does not auto-apply");
    assert.ok(!excluded.text.includes("Build and run containers"), "nor ride in the library list");

    await controller.setSessionSkillSelection("s1", ["folder:docker"]);
    await controller.send("rebuild the docker images");
    assert.ok(client.sent.at(-1)?.text.includes('<skill-body id="folder:docker">'), "allowed again, it routes");
    stop();
  });

  it("leaves the prompt alone when routing is off, unmatched, or the body fails", async () => {
    const client = new FakeClient();
    client.skills = [
      {
        id: "folder:docker",
        name: "docker",
        displayName: "docker",
        description: "Build and run containers",
        shortDescription: null,
        scope: "folder",
        activation: "user-invocable-only",
      },
    ];
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    await controller.send("what is the capital of France");
    assert.ok(!client.sent.at(-1)?.text.includes("skill-body"), "no match, no routing");

    controller.setPrefs({ skillRouting: false });
    await controller.send("rebuild the docker images");
    assert.ok(!client.sent.at(-1)?.text.includes("skill-body"), "routing off");

    controller.setPrefs({ skillRouting: true });
    client.skillBodyError = new Error("gone");
    await controller.send("rebuild the docker images");
    const fellBack = client.sent.at(-1)!;
    assert.ok(!fellBack.text.includes("skill-body"), "a failed body falls through");
    assert.ok(fellBack.text.includes("rebuild the docker images"));
    stop();
  });

  it("sends to the thread it started in when the user switches mid-flight", async () => {
    const client = new FakeClient();
    client.listSessions = async () => [SESSION, { ...SESSION, sessionId: "s2", title: "Other" }];
    client.skills = [
      {
        id: "folder:docker",
        name: "docker",
        displayName: "docker",
        description: "Build and run containers",
        shortDescription: null,
        scope: "folder",
        activation: "user-invocable-only",
      },
    ];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const body = client.skillBody.bind(client);
    client.skillBody = (async (...args: [string, string]) => {
      await gate;
      return body(...args);
    }) as typeof client.skillBody;
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    const sending = controller.send("rebuild the docker images");
    await settle();
    controller.openThread("s2");
    release();
    assert.equal(await sending, true);
    assert.equal(client.sent.at(-1)?.sessionId, "s1", "the send stays where it began");
    assert.ok(controller.store.get().threads["s1"]!.fold.echoes.some((e) => e.text.includes("rebuild the docker images")));
    assert.equal(controller.store.get().threads["s2"]?.fold.echoes.length ?? 0, 0, "the new thread stays clean");
    stop();
  });

  it("starts the new thread where the send began", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client, "");
    controller.navigate({ kind: "new", cwd: "/work/app" });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const start = client.startSession.bind(client);
    client.startSession = (async (...args: [string, { approvalMode?: string; modelId?: string; accountId?: string | null }?]) => {
      await gate;
      await start(...args);
      return { ...SESSION, sessionId: "s9", title: "Fresh" };
    }) as typeof client.startSession;
    const sending = controller.send("hello fresh thread");
    await settle();
    controller.openThread("s1");
    release();
    assert.equal(await sending, true);
    assert.equal(client.startCalls.at(-1)?.cwd, "/work/app", "a new thread starts, nothing hijacks s1");
    assert.ok(
      !(controller.store.get().threads["s1"]?.fold.echoes ?? []).some((e) => e.text.includes("hello fresh thread")),
      "s1 never sees it",
    );
    assert.ok(
      (controller.store.get().threads["s9"]?.fold.echoes ?? []).some((e) => e.text.includes("hello fresh thread")),
      "the fresh thread carries it",
    );
    stop();
  });

  it("queues the send instantly and delivers where it began", async () => {
    const client = new FakeClient();
    client.listSessions = async () => [SESSION, { ...SESSION, sessionId: "s2", title: "Other" }];
    const { controller, stop } = await started(client);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sendTurn = client.sendTurn.bind(client);
    client.sendTurn = (async (...args: Parameters<typeof client.sendTurn>) => {
      await gate;
      return sendTurn(...args);
    }) as typeof client.sendTurn;
    const done = controller.queueSend("s1", "hello from s1", { cwd: "/work/app" });
    assert.ok(
      controller.store.get().threads["s1"]!.fold.echoes.some((e) => e.text === "hello from s1"),
      "the echo lands before any await",
    );
    controller.openThread("s2");
    release();
    assert.equal(await done, true);
    assert.equal(client.sent.at(-1)?.sessionId, "s1", "the switch mid-flight changes nothing");
    assert.equal(client.sent.at(-1)?.displayText, "hello from s1");
    assert.equal(controller.store.get().threads["s2"]?.fold.echoes.length ?? 0, 0, "the new thread stays clean");
    stop();
  });

  it("shows the queued row while a turn runs", async () => {
    const client = new FakeClient();
    client.transcript = async () => load({ msp: { status: "running", activeTurnId: "t1", modelId: null, approvalMode: null, workspaceRoot: null, turnCount: 3 } });
    client.sendResult = async () => ({ turnId: "t2", disposition: "queued" });
    const { controller, stop } = await started(client);
    const done = controller.queueSend("s1", "behind the turn", { cwd: "/work/app" });
    assert.equal(controller.store.get().threads["s1"]!.fold.echoes.at(-1)?.disposition, "queued");
    assert.equal(await done, true);
    assert.equal(client.sent.at(-1)?.ifBusy, "queue");
    stop();
  });

  it("sends rapid queueSends in order, and double submits once", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const first = controller.queueSend("s1", "one", { cwd: "/work/app" });
    const second = controller.queueSend("s1", "two", { cwd: "/work/app" });
    const dup = controller.queueSend("s1", "two", { cwd: "/work/app" });
    assert.deepEqual(
      controller.store.get().threads["s1"]!.fold.echoes.map((e) => e.text),
      ["one", "two"],
      "the duplicate leaves no second echo",
    );
    assert.deepEqual([await first, await second, await dup], [true, true, true]);
    assert.deepEqual(client.sent.map((s) => s.displayText ?? s.text), ["one", "two"]);
    stop();
  });

  it("hands the text back when a queued send fails", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.sendTurn = (async () => {
      throw new Error("daemon away");
    }) as typeof client.sendTurn;
    assert.equal(await controller.queueSend("s1", "hello again", { cwd: "/work/app" }), false);
    assert.equal(controller.store.get().threads["s1"]!.fold.echoes.some((e) => e.text === "hello again"), false, "no orphan echo");
    assert.equal(controller.store.get().draftHandoff?.key, "s1");
    assert.equal(controller.store.get().draftHandoff?.text, "hello again");
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Message not sent");
    stop();
  });

  it("skips delivery when the queued echo was lifted first", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sendTurn = client.sendTurn.bind(client);
    client.sendTurn = (async (...args: Parameters<typeof client.sendTurn>) => {
      await gate;
      return sendTurn(...args);
    }) as typeof client.sendTurn;
    const done = controller.queueSend("s1", "lift me", { cwd: "/work/app" });
    const echo = controller.store.get().threads["s1"]!.fold.echoes.find((e) => e.text === "lift me")!;
    await controller.unqueue("s1", echo);
    release();
    assert.equal(await done, true, "taken by the reorder path, nothing left to do");
    assert.equal(client.sent.length, 0, "no duplicate send");
    stop();
  });

  it("skips when the queued echo lifts mid-send", async () => {
    const client = new FakeClient();
    client.skills = [
      {
        id: "folder:docker",
        name: "docker",
        displayName: "docker",
        description: "Build and run containers",
        shortDescription: null,
        scope: "folder",
        activation: "user-invocable-only",
      },
    ];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const body = client.skillBody.bind(client);
    client.skillBody = (async (...args: [string, string]) => {
      await gate;
      return body(...args);
    }) as typeof client.skillBody;
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    const done = controller.queueSend("s1", "rebuild the docker images", { cwd: "/work/app" });
    await settle();
    await settle();
    const echo = controller.store.get().threads["s1"]!.fold.echoes.find((e) => e.text.includes("rebuild the docker"))!;
    await controller.unqueue("s1", echo);
    release();
    assert.equal(await done, true);
    assert.equal(client.sent.length, 0, "the lifted row never sends");
    stop();
  });

  it("sends chips as-is while composer sends resolve mentions", async () => {
    const chip = new FakeClient();
    const chipCtl = await started(chip);
    let chipReads = 0;
    const chipRead = chip.readFile.bind(chip);
    chip.readFile = (async (...args: Parameters<typeof chip.readFile>) => {
      chipReads += 1;
      return chipRead(...args);
    }) as typeof chip.readFile;
    assert.equal(await chipCtl.controller.queueSend("s1", "Check src/app.js next", { cwd: null }), true);
    assert.equal(chipReads, 0, "a chip sends exactly as written");
    assert.equal(chip.sent.at(-1)?.sessionId, "s1");
    chipCtl.stop();

    const composer = new FakeClient();
    const composerCtl = await started(composer);
    let composerReads = 0;
    const composerRead = composer.readFile.bind(composer);
    composer.readFile = (async (...args: Parameters<typeof composer.readFile>) => {
      composerReads += 1;
      return composerRead(...args);
    }) as typeof composer.readFile;
    assert.equal(await composerCtl.controller.queueSend("s1", "Check src/app.js next", { cwd: "/work/app" }), true);
    assert.ok(composerReads > 0, "composer sends resolve bare paths");
    assert.ok(composer.sent.at(-1)?.text.includes("src/app.js"));
    composerCtl.stop();
  });

  it("delivers a send onto its queued echo instead of doubling it", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const done = controller.queueSend("s1", "single echo", { cwd: "/work/app" });
    assert.equal(await done, true);
    assert.deepEqual(
      controller.store.get().threads["s1"]!.fold.echoes.map((e) => e.text),
      ["single echo"],
    );
    stop();
  });

  it("installs Muse, then takes the re-probed environment", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(await controller.installMuse(), true);
    assert.equal(client.installCalls, 1);
    assert.equal(controller.store.get().env?.museFound, true);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Muse installed");
    client.installError = new Error("no network");
    assert.equal(await controller.installMuse(), false);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not install Muse");
    stop();
  });

  it("cancels a tracked operation from its progress toast", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.installMuse = (opts?: { signal?: AbortSignal }) =>
      new Promise<never>((_, reject) => {
        opts?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    const pending = controller.installMuse();
    await settle();
    await settle();
    const progress = controller.store.get().toasts.at(-1);
    assert.equal(progress?.title, "Installing Muse");
    assert.equal(progress?.busy, true);
    assert.equal(progress?.action?.label, "Cancel");
    progress?.action?.run();
    assert.equal(await pending, false);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Stopped installing Muse");
    stop();
  });

  it("stops waiting for tracked work that ignores the cancel signal", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.installMuse = () => new Promise<never>(() => {});
    const pending = controller.installMuse();
    await settle();
    await settle();
    const progress = controller.store.get().toasts.at(-1);
    assert.equal(progress?.action?.label, "Cancel");
    progress?.action?.run();
    const done = await Promise.race([pending.then(() => "settled"), settle().then(() => settle()).then(() => "stuck")]);
    assert.equal(done, "settled", "cancel returns at once instead of waiting out the work");
    assert.equal(await pending, false);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Stopped installing Muse");
    stop();
  });

  it("manages MCP servers", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.loadMcpServers();
    assert.deepEqual(controller.store.get().mcpServers, []);
    await controller.addMcpServer({ name: "github", url: "https://mcp.github.com/mcp" });
    await controller.addMcpServer({ name: "sqlite", command: "uvx", args: ["mcp-server-sqlite"] });
    assert.deepEqual(
      controller.store.get().mcpServers?.map((s) => s.name),
      ["github", "sqlite"],
    );
    await controller.removeMcpServer("github");
    assert.deepEqual(
      controller.store.get().mcpServers?.map((s) => s.name),
      ["sqlite"],
    );
    client.mcpError = new Error("daemon away");
    await controller.loadMcpServers();
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not load MCP servers");
    const toasts = controller.store.get().toasts.length;
    client.mcpError = new Error("daemon away");
    await controller.loadMcpServers(true);
    assert.equal(controller.store.get().toasts.length, toasts, "a quiet load fails silently for status lines");
    stop();
  });

  it("manages schedules", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.loadSchedules();
    assert.deepEqual(controller.store.get().schedules, []);
    await controller.addSchedule({ sessionId: "s1", prompt: "Morning standup", time: "09:00" });
    await controller.addSchedule({ sessionId: "s1", prompt: "Friday review", time: "17:00", days: [5] });
    assert.deepEqual(
      controller.store.get().schedules?.map((s) => s.prompt),
      ["Morning standup", "Friday review"],
    );
    const first = controller.store.get().schedules?.[0];
    assert.ok(first);
    await controller.setScheduleEnabled(first.id, false);
    assert.equal(controller.store.get().schedules?.[0]?.enabled, false);
    await controller.removeSchedule(first.id);
    assert.deepEqual(
      controller.store.get().schedules?.map((s) => s.prompt),
      ["Friday review"],
    );
    stop();
  });

  it("keeps and drops skill folders", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.loadSkillFolders();
    assert.deepEqual(controller.store.get().skillFolders?.folders, []);
    await controller.addSkillFolder("D:/skills");
    assert.deepEqual(controller.store.get().skillFolders?.folders, ["D:/skills"]);
    await controller.removeSkillFolder("D:/skills");
    assert.deepEqual(controller.store.get().skillFolders?.folders, []);
    client.skillFolderError = new Error("daemon away");
    await controller.loadSkillFolders();
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not load skill folders");
    stop();
  });

  it("restores the thread when deleting fails", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.deleteError = new Error("daemon away");
    await controller.deleteThread("s1");
    const state = controller.store.get();
    assert.ok(state.sessions["s1"], "the thread is back");
    assert.ok(state.threads["s1"], "with its transcript");
    assert.equal(state.toasts.at(-1)?.title, "Could not delete the thread");
    stop();
  });

  it("saves, replaces and deletes prompt templates", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.saveTemplate("  ", "text");
    controller.saveTemplate("name", "  ");
    assert.deepEqual(controller.store.get().prefs.templates, [], "blank names and texts are refused");
    controller.saveTemplate("Review", "Review this diff");
    controller.saveTemplate("review", "Review this diff carefully");
    assert.deepEqual(controller.store.get().prefs.templates, [{ name: "review", text: "Review this diff carefully" }]);
    controller.deleteTemplate("review");
    assert.deepEqual(controller.store.get().prefs.templates, []);
    stop();
  });

  it("polishes a draft, refuses empties and second runs, and toasts failures", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.polishResult = "Fix the footer.";
    assert.equal(await controller.polishDraftText("  fix   the footer ", "tighten"), "Fix the footer.");
    assert.deepEqual(client.polished, [{ text: "  fix   the footer ", mode: "tighten" }]);
    assert.equal(await controller.polishDraftText("   ", "tone"), null, "nothing to rewrite");
    assert.deepEqual(client.polished.length, 1);
    const first = controller.polishDraftText("one", "tone");
    assert.equal(await controller.polishDraftText("two", "tone"), null, "a second run while busy");
    assert.equal(await first, "Fix the footer.");
    client.polishError = new Error("model away");
    assert.equal(await controller.polishDraftText("try again", "expand"), null);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Could not polish the draft");
    stop();
  });

  it("holds a prompt and sends it at its time", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const id = controller.scheduleSend("s1", "  later gator ", Date.now() + 60_000);
    assert.ok(id);
    assert.deepEqual(
      controller.store.get().prefs.scheduledSends.map((s) => [s.sessionId, s.text]),
      [["s1", "later gator"]],
    );
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Sending in a minute");
    await settle();
    await settle();
    assert.equal(client.sent.at(-1)?.displayText ?? client.sent.at(-1)?.text, "later gator");
    assert.deepEqual(controller.store.get().prefs.scheduledSends, [], "fired sends are forgotten");
    stop();
  });

  it("hands a failed scheduled send back to the composer", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.scheduleSend("s1", "held for later", Date.now() + 60_000);
    // The thread unloads before the timer fires: sessions still know it, threads do not.
    // Synchronous, so it lands before the collapsed 0ms timer either way.
    controller.store.set((s) => {
      const threads = { ...s.threads };
      delete threads["s1"];
      return { ...s, threads };
    });
    // One macrotask lets the 0ms timer fire then microtasks only: settle() would let the toast expire first.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await flushMicrotasks(50);
    assert.deepEqual(controller.store.get().prefs.scheduledSends, [], "still forgotten, never double-fired");
    assert.equal(client.sent.length, 0);
    assert.equal(controller.store.get().draftHandoff?.key, "s1");
    assert.equal(controller.store.get().draftHandoff?.text, "held for later");
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Scheduled send kept in the composer");
    stop();
  });

  it("cancels a waiting send before its time", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    // Park the timer: the test platform fires scheduled work at once.
    const backdoor = controller as unknown as { platform: { schedule: (fn: () => void, ms: number) => unknown } };
    const real = backdoor.platform.schedule;
    const held: { fn: (() => void) | null } = { fn: null };
    backdoor.platform.schedule = (fn: () => void) => {
      held.fn = fn;
      return 1;
    };
    try {
      const id = controller.scheduleSend("s1", "never mind", Date.now() + 60_000)!;
      controller.cancelScheduledSend(id);
      assert.deepEqual(controller.store.get().prefs.scheduledSends, []);
      assert.equal(controller.store.get().toasts.at(-1)?.title, "Scheduled send cancelled");
      assert.ok(held.fn, "the timer was armed, then cancelled");
      held.fn();
      await settle();
      assert.equal(client.sent.length, 0, "cancelled sends never fire");
    } finally {
      backdoor.platform.schedule = real;
    }
    stop();
  });

  it("refuses empty, homeless and past-due schedules", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(controller.scheduleSend("s1", "   ", Date.now() + 60_000), null);
    assert.equal(controller.scheduleSend("nope", "x", Date.now() + 60_000), null);
    assert.equal(controller.scheduleSend("s1", "x", Date.now() - 1_000), null);
    assert.equal(controller.store.get().toasts.at(-1)?.title, "Pick a time in the future");
    assert.deepEqual(controller.store.get().prefs.scheduledSends, []);
    stop();
  });

  it("re-arms waiting sends on boot, firing the overdue and dropping the ancient", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const now = Date.now();
    controller.setPrefs({
      scheduledSends: [
        { id: "future", sessionId: "s1", text: "coming up", at: now + 60_000 },
        { id: "recent", sessionId: "s1", text: "just missed", at: now - 60_000 },
        { id: "ancient", sessionId: "s1", text: "long gone", at: now - 13 * 3_600_000 },
      ],
    });
    controller.rearmScheduledSends();
    // Toasts dismiss themselves on the test platform's instant timers: read them before settling.
    assert.ok(
      controller.store.get().toasts.some((t) => t.title === "A scheduled send expired"),
      "the drop is announced",
    );
    await settle();
    await settle();
    const sent = client.sent.map((s) => s.displayText ?? s.text);
    assert.ok(sent.includes("coming up") && sent.includes("just missed"), "future and recent-overdue both go");
    assert.ok(!sent.includes("long gone"), "the ancient one stays dropped");
    assert.deepEqual(controller.store.get().prefs.scheduledSends, []);
    stop();
  });

  it("falls back to the default mode and lets threads opt out", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(controller.taskMode("s1"), "build");
    controller.setTaskMode(null, "research");
    assert.equal(controller.taskMode("s1"), "research");
    assert.equal(controller.taskMode("nope"), "research");
    controller.setTaskMode("s1", "debug");
    assert.equal(controller.taskMode("s1"), "debug");
    assert.equal(controller.store.get().prefs.defaultTaskMode, "research", "the default is untouched");
    stop();
  });

  it("rolls back to a message by forking through its turn", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    // Opening the branch loads its transcript, which carries the branch's own summary.
    client.transcript = async () => load({ session: { ...SESSION, sessionId: "s2", title: "Probe (rollback)" } });
    assert.equal(await controller.rollbackTo("s1", "t1"), true);
    assert.ok(client.actions.includes("fork:s1:t1"));
    const state = controller.store.get();
    assert.deepEqual(state.route, { kind: "thread", sessionId: "s2" });
    assert.equal(state.sessions["s2"]?.title, "Probe (rollback)");
    assert.ok(state.sessions["s1"], "the original thread stays");
    assert.equal(state.toasts.at(-1)?.title, "Rolled back to that message");
    stop();
  });

  it("says so instead of silently dropping a second rollback", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.transcript = async () => load({ session: { ...SESSION, sessionId: "s2", title: "Probe (rollback)" } });
    const first = controller.rollbackTo("s1", "t1");
    assert.equal(await controller.rollbackTo("s1", "t1"), false);
    assert.ok(
      controller.store.get().toasts.some((t) => t.title === "A rollback is already running"),
      "the refused attempt toasts",
    );
    assert.equal(await first, true);
    stop();
  });

  it("explains when a turn cannot be cut at", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.forkError = new MuseCodeIconError("bad boundary", 409, "forkBoundaryInvalid");
    assert.equal(await controller.rollbackTo("s1", "t9"), false);
    assert.match(controller.store.get().toasts.at(-1)?.detail ?? "", /still running/);
    stop();
  });

  it("opens a side chat beside the thread and switches to it", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const parentMode = controller.store.get().threads["s1"]?.fold.meta.approvalMode ?? controller.store.get().prefs.defaultMode;
    client.transcript = async () => load({ session: { ...SESSION, sessionId: "s3", title: "Probe (side chat)", sideOf: "s1" } });
    assert.equal(await controller.send("/side"), true);
    const state = controller.store.get();
    assert.ok(client.actions.includes("side:s1"));
    assert.deepEqual(state.route, { kind: "thread", sessionId: "s3" });
    assert.equal(state.sessions["s3"]?.sideOf, "s1");
    // Muse opens side chats in full access; the side chat gets its thread's mode instead.
    assert.deepEqual(client.approvalModes.at(-1), { sessionId: "s3", mode: parentMode });
    stop();
  });

  it("sends nothing into a side chat whose permissions could not be set", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.approvalModeFailFor.add("s3");
    client.transcript = async () => load({ session: { ...SESSION, sessionId: "s3", title: "Probe (side chat)", sideOf: "s1" } });
    const before = client.sent.length;
    assert.equal(await controller.send("/side run the migration"), true);
    assert.equal(client.sent.length, before, "the message is not sent");
    assert.deepEqual(controller.store.get().route, { kind: "thread", sessionId: "s3" });
    assert.equal(controller.store.get().toasts.at(-1)?.title, "The side chat may run tools without asking");
    stop();
  });

  it("sends the text after /side into the new side chat", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.transcript = async () => load({ session: { ...SESSION, sessionId: "s3", title: "Probe (side chat)", sideOf: "s1" } });
    assert.equal(await controller.send("/side what does this regex do?"), true);
    assert.equal(client.sent.at(-1)?.sessionId, "s3");
    assert.equal(client.sent.at(-1)?.text, "what does this regex do?");
    stop();
  });

  it("walks interface zoom through its fixed steps and back to 100%", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const zoom = () => controller.store.get().prefs.zoom;
    assert.equal(zoom(), 1);
    controller.zoomIn();
    assert.equal(zoom(), 1.1);
    controller.zoomIn();
    assert.equal(zoom(), 1.2);
    controller.zoomOut();
    controller.zoomOut();
    assert.equal(zoom(), 1);
    controller.zoomOut();
    assert.equal(zoom(), 0.9);
    controller.resetZoom();
    assert.equal(zoom(), 1);
    stop();
  });

  it("flips row density between comfortable and compact", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(controller.store.get().prefs.density, "comfortable");
    controller.toggleDensity();
    assert.equal(controller.store.get().prefs.density, "compact");
    controller.toggleDensity();
    assert.equal(controller.store.get().prefs.density, "comfortable");
    stop();
  });

  it("clamps interface zoom to its ends and drops malformed saved values", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.setZoom(5);
    assert.equal(controller.store.get().prefs.zoom, ZOOM_MAX);
    controller.zoomIn();
    assert.equal(controller.store.get().prefs.zoom, ZOOM_MAX);
    controller.setZoom(0.05);
    assert.equal(controller.store.get().prefs.zoom, ZOOM_MIN);
    controller.zoomOut();
    assert.equal(controller.store.get().prefs.zoom, ZOOM_MIN);
    controller.setZoom(1.234);
    assert.equal(controller.store.get().prefs.zoom, 1.23);
    stop();
    const revived = new MuseCodeIconController(client, { ...platform(), loadPrefs: () => ({ zoom: 99 }) });
    assert.equal(revived.store.get().prefs.zoom, 1);
  });

  it("returns from settings and usage to the thread they were opened from", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.navigate({ kind: "settings" });
    assert.deepEqual(controller.store.get().route, { kind: "settings" });
    controller.goBack();
    assert.deepEqual(controller.store.get().route, { kind: "thread", sessionId: "s1" });
    controller.navigate({ kind: "usage" });
    // Moving between the two pages keeps the thread as the way back, not the other page.
    controller.navigate({ kind: "settings" });
    controller.goBack();
    assert.deepEqual(controller.store.get().route, { kind: "thread", sessionId: "s1" });
    stop();
  });

  it("returns from settings to a fresh-thread route", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client, "");
    controller.newThread();
    assert.deepEqual(controller.store.get().route, { kind: "new", cwd: "/work/app" });
    controller.navigate({ kind: "settings" });
    controller.goBack();
    assert.deepEqual(controller.store.get().route, { kind: "new", cwd: "/work/app" });
    stop();
  });

  it("falls back to home when there is nowhere to go back to", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client, "#/settings");
    assert.deepEqual(controller.store.get().route, { kind: "settings" });
    controller.goBack();
    assert.deepEqual(controller.store.get().route, { kind: "home" });
    stop();
  });

  it("falls back to home when the return thread is gone", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    controller.navigate({ kind: "settings" });
    await controller.archive("s1");
    controller.goBack();
    assert.deepEqual(controller.store.get().route, { kind: "home" });
    stop();
  });

  it("pins and unpins a thread, restoring it when the save fails", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    const patches: unknown[] = [];
    client.updateSession = async (_sessionId?: string, patch?: { pinned?: boolean }) => {
      patches.push(patch);
      return { ...SESSION, ...patch };
    };
    await controller.toggleThreadPin("s1");
    assert.equal(controller.store.get().sessions["s1"]?.pinned, true);
    assert.deepEqual(patches, [{ pinned: true }]);
    await controller.toggleThreadPin("s1");
    assert.equal(controller.store.get().sessions["s1"]?.pinned, false);
    client.updateSession = async () => {
      throw new Error("daemon away");
    };
    await controller.toggleThreadPin("s1");
    assert.equal(controller.store.get().sessions["s1"]?.pinned, false, "a failed pin rolls back");
    assert.ok(controller.store.get().toasts.some((t) => t.tone === "error"));
    stop();
  });
});

describe("staleThreadReason", () => {
  const NOW = 1_000_000;

  it("leaves idle threads alone", () => {
    assert.equal(staleThreadReason(null, null, NOW - 60_000, NOW), null);
    assert.equal(staleThreadReason(null, "t1", NOW - 600_000, NOW), null);
  });

  it("leaves threads without an applied stamp alone", () => {
    assert.equal(staleThreadReason("t1", null, null, NOW), null);
  });

  it("reloads a fold still showing a turn the server finished", () => {
    assert.equal(staleThreadReason("t1", null, NOW - 30_000, NOW), null);
    assert.equal(staleThreadReason("t1", null, NOW - 30_001, NOW), "diverged");
    assert.equal(staleThreadReason("t1", undefined, NOW - 31_000, NOW), "diverged");
  });

  it("reloads a turn both sides agree is running but silent", () => {
    assert.equal(staleThreadReason("t1", "t1", NOW - 90_000, NOW), null);
    assert.equal(staleThreadReason("t1", "t1", NOW - 90_001, NOW), "quiet");
  });
});

describe("stale thread watchdog", () => {
  function watchPlatform() {
    const base = platform("#/t/s1");
    let now = 1_000_000;
    const timers: ({ fn: () => void; ms: number } | null)[] = [];
    const fake: Platform = {
      ...base,
      now: () => now,
      schedule: (fn: () => void, ms: number) => {
        timers.push({ fn, ms });
        return timers.length - 1;
      },
      cancel: (handle: unknown) => {
        if (typeof handle === "number") {
          timers[handle] = null;
        }
      },
    };
    return {
      fake,
      setNow: (value: number) => {
        now = value;
      },
      runStaleChecks: () => {
        for (const timer of [...timers]) {
          if (timer && timer.ms === 30_000) {
            timer.fn();
          }
        }
      },
    };
  }

  const runningLoad = (): TranscriptLoad =>
    load({
      msp: { status: "running", activeTurnId: "live-1", modelId: "muse-spark-1.3", approvalMode: "onRequest", workspaceRoot: "/work/app", turnCount: 4 },
      events: [...historyEvents, { method: "turn/started", params: { turnId: "live-1" }, at: 1 }],
    });

  async function startedWatching(client: FakeClient) {
    const watch = watchPlatform();
    const controller = new MuseCodeIconController(client, watch.fake);
    const stop = controller.start();
    await settle();
    await settle();
    return { controller, stop, ...watch };
  }

  it("reloads a thread whose ending never landed", async () => {
    const client = new FakeClient();
    let loads = 0;
    client.transcript = async () => {
      loads += 1;
      return runningLoad();
    };
    const { stop, setNow, runStaleChecks } = await startedWatching(client);
    assert.equal(loads, 1);
    runStaleChecks();
    assert.equal(loads, 1, "a thread that just applied anything is left alone");
    setNow(1_000_000 + 31_000);
    runStaleChecks();
    await settle();
    await settle();
    assert.equal(loads, 2, "a fold still showing a finished turn reloads from history");
    runStaleChecks();
    assert.equal(loads, 2, "a fresh reload is not reloaded again at once");
    setNow(1_000_000 + 62_000);
    runStaleChecks();
    await settle();
    await settle();
    assert.equal(loads, 3, "a thread that stays silent is retried once per grace period");
    setNow(1_000_000 + 93_000);
    runStaleChecks();
    await settle();
    await settle();
    assert.equal(loads, 3, "a turn history never finishes stops being refetched");
    stop();
  });

  it("leaves a turn alone while it waits on the user, however long that takes (#54)", async () => {
    const client = new FakeClient();
    let loads = 0;
    client.transcript = async () => {
      loads += 1;
      return load({
        msp: { status: "running", activeTurnId: "live-1", modelId: "muse-spark-1.3", approvalMode: "onRequest", workspaceRoot: "/work/app", turnCount: 4 },
        events: [...historyEvents, { method: "turn/started", params: { turnId: "live-1" }, at: 1 }],
        // On load the server's pending set is what the fold trusts, not the event log.
        pending: {
          approvals: [],
          userInputs: [{ userInputId: "q1", turnId: "live-1", questions: [{ question: "Which one?", options: [] }] } as unknown as UserInputRequest],
        },
      });
    };
    const { controller, stop, setNow, runStaleChecks } = await startedWatching(client);
    assert.equal(loads, 1);
    for (const minutes of [2, 5, 10, 30]) {
      setNow(1_000_000 + minutes * 60_000);
      runStaleChecks();
      await settle();
      await settle();
    }
    assert.equal(loads, 1, "a question left unanswered for half an hour is never reloaded");
    assert.equal(controller.store.get().threads["s1"]?.stalled, false, "and never reported as stalled");
    stop();
  });

  it("says a thread stalled once the reloads are spent, and retries when asked", async () => {
    const client = new FakeClient();
    let loads = 0;
    client.transcript = async () => {
      loads += 1;
      return runningLoad();
    };
    const { controller, stop, setNow, runStaleChecks } = await startedWatching(client);
    assert.equal(controller.store.get().threads["s1"]?.stalled, false, "nothing is stalled to begin with");

    setNow(1_000_000 + 31_000);
    runStaleChecks();
    await settle();
    await settle();
    setNow(1_000_000 + 62_000);
    runStaleChecks();
    await settle();
    await settle();
    assert.equal(controller.store.get().threads["s1"]?.stalled, false, "still trying, so nothing is said yet");

    setNow(1_000_000 + 93_000);
    runStaleChecks();
    await settle();
    assert.equal(controller.store.get().threads["s1"]?.stalled, true, "out of reloads: the view says so");
    assert.equal(loads, 3, "and stops reloading");

    await controller.retryStalledThread("s1");
    await settle();
    assert.equal(loads, 4, "asking by hand tries again");
    stop();
  });

  it("reloads a turn both sides agree is running but silent", async () => {
    const client = new FakeClient();
    let loads = 0;
    client.transcript = async () => {
      loads += 1;
      return runningLoad();
    };
    const { stop, setNow, runStaleChecks } = await startedWatching(client);
    client.handler?.({
      type: "session-status",
      sessionId: "s1",
      live: { activeTurnId: "live-1", turnStartedAt: null, pendingApprovals: 0, pendingInputs: 0, lastTerminal: null, lastError: null },
    });
    setNow(1_000_000 + 60_000);
    runStaleChecks();
    assert.equal(loads, 1, "a quiet-but-running turn gets a longer grace period");
    setNow(1_000_000 + 91_000);
    runStaleChecks();
    await settle();
    await settle();
    assert.equal(loads, 2);
    stop();
  });

  it("leaves a quiet turn alone for as long as the server confirms it is running", async () => {
    const client = new FakeClient();
    let loads = 0;
    client.transcript = async () => {
      loads += 1;
      return runningLoad();
    };
    const { controller, stop, setNow, runStaleChecks } = await startedWatching(client);
    client.handler?.({
      type: "session-status",
      sessionId: "s1",
      live: { activeTurnId: "live-1", turnStartedAt: null, pendingApprovals: 0, pendingInputs: 0, lastTerminal: null, lastError: null },
    });
    // A long command: nothing to show for it, and the server checking with Muse throughout.
    for (let minutes = 1; minutes <= 8; minutes += 1) {
      setNow(1_000_000 + minutes * 60_000);
      client.handler?.({ type: "feed", sessionId: "s1", activeTurnId: "live-1", at: 1_000_000 + minutes * 60_000 });
      setNow(1_000_000 + minutes * 60_000 + 45_000);
      runStaleChecks();
      await settle();
    }
    assert.equal(loads, 1, "a turn known to be running is never reloaded for being quiet");
    assert.equal(controller.store.get().threads["s1"]?.stalled, false, "and never reported as stalled");

    setNow(1_000_000 + 8 * 60_000 + 91_000);
    runStaleChecks();
    await settle();
    await settle();
    assert.equal(loads, 2, "once the confirmations stop, quiet means what it used to");
    stop();
  });

  it("does not take a confirmation of some other turn as news of this one", async () => {
    const client = new FakeClient();
    let loads = 0;
    client.transcript = async () => {
      loads += 1;
      return runningLoad();
    };
    const { stop, setNow, runStaleChecks } = await startedWatching(client);
    setNow(1_000_000 + 31_000);
    client.handler?.({ type: "feed", sessionId: "s1", activeTurnId: "live-2", at: 1_000_000 + 31_000 });
    runStaleChecks();
    await settle();
    await settle();
    assert.equal(loads, 2, "the fold shows a turn the server is not vouching for, so it reloads");
    stop();
  });

  it("clears the stalled notice when the server confirms the turn after all", async () => {
    const client = new FakeClient();
    client.transcript = async () => runningLoad();
    const { controller, stop, setNow, runStaleChecks } = await startedWatching(client);
    for (const seconds of [31, 62, 93]) {
      setNow(1_000_000 + seconds * 1_000);
      runStaleChecks();
      await settle();
      await settle();
    }
    assert.equal(controller.store.get().threads["s1"]?.stalled, true);
    client.handler?.({ type: "feed", sessionId: "s1", activeTurnId: "live-1", at: 1_000_000 + 94_000 });
    assert.equal(controller.store.get().threads["s1"]?.stalled, false);
    stop();
  });

  it("turns catch-up on from the stalled notice, and only then reloads the thread", async () => {
    const client = new FakeClient();
    const order: string[] = [];
    client.transcript = async () => {
      order.push(`load with catch-up ${client.feedSettings.catchUp ? "on" : "off"}`);
      return runningLoad();
    };
    const { controller, stop, setNow, runStaleChecks } = await startedWatching(client);
    for (const seconds of [31, 62, 93]) {
      setNow(1_000_000 + seconds * 1_000);
      runStaleChecks();
      await settle();
      await settle();
    }
    assert.equal(controller.store.get().threads["s1"]?.stalled, true);
    order.length = 0;

    await controller.keepThreadLive("s1");
    assert.deepEqual(client.feedCalls, [true]);
    assert.deepEqual(controller.store.get().feedSettings, { catchUp: true });
    assert.deepEqual(order, ["load with catch-up on"], "the server follows a thread from a load made once the mode is on");
    stop();
  });

  it("still reloads from the stalled notice when catch-up could not be switched on", async () => {
    const client = new FakeClient();
    let loads = 0;
    client.transcript = async () => {
      loads += 1;
      return runningLoad();
    };
    const { controller, stop } = await startedWatching(client);
    client.feedError = new Error("daemon away");
    await controller.keepThreadLive("s1");
    assert.deepEqual(controller.store.get().feedSettings, { catchUp: false }, "the switch rolls back");
    assert.equal(loads, 2, "and the reload is the one the Reload button makes");
    stop();
  });

  it("reloads a thread already stalled when catch-up is switched on in Settings", async () => {
    const client = new FakeClient();
    const order: string[] = [];
    client.transcript = async () => {
      order.push(`load with catch-up ${client.feedSettings.catchUp ? "on" : "off"}`);
      return runningLoad();
    };
    const { controller, stop, setNow, runStaleChecks } = await startedWatching(client);
    for (const seconds of [31, 62, 93]) {
      setNow(1_000_000 + seconds * 1_000);
      runStaleChecks();
      await settle();
      await settle();
    }
    assert.equal(controller.store.get().threads["s1"]?.stalled, true, "its reloads are spent, so it would never load again unasked");
    order.length = 0;

    await controller.setCatchUp(true);
    assert.deepEqual(order, ["load with catch-up on"], "the load the server starts following it from");

    await controller.setCatchUp(true);
    assert.deepEqual(order, ["load with catch-up on"], "a switch already on has nothing to pick up");
    stop();
  });

  it("takes the stalled notice down when the thread's events arrive after all", async () => {
    const client = new FakeClient();
    let loads = 0;
    client.transcript = async () => {
      loads += 1;
      return runningLoad();
    };
    const { controller, stop, setNow, runStaleChecks } = await startedWatching(client);
    for (const seconds of [31, 62, 93]) {
      setNow(1_000_000 + seconds * 1_000);
      runStaleChecks();
      await settle();
      await settle();
    }
    assert.equal(controller.store.get().threads["s1"]?.stalled, true);
    assert.equal(loads, 3);

    // Catch-up delivers what push did not. The turn is still running, and visibly moving.
    client.handler?.({
      type: "msp",
      sessionId: "s1",
      method: "item/completed",
      params: { sessionId: "s1", item: { itemId: "late", kind: "agentMessage", revision: 1, status: "completed", text: "still here" } },
      at: 1_000_000 + 94_000,
    });
    controller.flush();
    assert.equal(controller.store.get().threads["s1"]?.fold.activeTurnId, "live-1");
    assert.equal(controller.store.get().threads["s1"]?.stalled, false, "a thread that is receiving updates has not stopped receiving them");

    setNow(1_000_000 + 94_000 + 91_000);
    runStaleChecks();
    await settle();
    await settle();
    assert.equal(loads, 4, "and the turn has its reloads back, should it go quiet again");
    stop();
  });

  it("takes it down as well when what arrives is the turn's ending, after which nothing vouches for the turn", async () => {
    const client = new FakeClient();
    client.transcript = async () => runningLoad();
    const { controller, stop, setNow, runStaleChecks } = await startedWatching(client);
    for (const seconds of [31, 62, 93]) {
      setNow(1_000_000 + seconds * 1_000);
      runStaleChecks();
      await settle();
      await settle();
    }
    assert.equal(controller.store.get().threads["s1"]?.stalled, true);

    // The turn's ending is delivered at last.
    client.handler?.({ type: "msp", sessionId: "s1", method: "turn/completed", params: { sessionId: "s1", turnId: "live-1", terminal: "completed" }, at: 1_000_000 + 94_000 });
    controller.flush();
    assert.equal(controller.store.get().threads["s1"]?.fold.activeTurnId, null);
    assert.equal(controller.store.get().threads["s1"]?.stalled, false);
    stop();
  });

  it("keeps the stalled notice down when the turn is confirmed while a reload is on its way", async () => {
    const client = new FakeClient();
    client.transcript = async () => runningLoad();
    const { controller, stop, setNow, runStaleChecks } = await startedWatching(client);
    for (const seconds of [31, 62, 93]) {
      setNow(1_000_000 + seconds * 1_000);
      runStaleChecks();
      await settle();
      await settle();
    }
    assert.equal(controller.store.get().threads["s1"]?.stalled, true);

    let resolve!: (value: TranscriptLoad) => void;
    client.transcript = () => new Promise<TranscriptLoad>((r) => (resolve = r));
    const reload = controller.retryStalledThread("s1");
    await settle();
    client.handler?.({ type: "feed", sessionId: "s1", activeTurnId: "live-1", at: 1_000_000 + 94_000 });
    assert.equal(controller.store.get().threads["s1"]?.stalled, false);

    // History lands with the turn still running, as the confirmation said it was.
    resolve(runningLoad());
    await reload;
    assert.equal(controller.store.get().threads["s1"]?.load, "ready");
    assert.equal(controller.store.get().threads["s1"]?.stalled, false, "what the load found before the confirmation does not put the notice back");
    stop();
  });

  it("reloads a thread mid-turn that is not the open one when the event stream comes back", async () => {
    const client = new FakeClient();
    let loads = 0;
    client.transcript = async () => {
      loads += 1;
      return runningLoad();
    };
    const { controller, stop } = await startedWatching(client);
    controller.navigate({ kind: "home" });
    assert.equal(loads, 1);

    client.handler?.({ type: "connection", state: "lost" });
    client.handler?.({ type: "hello", version: "0.21.0" });
    await settle();
    await settle();
    assert.equal(loads, 2, "what was sent while the stream was down is filled in from history, not left to a quiet reload a confirmed turn never gets");
    stop();
  });

  it("leaves idle threads and threads already loading alone", async () => {
    const client = new FakeClient();
    let loads = 0;
    client.transcript = async () => {
      loads += 1;
      return load();
    };
    const { controller, stop, setNow, runStaleChecks } = await startedWatching(client);
    assert.equal(loads, 1);
    setNow(1_000_000 + 900_000);
    runStaleChecks();
    assert.equal(loads, 1, "an idle thread never reloads itself");

    let resolve!: (value: TranscriptLoad) => void;
    client.transcript = () => {
      loads += 1;
      return new Promise<TranscriptLoad>((r) => (resolve = r));
    };
    const loading = controller.loadThread("s1");
    await settle();
    assert.equal(controller.store.get().threads["s1"]?.load, "loading");
    runStaleChecks();
    resolve(load());
    await loading;
    await settle();
    assert.equal(loads, 2, "a reload never piles onto a load already in flight");
    stop();
  });
});

describe("manual update checks", () => {
  const fakeUpdater = (check: () => Promise<AvailableUpdate | null>): AppUpdater => ({
    currentVersion: async () => "0.23.8",
    check,
    download: async () => {},
    install: async () => {},
    relaunch: async () => {},
    onClose: () => () => {},
  });

  it("toasts when already up to date", async () => {
    const client = new FakeClient();
    const controller = new MuseCodeIconController(client, platform("#/"));
    controller.attachUpdater(fakeUpdater(async () => null));
    const stop = controller.start();
    await settle();
    controller.checkForUpdates();
    await flushMicrotasks(50);
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /You're up to date/);
    stop();
  });

  it("toasts when the check fails", async () => {
    const client = new FakeClient();
    const controller = new MuseCodeIconController(client, platform("#/"));
    controller.attachUpdater(
      fakeUpdater(async () => {
        throw new Error("dns down");
      }),
    );
    const stop = controller.start();
    await settle();
    controller.checkForUpdates();
    await flushMicrotasks(50);
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Update check failed/);
    stop();
  });
});

describe("host banner", () => {
  it("latches on host failure and clears on recovery, without toasting the recovery", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    assert.equal(controller.store.get().hostError, null);
    client.handler?.({ type: "host", key: "k", state: "failed", message: "write EPIPE" });
    assert.equal(controller.store.get().hostError, "write EPIPE");
    const toasts = controller.store.get().toasts.length;
    client.handler?.({ type: "host", key: "k", state: "recovered", message: "Muse is reachable again." });
    assert.equal(controller.store.get().hostError, null);
    assert.equal(controller.store.get().toasts.length, toasts, "recovery clears silently");
    stop();
  });
});

describe("provider variants", () => {
  function providersWithVariant(): ProvidersSnapshot {
    return {
      activeId: "r",
      activeVariant: { routerId: "r", modelId: "o3", variantId: "high" },
      routers: [],
      columns: [
        {
          providerId: "r",
          name: "R",
          kind: "openai-compatible",
          models: [
            {
              id: "o3",
              description: null,
              cost: null,
              contextLimit: null,
              outputLimit: null,
              capabilities: { tools: true, temperature: true, reasoning: true },
              variants: [{ id: "high", label: "High reasoning", effort: "high" }],
            },
          ],
        },
      ],
      metaDefaults: { provider: "meta", model: null },
    };
  }

  it("selects a variant, its effort and its model together", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.providers = providersWithVariant();
    await controller.refreshProviders();
    await controller.selectVariant("r", "o3", "high", "high");
    assert.deepEqual(client.switchedVariants, [{ routerId: "r", modelId: "o3", variantId: "high" }]);
    assert.equal(controller.store.get().prefs.effort, "high");
    assert.equal(controller.store.get().prefs.defaultModelId, "o3");
    assert.deepEqual(controller.store.get().providers?.activeVariant, { routerId: "r", modelId: "o3", variantId: "high" });
    stop();
  });

  it("ignores an unknown variant effort and still selects", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.providers = providersWithVariant();
    await controller.refreshProviders();
    await controller.selectVariant("r", "o3", "high", "turbo-ultra");
    assert.equal(controller.store.get().prefs.defaultModelId, "o3");
    assert.notEqual(controller.store.get().prefs.effort, "turbo-ultra");
    stop();
  });

  it("a plain model pick clears a stale variant", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    client.providers = providersWithVariant();
    await controller.refreshProviders();
    await controller.selectProviderModel("r", "o3");
    assert.deepEqual(client.switchedVariants, [null]);
    assert.equal(controller.store.get().providers?.activeVariant, null);
    assert.equal(controller.store.get().prefs.defaultModelId, "o3");
    stop();
  });
});

describe("skill library list", () => {
  const folder = (name: string, blurb: string): SkillEntry => ({
    id: `folder:${name}`,
    name,
    displayName: name,
    description: blurb,
    shortDescription: blurb,
    scope: "folder",
    activation: "user-invocable-only",
  });

  it("prepends the library on the first send and stays quiet after", async () => {
    const client = new FakeClient();
    client.skills = [folder("docker", "Build and run containers"), folder("python", "Write python code")];
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    await controller.send("what is the capital of France");
    const first = client.sent.at(-1)!;
    assert.match(first.text, /<available_skills>/);
    assert.match(first.text, /- docker: Build and run containers/);
    assert.equal(first.displayText, "what is the capital of France");
    await controller.send("and its population");
    assert.ok(!client.sent.at(-1)?.text.includes("<available_skills"), "unchanged list stays out");
    assert.ok(!client.sent.at(-1)?.text.includes("<available_skills_update>"));
    stop();
  });

  it("sends only the delta when the library changes between sends", async () => {
    const client = new FakeClient();
    client.skills = [folder("docker", "Build and run containers")];
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    await controller.send("first question");
    assert.match(client.sent.at(-1)?.text ?? "", /<available_skills>/);
    client.skills = [folder("docker", "Build, run and ship containers"), folder("python", "Write python code")];
    client.handler?.({ type: "msp", sessionId: "s1", method: "skill/changed", params: { sessionId: "s1" }, at: 1 });
    await settle();
    await settle();
    await controller.send("second question");
    const second = client.sent.at(-1)?.text ?? "";
    assert.ok(!second.includes("<available_skills>"), "no full resend");
    assert.match(second, /<available_skills_update>/);
    assert.match(second, /\+ python: Write python code/);
    assert.match(second, /~ docker: Build, run and ship containers/);
    stop();
  });

  it("lists alongside an applied skill and skips everything when routing is off", async () => {
    const client = new FakeClient();
    client.skills = [folder("docker", "Build and run containers")];
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    await controller.send("rebuild the docker images");
    const applied = client.sent.at(-1)?.text ?? "";
    assert.match(applied, /<available_skills>/);
    assert.match(applied, /<skill-body id="folder:docker">/);
    controller.setPrefs({ skillRouting: false });
    await controller.send("what is the capital of France");
    const plain = client.sent.at(-1)?.text ?? "";
    assert.ok(!plain.includes("<available_skills>"), "routing off sends nothing extra");
    stop();
  });

  it("always lists fully on new threads, whose model context is fresh", async () => {
    const client = new FakeClient();
    client.skills = [folder("docker", "Build and run containers")];
    const { controller, stop } = await started(client, "");
    controller.navigate({ kind: "new", cwd: "/work/app" });
    await controller.loadSkills("/work/app");
    await controller.send("first question");
    assert.match(client.sent.at(-1)?.text ?? "", /<available_skills>/);
    controller.navigate({ kind: "new", cwd: "/work/app" });
    await controller.send("second question");
    assert.match(client.sent.at(-1)?.text ?? "", /<available_skills>/, "a fresh thread is never a delta");
    stop();
  });
});

describe("skill version approvals", () => {
  const folder = (name: string, hash: string | null, scope: SkillEntry["scope"] = "folder"): SkillEntry => ({
    id: `${scope}:${name}`,
    name,
    displayName: name,
    description: `${name} things`,
    shortDescription: `${name} things`,
    scope,
    activation: "user-invocable-only",
    hash,
  });

  it("auto-trusts a local skill on first sight and applies it", async () => {
    const client = new FakeClient();
    client.skills = [folder("docker", "aaa")];
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    await controller.send("rebuild the docker images");
    assert.match(client.sent.at(-1)?.text ?? "", /<skill-body id="folder:docker">/);
    assert.equal(controller.store.get().prefs.approvedSkillVersions["folder:docker"], "aaa");
    stop();
  });

  it("skips a changed skill until its new version is approved", async () => {
    const client = new FakeClient();
    client.skills = [folder("docker", "newhash")];
    const { controller, stop } = await started(client);
    controller.setPrefs({ approvedSkillVersions: { "folder:docker": "oldhash" } });
    await controller.loadSkills("/work/app");
    await controller.send("rebuild the docker images");
    assert.ok(!client.sent.at(-1)?.text.includes("skill-body"), "unapproved change does not apply");
    const toast = controller.store.get().toasts.at(-1)!;
    assert.match(toast.title, /changed/);
    assert.ok(toast.action, "approval rides the toast");
    toast.action!.run();
    assert.equal(controller.store.get().prefs.approvedSkillVersions["folder:docker"], "newhash");
    await controller.send("rebuild the docker images");
    assert.match(client.sent.at(-1)?.text ?? "", /<skill-body id="folder:docker">/);
    stop();
  });

  it("asks once before a remote skill ever applies", async () => {
    const client = new FakeClient();
    client.skills = [folder("helper", "h1", "remote")];
    const { controller, stop } = await started(client);
    await controller.loadSkills("/work/app");
    await controller.send("ask the helper skill");
    assert.ok(!client.sent.at(-1)?.text.includes("skill-body"), "remote skills never auto-trust");
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /helper/);
    stop();
  });
});

describe("skill feeds", () => {
  it("loads, adds and removes feeds, staling skill lists", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.loadSkillFeeds();
    assert.deepEqual(controller.store.get().skillFeeds, []);
    await controller.addSkillFeed("https://example.com/index.json");
    assert.equal(controller.store.get().skillFeeds?.length, 1);
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /feed/i);
    const id = controller.store.get().skillFeeds?.[0]?.id ?? "";
    await controller.removeSkillFeed(id);
    assert.deepEqual(controller.store.get().skillFeeds, []);
    stop();
  });

  it("refreshes a feed in place", async () => {
    const client = new FakeClient();
    const { controller, stop } = await started(client);
    await controller.addSkillFeed("https://example.com/index.json");
    const id = controller.store.get().skillFeeds?.[0]?.id ?? "";
    await controller.refreshSkillFeed(id);
    assert.deepEqual(client.refreshedFeeds, [id]);
    assert.equal(controller.store.get().skillFeeds?.length, 1);
    stop();
  });

  it("ignores blank urls and reports failures", async () => {
    const client = new FakeClient();
    client.skillFeedsError = new Error("down");
    const { controller, stop } = await started(client);
    await controller.addSkillFeed("   ");
    assert.equal(controller.store.get().skillFeeds, null);
    await controller.addSkillFeed("https://example.com/index.json");
    assert.match(controller.store.get().toasts.at(-1)?.title ?? "", /Could not add/);
    stop();
  });
});
