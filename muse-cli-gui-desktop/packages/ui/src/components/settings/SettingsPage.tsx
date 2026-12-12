import { ArrowClockwiseIcon, ArrowLeftIcon, ArrowLineDownIcon, ArrowSquareOutIcon, ArrowsClockwiseIcon, CheckCircleIcon, MinusIcon, PencilSimpleIcon, PlusIcon, ScrollIcon, SignInIcon, TrashIcon, WarningIcon } from "../ui/icons.js";
import { Switch } from "radix-ui";
import { useEffect, useState, type ReactNode } from "react";
import { useApp, useController, useNow } from "../../app/context.js";
import { useOverlayDragProps } from "../../app/frame.js";
import { listVoices, onVoicesChanged, speakText, stopSpeech } from "../../app/speech.js";
import type { VoiceLike } from "../../model/speech.js";
import { modelDisplayName, modelHint } from "../../model/format.js";
import type { MuseCodeIconController } from "../../model/controller.js";
import { CODE_THEMES, ZOOM_MAX, ZOOM_MIN, type AccountLoginState, type CodeTheme, type GroupBy, type ThemePref } from "../../model/store.js";
import type { AccountView, ApprovalMode, ModelOverrideView, ReasoningEffort, RouterKind, RouterStatus, RouterView, RemoteAccessView, TranscriptCacheView } from "../../types.js";
import { LEVELS, MODES } from "../composer/Composer.js";
import { CODE_THEME_LABELS, updateSummary } from "../sidebar/Sidebar.js";
import { Modal } from "../ui/overlays.js";
import { SkillFeedForm, SkillFeedRows, SkillFolderForm, SkillFolderRows } from "../skills/SkillsPanel.js";
import { TopBar } from "../chrome.js";
import { Button, IconButton, MOD, cn } from "../ui/primitives.js";

/** A row's control: one choice out of a few. Scrolls sideways when the row is too narrow to wrap. */
function Pick<T extends string | null>(props: {
  value: T;
  options: readonly { value: T; label: string; hint?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex max-w-full min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain rounded-lg bg-sunken p-0.5 [scrollbar-width:thin]">
      {props.options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          title={option.hint}
          aria-pressed={props.value === option.value}
          disabled={props.disabled}
          onClick={() => props.onChange(option.value)}
          className={cn(
            "h-7 shrink-0 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-40",
            props.value === option.value ? "bg-raised text-fg shadow-btn" : "text-muted hover:text-fg",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Toggle(props: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <Switch.Root
      checked={props.checked}
      onCheckedChange={props.onChange}
      disabled={props.disabled}
      aria-label={props.label}
      className="relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full bg-line-strong outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent"
    >
      <Switch.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-white shadow-[0_1px_2px_oklch(0_0_0/0.3)] transition-transform duration-150 ease-out data-[state=checked]:translate-x-4" />
    </Switch.Root>
  );
}

function Section(props: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-2xs font-semibold tracking-wide text-subtle uppercase">{props.title}</h2>
      <div className="overflow-hidden rounded-2xl bg-raised shadow-card">{props.children}</div>
    </section>
  );
}

/** Which voice reads replies aloud, and how fast. Voices arrive late in some browsers, so the list refreshes when they do. */
function VoiceSettings(props: { controller: MuseCodeIconController; voice: { uri: string; rate: number } | null }) {
  const [voices, setVoices] = useState<VoiceLike[]>(() => listVoices());
  useEffect(() => onVoicesChanged(() => setVoices(listVoices())), []);
  const { controller, voice } = props;
  const rate = voice?.rate ?? 0.95;
  if (voices.length === 0) {
    return (
      <Row label="Voice" description="The speaker button under a finished reply reads it aloud.">
        <p className="text-xs text-subtle">No speech voices in this browser.</p>
      </Row>
    );
  }
  return (
    <>
      <Row label="Voice" description="The speaker button under a finished reply reads it aloud. Automatic prefers a female English voice.">
        <select
          aria-label="Read-aloud voice"
          value={voice?.uri ?? ""}
          onChange={(e) => controller.setPrefs({ voice: { uri: e.target.value, rate } })}
          className="h-7 max-w-full rounded-md bg-sunken px-2 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <option value="">Automatic</option>
          {voices.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>
              {v.name} ({v.lang})
            </option>
          ))}
        </select>
      </Row>
      <Row label="Speed" description="How fast replies are read.">
        <div className="flex items-center gap-2">
          <input
            aria-label="Read-aloud speed"
            type="range"
            min={0.6}
            max={1.5}
            step={0.05}
            value={rate}
            onChange={(e) => controller.setPrefs({ voice: { uri: voice?.uri ?? "", rate: Number(e.target.value) } })}
            className="w-32 accent-accent"
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              stopSpeech();
              speakText("Hello! I am Muse, your coding assistant.", voice?.uri || undefined, rate, "voice-test");
            }}
          >
            Test
          </Button>
        </div>
      </Row>
    </>
  );
}

/** The user's MCP servers: what Muse loads everywhere, with add and remove. Project .mcp.json files stay hand-edited. */
function McpSettings(props: { controller: MuseCodeIconController }) {
  const servers = useApp((s) => s.mcpServers);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"command" | "url">("command");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const { controller } = props;
  const add = async () => {
    const clean = name.trim();
    const value = target.trim();
    if (!clean || !value || busy) {
      return;
    }
    setBusy(true);
    try {
      if (kind === "url") {
        await controller.addMcpServer({ name: clean, url: value });
      } else {
        const [command, ...args] = value.split(/\s+/).filter(Boolean);
        if (!command) {
          return;
        }
        await controller.addMcpServer({ name: clean, command, args });
      }
      setName("");
      setTarget("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Row label="Servers" description="What Muse loads in new sessions. OAuth sign-in stays in the terminal: run muse mcp login <name>.">
        {servers === null ? (
          <p className="text-xs text-subtle">Loading…</p>
        ) : servers.length === 0 ? (
          <p className="text-xs text-subtle">None yet. Add one below.</p>
        ) : (
          <ul className="flex w-full flex-col gap-1">
            {servers.map((server) => (
              <li key={server.name} className="group flex items-center gap-2 text-xs">
                <span className="shrink-0 rounded bg-active px-1 py-px font-mono text-[11px] text-muted">
                  {server.type === "streamable-http" ? "http" : server.type}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-mono text-[11.5px] text-fg">{server.name}</span>{" "}
                  <span className="text-subtle">{server.url ?? [server.command, ...server.args].filter(Boolean).join(" ")}</span>
                </span>
                {!server.enabled ? <span className="shrink-0 text-2xs text-subtle">off</span> : null}
                <button
                  type="button"
                  aria-label={`Remove ${server.name}`}
                  title={`Remove ${server.name}`}
                  onClick={() => void controller.removeMcpServer(server.name)}
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg"
                >
                  <TrashIcon size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Row>
      <Row label="Add server" description="A command to run (stdio) or a streamable-HTTP URL. Saved to user settings.">
        <div className="flex w-full min-w-0 flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name"
              aria-label="Server name"
              spellCheck={false}
              className="h-7 w-28 shrink-0 rounded-md bg-sunken px-2 font-mono text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
            />
            <div className="flex shrink-0 overflow-hidden rounded-md bg-sunken" role="group" aria-label="Server kind">
              {(["command", "url"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={kind === option}
                  onClick={() => setKind(option)}
                  className={`h-7 px-2 text-xs capitalize transition-colors ${kind === option ? "bg-active text-fg" : "text-subtle hover:text-fg"}`}
                >
                  {option}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void add();
                }
              }}
              placeholder={kind === "url" ? "https://…" : "npx -y some-mcp-server"}
              aria-label={kind === "url" ? "Server URL" : "Command and arguments"}
              spellCheck={false}
              className="h-7 min-w-0 flex-1 rounded-md bg-sunken px-2 font-mono text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
            />
            <Button size="sm" variant="secondary" disabled={!name.trim() || !target.trim() || busy} onClick={() => void add()}>
              Add
            </Button>
          </div>
        </div>
      </Row>
    </>
  );
}

const SCHEDULE_DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Daily", or the picked days in week order. No picks also means every day. */
function scheduleDaysLabel(days: number[]): string {
  if (days.length === 0 || days.length === 7) {
    return "Daily";
  }
  return [...days].sort((a, b) => a - b).map((day) => SCHEDULE_DAY_NAMES[day] ?? "?").join(", ");
}

/** Prompts that run themselves in threads on a daily clock. Fires while the app is open; a busy thread queues the run. */
function ScheduleSettings(props: { controller: MuseCodeIconController }) {
  const schedules = useApp((s) => s.schedules);
  const sessions = useApp((s) => s.sessions);
  const openSessionId = useApp((s) => (s.route.kind === "thread" ? s.route.sessionId : null));
  const [prompt, setPrompt] = useState("");
  const [time, setTime] = useState("09:00");
  const [days, setDays] = useState<number[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { controller } = props;
  const choices = Object.values(sessions)
    .filter((session) => !session.archived)
    .sort((a, b) => b.activityAt.localeCompare(a.activityAt));
  const picked = sessionId ?? openSessionId ?? choices[0]?.sessionId ?? null;
  const toggleDay = (day: number) =>
    setDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  const add = async () => {
    const clean = prompt.trim();
    if (!picked || !clean || !time || busy) {
      return;
    }
    setBusy(true);
    try {
      await controller.addSchedule({ sessionId: picked, prompt: clean, time, days });
      setPrompt("");
      setDays([]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Row label="Schedules" description="Each fires its prompt in its thread at the local time, while the app is open. A missed day runs once at the next opportunity.">
        {schedules === null ? (
          <p className="text-xs text-subtle">Loading…</p>
        ) : schedules.length === 0 ? (
          <p className="text-xs text-subtle">None yet. Add one below.</p>
        ) : (
          <ul className="flex w-full flex-col gap-1">
            {schedules.map((schedule) => (
              <li
                key={schedule.id}
                title={`${schedule.prompt}${schedule.lastRun ? `\nLast ran ${new Date(schedule.lastRun).toLocaleString()}` : "\nNot run yet"}`}
                className="group flex items-center gap-2 text-xs"
              >
                <span className="shrink-0 rounded bg-active px-1 py-px font-mono text-[11px] text-muted tabular-nums">
                  {schedule.time}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  <span className="text-fg">{schedule.prompt}</span>{" "}
                  <span className="text-subtle">
                    {scheduleDaysLabel(schedule.days)} · {sessions[schedule.sessionId]?.title.trim() || "thread"}
                  </span>
                </span>
                {!schedule.enabled ? <span className="shrink-0 text-2xs text-subtle">off</span> : null}
                <Toggle
                  checked={schedule.enabled}
                  label={`${schedule.enabled ? "Disable" : "Enable"} schedule ${schedule.time}`}
                  onChange={(on) => void controller.setScheduleEnabled(schedule.id, on)}
                />
                <button
                  type="button"
                  aria-label={`Remove schedule ${schedule.time}`}
                  title={`Remove schedule ${schedule.time}`}
                  onClick={() => void controller.removeSchedule(schedule.id)}
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg"
                >
                  <TrashIcon size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Row>
      <Row label="Add schedule" description="Runs in the picked thread. Leave every day off to run daily.">
        <div className="flex w-full min-w-0 flex-col gap-1.5">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                void add();
              }
            }}
            placeholder="Morning standup summary"
            aria-label="Scheduled prompt"
            spellCheck={false}
            className="h-7 min-w-0 flex-1 rounded-md bg-sunken px-2 text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              aria-label="Time of day"
              className="h-7 shrink-0 rounded-md bg-sunken px-2 font-mono text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
            <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Days of the week">
              {SCHEDULE_DAY_NAMES.map((name, day) => (
                <button
                  key={name}
                  type="button"
                  title={name}
                  aria-pressed={days.includes(day)}
                  onClick={() => toggleDay(day)}
                  className={`size-7 rounded-md text-2xs font-medium transition-colors ${days.includes(day) ? "bg-active text-fg" : "text-subtle hover:text-fg"}`}
                >
                  {name.slice(0, 1)}
                </button>
              ))}
            </div>
            {choices.length > 0 ? (
              <select
                value={picked ?? ""}
                onChange={(e) => setSessionId(e.target.value || null)}
                aria-label="Thread to run in"
                className="h-7 min-w-0 max-w-44 flex-1 truncate rounded-md bg-sunken px-1.5 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {choices.map((choice) => (
                  <option key={choice.sessionId} value={choice.sessionId}>
                    {choice.title.trim() || choice.cwd}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-2xs text-subtle">Open or start a thread first.</p>
            )}
            <Button size="sm" variant="secondary" disabled={!picked || !prompt.trim() || !time || busy} onClick={() => void add()}>
              Add
            </Button>
          </div>
        </div>
      </Row>
    </>
  );
}

function Row(props: { label: ReactNode; description?: string; descriptionClassName?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-t border-line px-4 py-3 first:border-t-0">
      {/* A floor on the label, or a wide row of choices squeezes it to one word per line instead of wrapping. */}
      <div className="min-w-[13rem] flex-1 basis-64">
        <p className="text-sm text-fg">{props.label}</p>
        {props.description ? (
          <p className={cn("mt-0.5 text-xs text-pretty", props.descriptionClassName ?? "text-muted")}>{props.description}</p>
        ) : null}
      </div>
      {props.children ? <div className="min-w-0 w-full @min-[520px]:w-auto">{props.children}</div> : null}
    </div>
  );
}

/** A fact about the install rather than a setting: shown so the answer is here and not in a tooltip. */
function Fact(props: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 first:border-t-0">
      <p className="text-sm text-muted">{props.label}</p>
      <p className="min-w-0 font-mono text-xs break-all text-fg">{props.value}</p>
    </div>
  );
}

const THEMES: readonly { value: ThemePref; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const GROUPS: readonly { value: GroupBy; label: string }[] = [
  { value: "project", label: "Project" },
  { value: "status", label: "Status" },
];

const INPUT_CLASS =
  "h-9 w-full rounded-lg border border-line bg-sunken px-3 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent";

function AddAccountModal(props: { open: boolean; onOpenChange: (open: boolean) => void; controller: MuseCodeIconController }) {
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [seedFromDefault, setSeedFromDefault] = useState(false);

  async function submit() {
    const trimmedId = id.trim();
    if (!trimmedId) return;
    const ok = await props.controller.createAccount(trimmedId, name.trim() || undefined, seedFromDefault);
    if (ok) {
      setId("");
      setName("");
      setSeedFromDefault(false);
      props.onOpenChange(false);
    }
  }

  return (
    <Modal
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Add account"
      description="Separate logins for work, personal, or a client. Each runs under its own Muse profile."
    >
      <div className="mt-4 flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-muted" htmlFor="account-add-id">
            Account id
          </label>
          <input
            id="account-add-id"
            type="text"
            value={id}
            onChange={(event) => setId(event.target.value)}
            placeholder="work"
            className={INPUT_CLASS}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-muted" htmlFor="account-add-name">
            Name
          </label>
          <input
            id="account-add-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Optional"
            className={INPUT_CLASS}
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-fg">Copy settings from the default login</p>
          <Toggle checked={seedFromDefault} onChange={setSeedFromDefault} label="Copy settings from the default login" />
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => props.onOpenChange(false)}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!id.trim()} onClick={() => void submit()}>
          Add account
        </Button>
      </div>
    </Modal>
  );
}

function RenameAccountModal(props: { account: AccountView | null; onOpenChange: (open: boolean) => void; controller: MuseCodeIconController }) {
  const [name, setName] = useState("");

  useEffect(() => {
    if (props.account) setName(props.account.name);
  }, [props.account]);

  async function submit() {
    const account = props.account;
    if (!account) return;
    const ok = await props.controller.renameAccount(account.id, name);
    if (ok) props.onOpenChange(false);
  }

  return (
    <Modal open={props.account !== null} onOpenChange={props.onOpenChange} title="Rename account">
      <div className="mt-4 flex flex-col gap-1.5">
        <label className="text-xs font-medium text-muted" htmlFor="account-rename-name">
          Name
        </label>
        <input
          id="account-rename-name"
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={INPUT_CLASS}
        />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => props.onOpenChange(false)}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!name.trim()} onClick={() => void submit()}>
          Rename
        </Button>
      </div>
    </Modal>
  );
}

function RemoveAccountModal(props: { account: AccountView | null; onOpenChange: (open: boolean) => void; controller: MuseCodeIconController }) {
  async function submit() {
    const account = props.account;
    if (!account) return;
    const ok = await props.controller.removeAccount(account.id);
    if (ok) props.onOpenChange(false);
  }

  return (
    <Modal
      open={props.account !== null}
      onOpenChange={props.onOpenChange}
      title="Remove this account?"
      description="The profile's local settings are deleted. Any threads that used it keep running under it until they end."
    >
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => props.onOpenChange(false)}>
          Cancel
        </Button>
        <Button variant="danger" onClick={() => void submit()}>
          Remove account
        </Button>
      </div>
    </Modal>
  );
}

/** A button styled like `Button` `variant="primary" size="md"`, as an anchor so opening the device page is a real navigation. */
function OpenLinkButton(props: { href: string; children: ReactNode }) {
  return (
    <a
      href={props.href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-lg bg-inverse px-3 text-sm font-medium whitespace-nowrap text-inverse-fg transition-[background-color,color,opacity,transform] duration-150 ease-out hover:opacity-90 active:scale-[0.97]"
    >
      {props.children}
    </a>
  );
}

/** The device-code sign-in modal: a code to enter on Meta's own page, or a fallback message under WSL. */
function DeviceLoginModal(props: { login: AccountLoginState | null; controller: MuseCodeIconController }) {
  const login = props.login;
  const isFallback = login !== null && "fallback" in login;
  const isDone = login !== null && "status" in login && login.status === "done";

  useEffect(() => {
    if (!isDone) return;
    const handle = setTimeout(() => props.controller.cancelLogin(), 1500);
    return () => clearTimeout(handle);
  }, [isDone, props.controller]);

  return (
    <Modal
      open={login !== null}
      onOpenChange={(open) => !open && props.controller.cancelLogin()}
      title={isDone ? "Signed in" : "Log in with a device code"}
    >
      {login && isFallback ? (
        <>
          <p className="mt-4 text-sm text-fg">{login.fallback}</p>
          <div className="mt-6 flex justify-end">
            <Button variant="secondary" onClick={() => props.controller.cancelLogin()}>
              Close
            </Button>
          </div>
        </>
      ) : null}
      {login && !isFallback && "status" in login ? (
        isDone ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-fg">
            <CheckCircleIcon size={16} className="text-ok-text" /> Signed in.
          </p>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            {login.code ? (
              <code className="self-start rounded-lg bg-sunken px-3 py-2 font-mono text-lg tabular-nums text-fg">{login.code}</code>
            ) : (
              <p className="text-sm text-subtle">Waiting for Muse to print the sign-in link…</p>
            )}
            <p className="text-sm text-muted">Open the sign-in page and enter this code.</p>
            <p className="text-xs text-subtle">This window updates on its own once sign-in completes.</p>
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => props.controller.cancelLogin()}>
                Close
              </Button>
              {login.url ? (
                <OpenLinkButton href={login.url}>
                  <ArrowSquareOutIcon size={14} /> Open sign-in page
                </OpenLinkButton>
              ) : null}
            </div>
          </div>
        )
      ) : null}
    </Modal>
  );
}

/** Everything MuseCodeIcon lets you set, in one place: the menus around the app are shortcuts into this. */
export function SettingsPage() {
  const controller = useController();
  const prefs = useApp((s) => s.prefs);
  const models = useApp((s) => s.models);
  const accounts = useApp((s) => s.accounts);
  const metaApiKeyInherited = useApp((s) => s.metaApiKeyInherited);
  const accountLogin = useApp((s) => s.accountLogin);
  const titleSettings = useApp((s) => s.titleSettings);
  const sandboxSettings = useApp((s) => s.sandboxSettings);
  const feedSettings = useApp((s) => s.feedSettings);
  const env = useApp((s) => s.env);
  const updates = useApp((s) => s.updates);
  const bypassAll = useApp((s) => s.bypassAll);
  const armedThreads = useApp((s) => s.bypassThreads.length);
  const [confirmBypass, setConfirmBypass] = useState(false);
  const yoloSettings = useApp((s) => s.yoloSettings);
  const [confirmSandbox, setConfirmSandbox] = useState(false);
  const [confirmYolo, setConfirmYolo] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [renaming, setRenaming] = useState<AccountView | null>(null);
  const [removing, setRemoving] = useState<AccountView | null>(null);
  const now = useNow(60_000);
  const busy = updates?.status === "checking" || updates?.status === "downloading" || updates?.status === "installing";
  const drag = useOverlayDragProps();
  const collapsed = useApp((s) => s.prefs.sidebarCollapsed);

  useEffect(() => {
    void controller.loadAccounts();
    void controller.loadSkillFolders();
    void controller.loadMcpServers();
    void controller.loadSchedules();
  }, [controller]);

  return (
    <div className="@container flex h-full min-w-0 flex-col">
      {collapsed ? <TopBar /> : null}
      <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
      <header {...drag} className="mx-auto flex w-full max-w-[720px] shrink-0 items-center gap-3 px-4 pt-8 pb-1 @min-[520px]:px-6">
        <Button size="sm" variant="ghost" onClick={() => controller.goBack()}>
          <ArrowLeftIcon size={14} /> Back
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold text-fg">Settings</h1>
          <p className="text-xs text-muted">Kept on this device. Most settings leave running threads alone; the sandbox and YOLO switches restart Muse hosts at once.</p>
        </div>
      </header>

      <div className="mx-auto w-full min-w-0 max-w-[720px] px-4 pb-16 @min-[520px]:px-6">
        <Section title="Appearance">
          <Row label="Theme" description="Light, dark, or whatever this device is set to.">
            <Pick value={prefs.theme} options={THEMES} onChange={(value) => controller.setTheme(value)} />
          </Row>
          <Row label="Code" description="Colours for code and diffs, independent of the app's own theme.">
            <Pick
              value={prefs.codeTheme}
              options={CODE_THEMES.map((name) => ({ value: name as CodeTheme, label: CODE_THEME_LABELS[name] }))}
              onChange={(value) => controller.setCodeTheme(value)}
            />
          </Row>
          <Row
            label="Zoom"
            description={`How big the whole interface is. ${MOD} plus, ${MOD} minus and ${MOD} 0 adjust it anywhere; the percentage resets it.`}
          >
            <div className="flex items-center gap-1">
              <IconButton label="Zoom out" size="xs" onClick={() => controller.zoomOut()} disabled={prefs.zoom <= ZOOM_MIN}>
                <MinusIcon size={14} />
              </IconButton>
              <button
                type="button"
                title="Reset zoom to 100%"
                onClick={() => controller.resetZoom()}
                className="h-6 min-w-11 rounded-md px-1.5 text-xs text-muted tabular-nums transition-colors duration-100 hover:bg-hover hover:text-fg"
              >
                {Math.round(prefs.zoom * 100)}%
              </button>
              <IconButton label="Zoom in" size="xs" onClick={() => controller.zoomIn()} disabled={prefs.zoom >= ZOOM_MAX}>
                <PlusIcon size={14} />
              </IconButton>
            </div>
          </Row>
          <Row
            label="Session statistics"
            description="Telemetry pills above the composer: turns, speed and token usage for the open thread. Off by default."
          >
            <Toggle
              checked={prefs.showTelemetry}
              label="Session statistics"
              onChange={(on) => controller.setPrefs({ showTelemetry: on })}
            />
          </Row>
          <Row
            label="Keep work expanded"
            description="List every step a finished turn took instead of folding them into one line. Useful with a screen reader."
          >
            <Toggle checked={prefs.expandWork} label="Keep work expanded" onChange={(on) => controller.setPrefs({ expandWork: on })} />
          </Row>
          <Row label="Compact density" description="Squeeze thread and sidebar rows for small screens.">
            <Toggle
              checked={prefs.density === "compact"}
              label="Compact density"
              onChange={(on) => controller.setPrefs({ density: on ? "compact" : "comfortable" })}
            />
          </Row>
        </Section>

        <Section title="New threads">
          <Row label="Model" description="What a new thread starts on. Changing it here leaves running threads alone.">
            {models.length === 0 ? (
              <p className="text-xs text-subtle">No models loaded</p>
            ) : (
              <Pick
                value={prefs.defaultModelId}
                options={models.map((model) => ({
                  value: model.modelId,
                  // The contributor variants share a display name, so without this the list offers the same
                  // word twice and there is no way to tell which button is which.
                  label: model.contributor ? `${modelDisplayName(model.modelId)} · Contributor` : modelDisplayName(model.modelId),
                  hint: modelHint(model),
                }))}
                onChange={(value) => void controller.setModel(value as string)}
              />
            )}
          </Row>
          <Row label="Permissions" description="What Muse may do before it asks you.">
            <div className="flex min-w-0 w-full flex-col items-end gap-1 @min-[520px]:w-auto">
              <Pick
                value={prefs.defaultMode}
                options={MODES.map((mode) => ({ value: mode.value as ApprovalMode, label: mode.label, hint: mode.description }))}
                onChange={(value) => void controller.setMode(value as ApprovalMode)}
                disabled={yoloSettings?.enabled === true}
              />
              {yoloSettings?.enabled ? (
                <p className="text-xs text-subtle">YOLO owns every thread&apos;s mode while it is on. Switch it off to choose.</p>
              ) : null}
            </div>
          </Row>
          <Row label="Reasoning effort" description="How long the model thinks before answering. Auto lets Muse choose per turn.">
            <Pick<ReasoningEffort | null>
              value={prefs.effort}
              options={[
                { value: null, label: "Auto", hint: "Muse picks the effort for each turn" },
                ...LEVELS.map((level) => ({ value: level.value, label: level.label, hint: level.description })),
              ]}
              onChange={(value) => controller.setEffort(value)}
            />
          </Row>
        </Section>

        <Section title="Accounts">
          {metaApiKeyInherited ? (
            <Row
              label={
                <span className="inline-flex items-center gap-1.5">
                  <WarningIcon size={14} className="text-warn-text" />
                  Accounts share one login
                </span>
              }
              description="META_API_KEY is set in MuseCodeIcon's environment. Every account inherits it, so they all use the same Meta login. Unset it in your environment to keep accounts separate."
              descriptionClassName="text-warn-text"
            />
          ) : null}
          <Row label="Add account" description="Separate logins for work, personal, or a client. Each runs under its own Muse profile.">
            {accounts === null ? (
              <p className="text-xs text-subtle">Loading…</p>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setAddOpen(true)}>
                <PlusIcon size={13} /> Add account
              </Button>
            )}
          </Row>
          {accounts?.map((account) => (
            <Row key={account.id} label={account.name} description={account.hasLogin ? (account.email ?? "Signed in") : "Not signed in"}>
              <div className="flex items-center gap-2">
                {!account.hasLogin ? (
                  <Button size="sm" variant="secondary" onClick={() => void controller.beginLogin(account.id)}>
                    <SignInIcon size={13} /> Log in
                  </Button>
                ) : null}
                <Button size="sm" variant="secondary" onClick={() => setRenaming(account)}>
                  <PencilSimpleIcon size={13} /> Rename
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRemoving(account)}>
                  <TrashIcon size={13} /> Remove account
                </Button>
              </div>
            </Row>
          ))}
        </Section>

        <Section title="Threads list">
          <Row label="Group by" description="How the sidebar arranges threads.">
            <Pick value={prefs.groupBy} options={GROUPS} onChange={(value) => controller.setGroupBy(value)} />
          </Row>
        </Section>

        <Section title="Composer">
          <Row
            label="Enter steers the turn"
            description={`While a turn is running, Enter adds the message to this turn instead of queueing it for later. ${MOD}+Enter queues instead. Off keeps Enter queueing.`}
          >
            <Toggle
              checked={prefs.steerByDefault}
              label="Enter steers the turn"
              onChange={(on) => controller.setPrefs({ steerByDefault: on })}
            />
          </Row>
        </Section>

        <Section title="Read aloud">
          <VoiceSettings controller={controller} voice={prefs.voice} />
        </Section>

        <Section title="MCP servers">
          <McpSettings controller={controller} />
        </Section>

        <Section title="Schedules">
          <ScheduleSettings controller={controller} />
        </Section>

        <Section title="Skills">
          <Row
            label="Skill folders"
            description="Folders scanned for skills (a folder per skill, each with a SKILL.md), besides what Muse itself lists. The shared agents folder is always scanned."
          >
            <div className="flex w-full min-w-0 flex-col gap-2">
              <SkillFolderRows />
              <SkillFolderForm />
            </div>
          </Row>
          <Row
            label="Skill feeds"
            description="Remote skill indexes, pulled into a local cache. Feed skills ask once before they ever apply."
          >
            <div className="flex w-full min-w-0 flex-col gap-2">
              <SkillFeedRows />
              <SkillFeedForm />
            </div>
          </Row>
          <Row
            label="Apply matching skills"
            description="A plain prompt that reads like a folder skill sends with that skill's instructions, like an automatic /skill. Off leaves every prompt as typed."
          >
            <Toggle
              checked={prefs.skillRouting}
              label="Apply matching skills"
              onChange={(on) => controller.setPrefs({ skillRouting: on })}
            />
          </Row>
        </Section>

        <Section title="Thread titles">
          <Row
            label="Generate titles"
            description="Name new threads with one cheap model call instead of echoing the first prompt, and rename up to 30 recent threads that still echo. The calls run on your Muse Code plan. Off keeps the echo and makes no calls at all."
          >
            {titleSettings ? (
              <Toggle
                checked={titleSettings.enabled}
                label="Generate titles"
                onChange={(on) => void controller.setTitleEnabled(on)}
              />
            ) : (
              <p className="text-xs text-subtle">Loading…</p>
            )}
          </Row>
          {titleSettings?.enabled ? (
            <Row label="Title model" description="Which model writes the titles. Muse default lets the CLI choose.">
              {models.length === 0 ? (
                <p className="text-xs text-subtle">No models loaded</p>
              ) : (
                <Pick<string | null>
                  value={titleSettings.modelId}
                  options={[
                    { value: null, label: "Muse default" },
                    ...models.map((model) => ({
                      value: model.modelId as string | null,
                      label: model.contributor ? `${modelDisplayName(model.modelId)} · Contributor` : modelDisplayName(model.modelId),
                      hint: modelHint(model),
                    })),
                  ]}
                  onChange={(value) => void controller.setTitleModel(value)}
                />
              )}
            </Row>
          ) : null}
        </Section>

        <Section title="Live updates">
          <Row
            label="Keep threads live when Muse goes quiet"
            description="If Muse stops sending a thread's updates, MuseCodeIcon asks for them every few seconds instead of waiting. Off by default while this is new."
          >
            {feedSettings ? (
              <Toggle
                checked={feedSettings.catchUp}
                label="Keep threads live when Muse goes quiet"
                onChange={(on) => void controller.setCatchUp(on)}
              />
            ) : (
              <p className="text-xs text-subtle">Loading…</p>
            )}
          </Row>
        </Section>

        <Section title="Approvals">
          <Row
            label="Answer approvals for me"
            description={
              bypassAll
                ? "Every request is allowed once, in every thread, without showing you the command. Off when MuseCodeIcon closes."
                : "Muse asks whenever it cannot resolve a command, whatever its permission mode. This answers those for you, until MuseCodeIcon closes."
            }
          >
            <Toggle
              checked={bypassAll}
              label="Answer approvals for me"
              onChange={(on) => (on ? setConfirmBypass(true) : controller.setBypassAll(false))}
            />
          </Row>
          {armedThreads > 0 ? (
            <Row label={`${armedThreads} thread${armedThreads === 1 ? "" : "s"} answering on their own`} description="Armed from an approval card.">
              <Button size="sm" variant="secondary" onClick={() => controller.clearThreadBypass()}>
                Ask again in all threads
              </Button>
            </Row>
          ) : null}
        </Section>

        <Section title="YOLO mode">
          <Row
            label="YOLO mode"
            description="Like muse --yolo: nothing asks for approval in any thread, new threads run without sandbox confinement, and workspaces are trusted. Existing threads keep the sandbox posture they started with. Flipping it restarts the running Muse hosts, interrupting their turns."
          >
            {yoloSettings ? (
              <Toggle
                checked={yoloSettings.enabled}
                label="YOLO mode"
                onChange={(on) => (on ? setConfirmYolo(true) : void controller.setYoloEnabled(false))}
              />
            ) : (
              <p className="text-xs text-subtle">Loading…</p>
            )}
          </Row>
        </Section>

        <Section title="Sandbox">
          <Row
            label="Disable sandboxing"
            description={
              yoloSettings?.enabled
                ? "Off because YOLO mode is on: YOLO already runs new threads without sandbox confinement. Switch YOLO off to control this separately."
                : "Muse's shells run sandboxed: filesystem and network access is confined. Switching this off lifts that confinement for new threads; existing threads keep the posture they started with. Flipping it restarts the running Muse hosts, interrupting their turns."
            }
          >
            {sandboxSettings ? (
              <Toggle
                checked={sandboxSettings.disabled}
                label="Disable sandboxing"
                disabled={yoloSettings?.enabled === true}
                onChange={(on) => (on ? setConfirmSandbox(true) : void controller.setSandboxDisabled(false))}
              />
            ) : (
              <p className="text-xs text-subtle">Loading…</p>
            )}
          </Row>
        </Section>

        <Section title="Notifications">
          <Row
            label="Tell me when a thread needs me"
            description="A system notification when a thread asks for approval, asks a question, finishes, fails, or its goal stops moving. Only while this window is in the background."
          >
            <Toggle
              checked={prefs.notifications}
              label="Notifications"
              // Switching on has to ask, and a browser only grants permission from a real press.
              onChange={(on) => (on ? void controller.askToNotify() : controller.setPrefs({ notifications: false }))}
            />
          </Row>
          <Row
            label="Chime and popup"
            description="A sound when a turn finishes or a thread asks for you, even in this window, and a popup that jumps to the thread. Needs one click anywhere first: browsers hold audio until then."
          >
            <Toggle
              checked={prefs.notifyAlerts}
              label="Chime and popup"
              onChange={(on) => controller.setPrefs({ notifyAlerts: on })}
            />
          </Row>
        </Section>

        {updates ? (
          <Section title="Updates">
            <Row label={`MuseCodeIcon ${updates.currentVersion ?? ""}`} description={updateSummary(updates, prefs.autoUpdate, prefs.updatesPaused, now)}>
              <div className="flex flex-wrap items-center gap-2">
                {updates.status === "ready" ? (
                  <Button size="sm" variant="primary" onClick={() => controller.restartToUpdate()}>
                    <ArrowClockwiseIcon size={13} /> Restart to update
                  </Button>
                ) : null}
                {updates.status === "available" ? (
                  <Button size="sm" variant="secondary" onClick={() => controller.downloadUpdate()}>
                    <ArrowLineDownIcon size={13} /> Download
                  </Button>
                ) : null}
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => controller.checkForUpdates()}>
                  <ArrowsClockwiseIcon size={13} className={cn(updates.status === "checking" && "animate-spin")} /> Check now
                </Button>
              </div>
            </Row>
            {updates.error ? <Row label="Last error" description={updates.error} /> : null}
            <Row label="Automatic updates" description="Download new versions in the background and install them when MuseCodeIcon closes.">
              <Toggle checked={prefs.autoUpdate} label="Automatic updates" onChange={(on) => controller.setAutoUpdate(on)} />
            </Row>
            <Row label="Pause updates" description="No checking, downloading or installing until you resume.">
              <Toggle checked={prefs.updatesPaused} label="Pause updates" onChange={(on) => controller.setUpdatesPaused(on)} />
            </Row>
          </Section>
        ) : null}

        <Section title="Router providers">
          <ProviderSettings controller={controller} />
        </Section>

        <Section title="Environment">
          <Row label="What's new" description="The release notes for this version, as they appear after MuseCodeIcon updates itself.">
            <Button size="sm" variant="secondary" onClick={() => controller.setWhatsNewOpen(true)}>
              <ScrollIcon size={13} /> Read
            </Button>
          </Row>
          <Fact label="MuseCodeIcon" value={env?.version ?? "Unknown"} />
          <Fact label="Platform" value={env?.platform ?? "Unknown"} />
          {env?.platform === "win32" ? (
            <Fact
              label="Muse runs"
              value={env.runtime === "native" ? "Natively on Windows" : `In WSL${env.wslAvailable && env.defaultDistro ? ` (${env.defaultDistro})` : ""}`}
            />
          ) : null}
          <Fact label="Muse" value={env?.musePath ?? (env?.museFound ? "Found" : "Not found")} />
          <Fact label="Sessions" value={env?.persistent ? "Kept on disk" : "In memory only"} />
          <Fact label="Web research" value={env?.tinyfishKeyed ? "TinyFish keyed (API key in environment)" : "TinyFish keyless"} />
          <DiagnosticsBundleRow controller={controller} />
          <ThreadCacheRow controller={controller} />
        </Section>

        <Section title="Remote access">
          <RemoteAccessSection controller={controller} />
        </Section>
      </div>
      </div>

      <Modal
        open={confirmBypass}
        onOpenChange={setConfirmBypass}
        title="Answer approvals for you?"
        description="Every approval Muse raises, in any thread, is allowed once without showing you the command first. Muse asks about the commands it could not resolve, so these are the ones nothing else has checked. This lasts until you close MuseCodeIcon."
      >
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmBypass(false)}>
            Keep asking
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmBypass(false);
              controller.setBypassAll(true);
            }}
          >
            Answer them for me
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirmYolo}
        onOpenChange={setConfirmYolo}
        title="Turn on YOLO mode?"
        description="Like muse --yolo: nothing asks for approval in any thread, new threads run without sandbox confinement, and workspaces are trusted. The running Muse hosts restart, interrupting their turns, and threads already open keep the sandbox posture they started with. This stays on until you switch it off."
      >
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmYolo(false)}>
            Keep asking
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmYolo(false);
              void controller.setYoloEnabled(true);
            }}
          >
            Turn on YOLO
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirmSandbox}
        onOpenChange={setConfirmSandbox}
        title="Disable Muse's sandbox?"
        description="New threads' shells will run without filesystem or network confinement, and the running Muse hosts restart, interrupting their turns. Threads already open keep their current confinement. Only do this in a disposable environment."
      >
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmSandbox(false)}>
            Keep the sandbox
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmSandbox(false);
              void controller.setSandboxDisabled(true);
            }}
          >
            Disable sandboxing
          </Button>
        </div>
      </Modal>

      <AddAccountModal open={addOpen} onOpenChange={setAddOpen} controller={controller} />
      <RenameAccountModal account={renaming} onOpenChange={(open) => !open && setRenaming(null)} controller={controller} />
      <RemoveAccountModal account={removing} onOpenChange={(open) => !open && setRemoving(null)} controller={controller} />
      <DeviceLoginModal login={accountLogin} controller={controller} />
    </div>
  );
}

/**
 * Router providers: named OpenAI-compatible endpoints, plus Meta as the
 * permanent default. Adding, removing or disabling one re-reads the router
 * list, and the picker follows that list, so no restart is needed.
 */
/**
 * The diagnostics bundle: versions, counts and states from the server, built so no path,
 * key or prompt content can be in it. Copy for pasting into an issue, or download the JSON.
 */
/** Phone-browser steering: this daemon's addresses and the steps, never the token itself. */
function RemoteAccessSection(props: { controller: MuseCodeIconController }) {
  const [view, setView] = useState<RemoteAccessView | null>(null);
  useEffect(() => {
    void props.controller.remoteAccess().then(setView);
  }, [props.controller]);
  if (!view) {
    return <p className="px-1 py-2 text-xs text-subtle">Checking how a phone browser reaches this daemon…</p>;
  }
  return (
    <div className="flex flex-col gap-1.5 px-1 py-2">
      <Fact label="Listening on" value={`${view.host}:${view.port}`} />
      <Fact label="Token" value={view.tokenRequired ? "Required (set at startup)" : "Not set on this server"} />
      <Fact label="LAN addresses" value={view.lanAddresses.length > 0 ? view.lanAddresses.join(", ") : "None found"} />
      {view.instructions.map((line, index) => (
        <p key={index} className="text-xs leading-relaxed text-muted">
          {line}
        </p>
      ))}
      <p className="text-xs leading-relaxed text-subtle">
        Below 768px wide the sidebar floats over the page instead of squeezing it, so the thread and composer stay
        one-handed on a phone. Notifications on that browser use the Notifications switch above; they need HTTPS.
      </p>
    </div>
  );
}

function ThreadCacheRow(props: { controller: MuseCodeIconController }) {
  const [stats, setStats] = useState<TranscriptCacheView | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void props.controller.transcriptCache().then(setStats);
  }, [props.controller]);
  const formatBytes = (bytes: number): string =>
    bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return (
    <Row
      label="Thread cache"
      description={
        note ??
        (stats
          ? `${stats.entries} snapshot${stats.entries === 1 ? "" : "s"} · ${formatBytes(stats.bytes)} stored (keeps at most ${stats.limitEntries} · ${formatBytes(stats.maxBytes)}). Threads rebuild on next open.`
          : "How much instant-open snapshot storage threads are using.")
      }
    >
      <Button
        size="sm"
        variant="secondary"
        disabled={!stats || stats.entries === 0}
        onClick={() => {
          void props.controller.clearTranscriptCache().then((view) => {
            if (view) {
              setStats(view);
              setNote("Cleared. Projects, threads and settings are untouched.");
            }
          });
        }}
      >
        Clear cache
      </Button>
    </Row>
  );
}

function DiagnosticsBundleRow(props: { controller: MuseCodeIconController }) {
  const [note, setNote] = useState<string | null>(null);
  const text = async (): Promise<string | null> => {
    const bundle = await props.controller.diagnosticsBundle();
    return bundle ? JSON.stringify(bundle, null, 2) : null;
  };
  return (
    <Row
      label="Diagnostics bundle"
      description={note ?? "Versions, counts and states — no paths, keys or prompt content. Made for pasting into a bug report."}
    >
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void text().then(async (value) => {
              if (!value) return;
              try {
                await navigator.clipboard.writeText(value);
                setNote("Copied. It holds counts and states only.");
              } catch {
                setNote("Copy did not work here — use Download instead.");
              }
            });
          }}
        >
          Copy bundle
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void text().then((value) => {
              if (!value) return;
              const url = URL.createObjectURL(new Blob([value], { type: "application/json" }));
              const anchor = document.createElement("a");
              anchor.href = url;
              anchor.download = "musecodeicon-diagnostics.json";
              anchor.click();
              URL.revokeObjectURL(url);
              setNote("Downloaded musecodeicon-diagnostics.json.");
            });
          }}
        >
          Download .json
        </Button>
      </div>
    </Row>
  );
}

/** A router card's status pill, from the same gates the picker uses. */
function providerStatus(router: RouterView): { label: string; className: string } {
  if (router.active) return { label: "Active", className: "bg-accent-text text-black" };
  if (!router.enabled) return { label: "Disabled", className: "bg-sunken text-subtle" };
  if (router.inPicker) return { label: "Ready", className: "bg-ok/15 text-ok-text" };
  if (router.healthy) return { label: "Configured", className: "bg-hover text-muted" };
  if (router.configured) return { label: "Needs attention", className: "bg-warn-soft text-warn-text" };
  return { label: "Not tested", className: "bg-hover text-subtle" };
}

function ProviderSettings(props: { controller: MuseCodeIconController }) {
  const providers = useApp((s) => s.providers);
  const { controller } = props;
  const [kind, setKind] = useState<RouterKind>("lmstudio");
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:1234/v1");
  const [name, setName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [envVars, setEnvVars] = useState("");
  const [headersText, setHeadersText] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [overridesText, setOverridesText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [clearKey, setClearKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [status, setStatus] = useState<RouterStatus | null>(null);

  useEffect(() => {
    void controller.routerStatus().then(setStatus);
  }, [controller]);

  const routers = providers?.routers ?? [];
  const resetForm = () => {
    setKind("lmstudio");
    setBaseUrl("http://127.0.0.1:1234/v1");
    setName("");
    setApiKey("");
    setEnvVars("");
    setHeadersText("");
    setBodyText("");
    setOverridesText("");
    setEditingId(null);
    setClearKey(false);
    setShowAdvanced(false);
  };
  const startEdit = (router: (typeof routers)[number]) => {
    setEditingId(router.id);
    setKind(router.kind);
    setBaseUrl(router.baseUrl);
    setName(router.name);
    setApiKey("");
    setEnvVars(router.apiKeyEnv.join(", "));
    setHeadersText(Object.keys(router.headers).length > 0 ? JSON.stringify(router.headers, null, 1) : "");
    setBodyText(Object.keys(router.body).length > 0 ? JSON.stringify(router.body, null, 1) : "");
    setOverridesText(Object.keys(router.modelOverrides).length > 0 ? JSON.stringify(router.modelOverrides, null, 1) : "");
    setClearKey(false);
    setShowAdvanced(
      Object.keys(router.headers).length > 0 || Object.keys(router.body).length > 0 || Object.keys(router.modelOverrides).length > 0,
    );
  };
  const parseJsonField = (label: string, text: string): Record<string, unknown> | null => {
    if (!text.trim()) {
      return {};
    }
    try {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("not an object");
      }
      return parsed as Record<string, unknown>;
    } catch {
      controller.toast("error", `${label} is not valid JSON`, "Fix it or clear the field; nothing was saved.");
      return null;
    }
  };
  const save = async () => {
    const headers = parseJsonField("Headers", headersText);
    if (!headers) {
      return;
    }
    const body = parseJsonField("Body", bodyText);
    if (!body) {
      return;
    }
    const modelOverrides = parseJsonField("Model overrides", overridesText);
    if (!modelOverrides) {
      return;
    }
    setSaving(true);
    try {
      await controller.saveProvider({
        ...(editingId ? { id: editingId } : {}),
        kind,
        name: name.trim() || undefined,
        baseUrl: baseUrl.trim(),
        ...(clearKey ? { apiKey: "" } : apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        apiKeyEnv: envVars
          .split(",")
          .map((v) => v.trim())
          .filter((v) => v.length > 0),
        headers: headers as Record<string, string>,
        body,
        modelOverrides: modelOverrides as Record<string, ModelOverrideView>,
        enabled: editingId ? (routers.find((r) => r.id === editingId)?.enabled ?? true) : true,
      });
      resetForm();
      setStatus(await controller.routerStatus());
    } finally {
      setSaving(false);
    }
  };
  const editingRouter = editingId ? (routers.find((r) => r.id === editingId) ?? null) : null;

  return (
    <div className="flex flex-col gap-2 px-1 py-2">
      <div className="flex items-center gap-3 rounded-xl border border-line bg-sunken px-3 py-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-text font-mono text-sm font-bold text-black">M</span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-medium text-fg">
            Meta
            <span className="rounded bg-accent-text px-1.5 py-px text-2xs font-semibold text-black">
              {providers?.activeId ? "Default" : "Active"}
            </span>
          </p>
          <p className="truncate text-xs text-muted">
            {providers?.metaDefaults.model
              ? `Always available, and the default. Muse's own setting picks ${providers.metaDefaults.model}.`
              : "Always available, and the default. Nothing here can remove it."}
          </p>
        </div>
        {providers?.activeId ? (
          <Button size="sm" variant="secondary" onClick={() => void controller.switchProvider(null)}>
            Use Meta
          </Button>
        ) : null}
      </div>

      {routers.map((router) => {
        const status = providerStatus(router);
        return (
          <div key={router.id} className="rounded-xl border border-line bg-sunken px-3 py-2.5">
            <div className="flex items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-text/15 font-mono text-xs font-bold text-accent-text">
                {router.kind === "lmstudio" ? "LM" : router.kind === "openrouter" ? "OR" : "OC"}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
                  <span className="truncate">{router.name}</span>
                  <span className={`rounded px-1.5 py-px text-2xs font-semibold ${status.className}`}>{status.label}</span>
                </p>
                <p className="truncate font-mono text-[11px] text-muted" title={router.baseUrl}>
                  {router.baseUrl}
                </p>
                <p className="text-2xs text-subtle">
                  {router.models.length} model{router.models.length === 1 ? "" : "s"}
                  {router.hasKey ? " · key saved" : router.apiKeyEnv.length > 0 ? ` · key from ${router.apiKeyEnv.join(", ")}` : " · no key"}
                  {router.lastProbe ? ` · ${router.lastProbe.detail}` : " · not tested yet"}
                </p>
              </div>
              <Toggle
                checked={router.enabled}
                label={`Enable ${router.name}`}
                onChange={(on) =>
                  void controller.saveProvider({
                    id: router.id,
                    name: router.name,
                    kind: router.kind,
                    baseUrl: router.baseUrl,
                    enabled: on,
                  })
                }
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-12">
              <Button size="sm" variant="secondary" disabled={router.active} onClick={() => void controller.switchProvider(router.id)}>
                Use
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void controller.testProvider(router.id)}>
                Test
              </Button>
              <Button
                size="sm"
                variant="ghost"
                title="Refresh the model list from this endpoint"
                aria-label={`Refresh models for ${router.name}`}
                onClick={() => void controller.refreshProviderModels(router.id)}
              >
                <ArrowClockwiseIcon size={13} /> Models
              </Button>
              <Button size="sm" variant="ghost" onClick={() => startEdit(router)}>
                Edit
              </Button>
              <span className="flex-1" />
              <Button size="sm" variant="ghost" onClick={() => void controller.removeProvider(router.id)}>
                <TrashIcon size={13} /> Remove
              </Button>
            </div>
          </div>
        );
      })}

      <div className="rounded-xl border border-dashed border-line-strong px-3 py-3">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-fg">{editingRouter ? `Edit ${editingRouter.name}` : "Add a router"}</p>
          <span className="flex-1" />
          {editingRouter ? (
            <Button size="sm" variant="ghost" onClick={resetForm}>
              Cancel
            </Button>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs text-muted">
          Any OpenAI-compatible endpoint. Local models are weaker at agentic tool use than Meta's.
        </p>
        <div className="mt-2.5 flex flex-col gap-2.5">
          <Pick
            value={kind}
            options={[
              { value: "lmstudio" as RouterKind, label: "LM Studio" },
              { value: "openrouter" as RouterKind, label: "OpenRouter" },
              { value: "openai-compatible" as RouterKind, label: "Other" },
            ]}
            onChange={(value) => {
              setKind(value);
              setBaseUrl(
                value === "lmstudio" ? "http://127.0.0.1:1234/v1" : value === "openrouter" ? "https://openrouter.ai/api/v1" : "",
              );
            }}
          />
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted">Name</span>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Optional — defaults from the endpoint"
              aria-label="Router name"
              spellCheck={false}
              className="h-8 min-w-0 rounded-md bg-sunken px-2 text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted">Endpoint URL</span>
            <input
              type="url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="http://127.0.0.1:1234/v1"
              aria-label="Router endpoint URL"
              spellCheck={false}
              className="h-8 min-w-0 rounded-md bg-sunken px-2 font-mono text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted">API key</span>
            <input
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={kind === "lmstudio" ? "Leave empty for LM Studio" : editingRouter?.hasKey ? "Saved — leave empty to keep" : "Paste the key"}
              aria-label="Router API key"
              autoComplete="off"
              spellCheck={false}
              className="h-8 min-w-0 rounded-md bg-sunken px-2 font-mono text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted">Key from environment variables</span>
            <input
              type="text"
              value={envVars}
              onChange={(event) => setEnvVars(event.target.value)}
              placeholder="EXPLABS_API_KEY, OPENAI_API_KEY"
              aria-label="Router key environment variables"
              autoComplete="off"
              spellCheck={false}
              className="h-8 min-w-0 rounded-md bg-sunken px-2 font-mono text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
            />
          </label>
          <p className="text-2xs text-subtle">
            The key is written to this app&apos;s own providers.json, never to Muse&apos;s settings and never to a log. Env vars
            are read when a request is sent; the explicit key wins when both exist.
          </p>
          {editingRouter?.hasKey ? (
            <div>
              <Button size="sm" variant="ghost" onClick={() => setClearKey((v) => !v)}>
                {clearKey ? "Keep the saved key" : "Remove the saved key"}
              </Button>
            </div>
          ) : null}
          <div>
            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((open) => !open)}
              className="text-[11px] font-medium text-muted underline decoration-dotted underline-offset-2 hover:text-fg"
            >
              {showAdvanced ? "Hide advanced" : "Advanced: headers, request body, per-model overrides"}
            </button>
          </div>
          {showAdvanced ? (
            <>
              <textarea
                value={headersText}
                onChange={(event) => setHeadersText(event.target.value)}
                placeholder={'Extra headers, JSON (e.g. {"X-Title": "My App"})'}
                aria-label="Router extra headers JSON"
                spellCheck={false}
                rows={2}
                className="min-w-0 rounded-md bg-sunken px-2 py-1.5 font-mono text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
              />
              <textarea
                value={bodyText}
                onChange={(event) => setBodyText(event.target.value)}
                placeholder={'Extra request body, JSON (e.g. {"reasoning_effort": "medium"})'}
                aria-label="Router extra request body JSON"
                spellCheck={false}
                rows={2}
                className="min-w-0 rounded-md bg-sunken px-2 py-1.5 font-mono text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
              />
              <textarea
                value={overridesText}
                onChange={(event) => setOverridesText(event.target.value)}
                placeholder={'Per-model overrides, JSON (e.g. {"o1": {"capabilities": {"tools": false}}})'}
                aria-label="Router per-model overrides JSON"
                spellCheck={false}
                rows={3}
                className="min-w-0 rounded-md bg-sunken px-2 py-1.5 font-mono text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
              />
              <p className="text-2xs text-subtle">
                These apply to every call through this router; per-model entries win. Never put secrets in them — use the key
                or env fields.
              </p>
            </>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" disabled={saving || !baseUrl.trim()} onClick={() => void save()}>
              <PlusIcon size={13} /> {saving ? "Testing…" : editingRouter ? "Save and test" : "Add and test"}
            </Button>
            {status?.lmStudio.available ? (
              <Button size="sm" variant="ghost" onClick={() => void controller.startLmStudio()}>
                <ArrowClockwiseIcon size={13} /> Start LM Studio
              </Button>
            ) : null}
          </div>
          {status ? (
            <p className="text-2xs text-subtle">
              {status.adapter.listening ? `Adapter listening on 127.0.0.1:${status.adapter.port ?? "?"}.` : "Adapter is idle until a router is active."}{" "}
              {status.lmStudio.detail}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
