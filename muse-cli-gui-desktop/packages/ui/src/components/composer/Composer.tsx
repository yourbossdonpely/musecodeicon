import { ArrowUpIcon, BookmarkSimpleIcon, BrainIcon, CaretDownIcon, ClockCounterClockwiseIcon, ClockIcon, CpuIcon, FolderIcon, GitBranchIcon, LightningIcon, LockIcon, MicrophoneIcon, MicrophoneSlashIcon, NotePencilIcon, QuestionIcon, ShieldChevronIcon, ShieldIcon, ShieldWarningIcon, SparkleIcon, SquareIcon, StackIcon, TerminalWindowIcon, TrashIcon, UserIcon, WrenchIcon } from "../ui/icons.js";
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { AttachButton, AttachmentTray, persistDraftFiles, readDraftFiles, readFiles, restoreFiles, revokePreviewUrls, toOutgoing, toPreview, withDataPreview, type PendingFile } from "./attachments.js";
import { applyMention, buildMentionContext, extractBarePaths, extractMentions, findMentionToken, splitMentionQuery, splitMentionRef } from "../../model/mentions.js";
import { CostMeter } from "./CostPanel.js";
import { resolveSteer } from "./keys.js";
import { Popover, Slider, Switch } from "radix-ui";
import { shallowEqual, useApp, useController, useNow } from "../../app/context.js";
import { useImeGuard } from "../../app/ime.js";
import { stopSpeech } from "../../app/speech.js";
import { dictationState, dictationSupported, startDictation, stopDictation, subscribeDictation } from "../../app/dictation.js";
import { mergeTranscript } from "../../model/dictation.js";
import { useSampled } from "../../app/sampled.js";
import { basename, formatCountdown, formatDuration, formatSpeed, formatTokens, modelDisplayName, modelHint } from "../../model/format.js";
import { promptHistory } from "../../model/fold.js";
import { TASK_MODES, type TaskMode } from "../../model/modes.js";
import { isSshPath } from "../../model/paths.js";
import { matchSlash, parseSlash, resolveSlash, slashCommands, type SlashCommand } from "../../model/slash.js";
import { countPlaceholders, expandSnippet, snippetContext, type SnippetStop } from "../../model/snippets.js";
import { fencePaste, isBareUrl, looksLikeCode } from "../../model/paste.js";
import { splitBatch } from "../../model/batch.js";
import type { SkillsState } from "../../model/store.js";
import { contextUsageOf, estimateTokens, lastTurnSpeed, streamingSpeed } from "../../model/usage.js";
import { costOf, formatCost, listedPrice } from "../../model/pricing.js";
import { seedTone } from "../../model/fileicons.js";
import type { ApprovalMode, PickerModel, PolishMode, ReasoningEffort, SkillEntry } from "../../types.js";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuOption, MenuRadioGroup, MenuSeparator, MenuTrigger, Modal, Tip, FLOATING } from "../ui/overlays.js";
import { Button, IconButton, MOD, Spinner, cn } from "../ui/primitives.js";
import { PixelFlow } from "../ui/PixelFlow.js";
import { ContextMeter } from "./ContextPanel.js";
import { SlashMenu, slashOptionId, type SlashMenuState } from "./SlashMenu.js";
import { SwapIcon } from "../ui/sourced.js";
import { HistoryPalette } from "../palette/HistoryPalette.js";
import { FOCUS_HOME } from "../../app/a11y.js";

const DRAFT_PREFIX = "musecodeicon.draft.";

function readDraft(key: string): string {
  try {
    return window.localStorage.getItem(DRAFT_PREFIX + key) ?? "";
  } catch {
    return "";
  }
}

/** A composer draft that survives switching threads and reloads. */
function useDraft(key: string): [string, (value: string) => void] {
  const [state, setState] = useState(() => ({ key, value: readDraft(key) }));
  const value = state.key === key ? state.value : readDraft(key);
  if (state.key !== key) {
    setState({ key, value });
  }
  const set = useCallback(
    (next: string) => {
      setState({ key, value: next });
      try {
        if (next) {
          window.localStorage.setItem(DRAFT_PREFIX + key, next);
        } else {
          window.localStorage.removeItem(DRAFT_PREFIX + key);
        }
      } catch {
        /* drafts are best effort */
      }
    },
    [key],
  );
  return [value, set];
}

/** The tray as it was left: files persist beside the draft text and come back on return. */
function useDraftFiles(key: string): [PendingFile[], (update: PendingFile[] | ((prev: PendingFile[]) => PendingFile[])) => void] {
  const [state, setState] = useState(() => ({ key, files: readDraftFiles(key) }));
  const files = state.key === key ? state.files : readDraftFiles(key);
  if (state.key !== key) {
    setState({ key, files });
  }
  const set = useCallback(
    (update: PendingFile[] | ((prev: PendingFile[]) => PendingFile[])) => {
      setState((prev) => {
        const base = prev.key === key ? prev.files : readDraftFiles(key);
        const next = typeof update === "function" ? update(base) : update;
        persistDraftFiles(key, next);
        return { key, files: next };
      });
    },
    [key],
  );
  return [files, set];
}

/** The composer's mic: speech becomes draft text while it listens. */
function DictateButton(props: {
  draftKey: string;
  disabled: boolean;
  textRef: { current: string };
  onText: (value: string) => void;
  onHeard: () => void;
}) {
  const controller = useController();
  const [, setTick] = useState(0);
  useEffect(() => subscribeDictation(() => setTick((t) => t + 1)), []);
  useEffect(
    () => () => {
      if (dictationState().key === props.draftKey) {
        stopDictation();
      }
    },
    [props.draftKey],
  );
  const st = dictationState();
  const active = st.listening && st.key === props.draftKey;
  const supported = dictationSupported();
  const toggle = () => {
    if (active) {
      stopDictation();
      return;
    }
    stopSpeech();
    const ok = startDictation({
      key: props.draftKey,
      onFinal: (text) => {
        props.onText(mergeTranscript(props.textRef.current, text));
        props.onHeard();
      },
      onInterim: () => {},
      onEnd: () => {},
      onError: (message) => controller.toast("info", "Dictation unavailable", message),
    });
    if (!ok) {
      controller.toast("info", "Dictation unavailable", "This shell has no speech recognition.");
    }
  };
  return (
    <Tip label={active ? "Stop dictating" : supported ? "Dictate into the composer" : "Dictation is not available in this shell"}>
      <IconButton size="md" label={active ? "Stop dictating" : "Dictate"} disabled={props.disabled || (!active && !supported)} onClick={toggle}>
        {active ? (
          <span className="relative flex" aria-hidden="true">
            <MicrophoneSlashIcon size={15} className="text-danger-text" />
            <span className="absolute -top-0.5 -right-0.5 size-1.5 animate-pulse rounded-full bg-danger" />
          </span>
        ) : (
          <MicrophoneIcon size={15} />
        )}
      </IconButton>
    </Tip>
  );
}

/** What the draft alone would roughly cost to send: tokens always, money when the model prices. */
function DraftEstimate(props: { sessionId: string | null; text: string }) {
  const modelId = useApp((s) => (props.sessionId ? (s.sessions[props.sessionId]?.modelId ?? null) : null));
  const tokens = estimateTokens(props.text);
  if (tokens === 0) {
    return null;
  }
  const price = listedPrice(modelId);
  const cost = price ? costOf(price, { promptTokens: tokens, outputTokens: 0 }) : null;
  return (
    <Tip label="Rough input size and cost of the draft text alone — attached files and @mentions add more, and the reply costs extra.">
      <span tabIndex={0} className="shrink-0 px-1 text-xs text-subtle tabular-nums">
        ~{formatTokens(tokens)}
        {cost !== null && price ? ` · ~${formatCost(cost, price.currency)}` : ""}
      </span>
    </Tip>
  );
}

/** The slash menu for a draft, with what picking a row writes in front of the command's name. */
type SlashMenuView = SlashMenuState & { prefix: string };

/**
 * What the menu shows for the draft and caret. While the caret is in the first word it lists matching
 * commands; `/skill <name>` lists skills; after that it only appears to flag a command Muse does not know.
 */
interface MentionItem {
  rel: string;
  dir: boolean;
  /** Set for `@file#symbol` rows: shown instead of the full rel. */
  label?: string;
  symbol?: boolean;
}

export function mentionOptionId(menuId: string, index: number): string {
  return `${menuId}-mention-${index}`;
}

/**
 * The file listbox the composer's textarea controls while an @path token is open.
 * Focus never leaves the textarea: rows act on mouse down, arrows move through `aria-activedescendant`.
 */
function MentionMenu(props: {
  id: string;
  items: MentionItem[];
  active: number;
  placement: "above" | "below";
  onActive: (index: number) => void;
  onPick: (item: MentionItem) => void;
}) {
  return (
    <div
      id={props.id}
      role="listbox"
      aria-label="Matching files and symbols"
      className={
        "absolute right-3 left-3 z-30 max-h-56 overflow-y-auto rounded-xl border border-line bg-raised p-1 shadow-xl " +
        (props.placement === "below" ? "top-full mt-1" : "bottom-full mb-1")
      }
    >
      {props.items.map((item, index) => (
        <div
          key={item.rel}
          id={mentionOptionId(props.id, index)}
          role="option"
          aria-selected={index === props.active}
          onMouseDown={(event) => {
            event.preventDefault();
            props.onPick(item);
          }}
          onMouseEnter={() => props.onActive(index)}
          className={
            "flex min-h-9 cursor-default items-center gap-2.5 rounded-lg px-2 py-1.5 font-mono text-sm select-none " +
            (index === props.active ? "bg-active text-fg" : "text-muted")
          }
        >
          <span aria-hidden="true">{item.dir ? "📁" : item.symbol ? "🔣" : "📄"}</span>
          <span className="min-w-0 truncate">{item.label ?? item.rel}</span>
        </div>
      ))}
    </div>
  );
}

const NO_SKILLS: SkillEntry[] = [];

/** The query the composer is typing for a skill: after `/skill `, or the command word after `/`. */
function skillQueryFor(text: string, caret: number): { prefix: "/skill " | "/"; query: string } | null {
  const naming = /^\/skill\s+(\S*)$/i.exec(text);
  if (naming && caret === text.length) {
    return { prefix: "/skill ", query: naming[1] ?? "" };
  }
  const first = /^\/(\S*)/.exec(text);
  if (first && caret >= 1 && caret <= first[0].length) {
    return { prefix: "/", query: first[1] ?? "" };
  }
  return null;
}

/**
 * Matches for a skill query from the whole-folder index, debounced. The store's catalog is capped
 * at a thousand folders per directory; this is what lets `/skill` see the rest of the library.
 */
function useRemoteSkillMatches(
  text: string,
  caret: number,
  enabled: boolean,
): { query: string; skills: SkillEntry[]; loading: boolean } {
  const controller = useController();
  const target = enabled ? skillQueryFor(text, caret) : null;
  const query = target?.query ?? "";
  // `/skill r` searches at once; a bare `/ro` waits for two letters so built-ins get first say.
  const active = target !== null && (target.prefix === "/skill " ? query.length >= 1 : query.length >= 2);
  const [remote, setRemote] = useState<{ query: string; skills: SkillEntry[]; loading: boolean }>({
    query: "",
    skills: NO_SKILLS,
    loading: false,
  });
  const seq = useRef(0);
  useEffect(() => {
    if (!active) {
      setRemote((current) =>
        current.query === "" && current.skills.length === 0 && !current.loading
          ? current
          : { query: "", skills: NO_SKILLS, loading: false },
      );
      return;
    }
    const run = (seq.current += 1);
    // The menu must not look unknown while the answer to this keystroke is in flight.
    setRemote((current) => (current.query === query ? { ...current, loading: true } : { query, skills: NO_SKILLS, loading: true }));
    const timer = window.setTimeout(() => {
      controller
        .searchSkillEntries(query, 60)
        .then((skills) => {
          if (run === seq.current) {
            setRemote({ query, skills, loading: false });
          }
        })
        .catch(() => {
          if (run === seq.current) {
            setRemote({ query, skills: NO_SKILLS, loading: false });
          }
        });
    }, 140);
    return () => window.clearTimeout(timer);
  }, [active, query, controller]);
  return remote;
}

function slashMenuFor(
  text: string,
  caret: number,
  commands: SlashCommand[],
  skills: SkillsState | undefined,
  remoteLoading = false,
): SlashMenuView | null {
  const first = /^\/(\S*)/.exec(text);
  if (!first) {
    return null;
  }
  const loading = !skills || skills.status === "loading";
  const waiting = loading || remoteLoading;
  const error = skills?.status === "error" ? skills.error : null;
  // Only while typing the command word: a caret before the slash is not typing a command.
  if (caret >= 1 && caret <= first[0].length) {
    const query = first[1] as string;
    const items = matchSlash(commands, query);
    if (items.length > 0 || !query) {
      return { kind: "list", items, loading: waiting, error, prefix: "/" };
    }
    return waiting ? { kind: "loading", prefix: "/" } : { kind: "unknown", name: query.toLowerCase(), prefix: "/" };
  }
  const naming = /^\/skill\s+(\S*)$/i.exec(text);
  if (naming && caret === text.length) {
    const items = matchSlash(
      commands.filter((c) => c.kind === "skill"),
      naming[1] as string,
    );
    if (items.length > 0) {
      return { kind: "list", items, loading: waiting, error, prefix: "/skill " };
    }
    if (waiting) {
      return { kind: "loading", prefix: "/skill " };
    }
  }
  const parsed = parseSlash(text);
  if (!parsed || resolveSlash(parsed, commands, skills?.skills ?? []).kind !== "unknown") {
    return null;
  }
  return waiting ? { kind: "loading", prefix: "/" } : { kind: "unknown", name: parsed.name, prefix: "/" };
}

/** As many files per message as the server takes. */
const MAX_FILES = 10;

export interface ComposerProps {
  sessionId: string | null;
  cwd: string | null;
  running: boolean;
  readOnly: boolean;
  variant: "thread" | "home";
  autoFocus?: boolean;
}

export function Composer(props: ComposerProps) {
  const controller = useController();
  const draftKey = props.sessionId ?? `new:${props.cwd ?? ""}`;
  const [text, setText] = useDraft(draftKey);
  // Dictation finals arrive from outside React's render: the ref always holds the newest draft.
  const textRef = useRef(text);
  textRef.current = text;
  const [, setDictTick] = useState(0);
  useEffect(() => subscribeDictation(() => setDictTick((t) => t + 1)), []);
  const dict = dictationState();
  const dictating = dict.listening && dict.key === draftKey;
  const pendingSends = useApp((s) => (props.sessionId ? s.prefs.scheduledSends.filter((send) => send.sessionId === props.sessionId) : []));
  const nowTick = useNow(30_000, pendingSends.length > 0);
  // Terminal-style prompt recall: the index into history, and the draft it replaced.
  const [histIndex, setHistIndex] = useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const stash = useRef("");
  // Tab stops from a filled snippet: Tab/Shift-Tab walks them until the caret moves by hand.
  const [snippet, setSnippet] = useState<{ stops: SnippetStop[]; index: number; len: number } | null>(null);
  useEffect(() => {
    setHistIndex(null);
    stash.current = "";
    setSnippet(null);
  }, [draftKey]);
  // A prompt that failed to send comes back here: from the new-thread screen, or a queued send that never went.
  const handoff = useApp((s) => (s.draftHandoff?.key === draftKey ? s.draftHandoff : null));
  useEffect(() => {
    if (handoff) {
      const handed = controller.takeDraftHandoff(draftKey);
      if (handed) {
        setText(handed.text);
        if (handed.attachments?.length) {
          setFiles(restoreFiles(handed.attachments, handed.previews ?? []));
        }
        // Restored text must send again: the consume marker still names this draft.
        consumedRef.current = null;
      }
    }
  }, [handoff, draftKey, controller, setText]);
  const ref = useRef<HTMLTextAreaElement>(null);
  const ime = useImeGuard();
  // One keypress, one send: clearing is React state, so a second Enter in the same frame re-reads the
  // same draft. The marker is synchronous where state is not; only an unchanged draft matches it, so a
  // genuinely new message typed while a send is in flight still goes.
  const consumedRef = useRef<{ value: string; files: PendingFile[] | null } | null>(null);
  const tryConsume = (value: string, files: PendingFile[] | null): boolean => {
    const last = consumedRef.current;
    if (last && last.value === value && last.files === files) {
      return false;
    }
    consumedRef.current = { value, files };
    return true;
  };
  const id = useId();
  const menuId = useId();
  const mentionMenuId = useId();
  const starting = useApp((s) => Boolean(s.busy["start"]));
  const stopping = useApp((s) => (props.sessionId ? Boolean(s.busy[`stop:${props.sessionId}`]) : false));
  const steerByDefault = useApp((s) => s.prefs.steerByDefault);
  const hasText = text.trim().length > 0;
  const showStop = props.running && Boolean(props.sessionId) && !hasText;
  const shell = !props.readOnly && /^!\s*\S/.test(text);

  // Files ride along with the next message: Muse sees images itself, anything else lands in the workspace.
  const [files, setFiles] = useDraftFiles(draftKey);
  const addFiles = (incoming: Iterable<File>) => {
    if (props.readOnly) {
      return;
    }
    void readFiles(incoming).then((read) =>
      setFiles((current) => {
        const combined = [...current, ...read];
        revokePreviewUrls(combined.slice(MAX_FILES));
        return combined.slice(0, MAX_FILES);
      }),
    );
  };
  const trayRef = useRef(files);
  trayRef.current = files;
  useEffect(
    () => () => {
      // Previews regenerate from the persisted snapshots on remount; the old URLs must not linger.
      revokePreviewUrls(trayRef.current);
    },
    [],
  );
  const removeFile = (id: string) => {
    setFiles((current) => {
      const gone = current.find((file) => file.id === id);
      if (gone?.url) {
        URL.revokeObjectURL(gone.url);
      }
      return current.filter((file) => file.id !== id);
    });
  };

  // The slash menu: which commands match, which row is active, and whether Esc closed it for this word.
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const skills = useApp((s) => (props.cwd ? s.skills[props.cwd] : undefined));
  const slashing = !props.readOnly && text.startsWith("/");
  useEffect(() => {
    if (slashing && props.cwd) {
      void controller.loadSkills(props.cwd);
    }
  }, [slashing, props.cwd, controller]);
  // This session's skill allowlist narrows the menu below; loading is once per session.
  useEffect(() => {
    if (props.sessionId) {
      void controller.loadSessionSkills(props.sessionId);
    }
  }, [controller, props.sessionId]);
  const sessionSkillIds = useApp((s) => (props.sessionId ? s.sessionSkills[props.sessionId] : undefined));
  // The catalog is capped; these matches come from the whole-folder index as the user types.
  const remote = useRemoteSkillMatches(text, caret, slashing);
  const remoteQuery = slashing ? (skillQueryFor(text, caret)?.query ?? "") : "";
  const remoteSkills = remote.query === remoteQuery ? remote.skills : NO_SKILLS;
  const remoteLoading = remote.query === remoteQuery && remote.loading;
  const commands = useMemo(() => {
    const base = skills?.skills ?? [];
    // A session allowlist narrows both the loaded catalog and index matches. Explicitly typed
    // names still resolve server-side; this only governs what the menu offers and auto-matches.
    const list = Array.isArray(sessionSkillIds)
      ? [...base.filter((skill) => sessionSkillIds.includes(skill.id)), ...remoteSkills.filter((skill) => sessionSkillIds.includes(skill.id))]
      : [...base, ...remoteSkills];
    return slashCommands(list, { inThread: Boolean(props.sessionId) });
  }, [skills?.skills, remoteSkills, props.sessionId, sessionSkillIds]);
  const word = /^\/\S*/.exec(text)?.[0] ?? null;
  /** The menu for a caret position. Keys read the caret live: a restored draft moves it without a select event. */
  const menuAt = (at: number): SlashMenuView | null => {
    const view = slashing ? slashMenuFor(text, at, commands, skills, remoteLoading) : null;
    return view && dismissed !== word ? view : null;
  };
  const menu = menuAt(caret);
  const rows = menu?.kind === "list" ? menu.items.length : menu ? 1 : 0;
  const activeRow = Math.max(0, Math.min(active, rows - 1));
  useEffect(() => {
    setActive(0);
  }, [word, menu?.kind, menu?.prefix]);

  // The @file menu: paths in the project folder, drilled by directory. Only when no slash menu owns the caret.
  const [mentionItems, setMentionItems] = useState<MentionItem[] | null>(null);
  const [mentionActive, setMentionActive] = useState(0);
  const mentionSeq = useRef(0);
  const mentionToken = !menu && !props.readOnly && props.cwd ? findMentionToken(text, caret) : null;
  useEffect(() => {
    if (!mentionToken || !props.cwd) {
      setMentionItems(null);
      return;
    }
    const seq = (mentionSeq.current += 1);
    const cwd = props.cwd;
    const { dir, file } = splitMentionQuery(mentionToken.query);
    const hash = file.indexOf("#");
    const timer = setTimeout(() => {
      // `@path#sym` completes definitions inside the file instead of files.
      if (hash >= 0) {
        const rel = (dir ? `${dir}/` : "") + file.slice(0, hash);
        const query = file.slice(hash + 1).toLowerCase();
        controller
          .listFileSymbols(cwd, rel)
          .then((symbols) => {
            if (mentionSeq.current !== seq) {
              return;
            }
            const items = symbols
              .filter((sym) => sym.name.toLowerCase().includes(query))
              .slice(0, 8)
              .map((sym) => ({ rel: `${rel}#${sym.name}`, dir: false, label: `${sym.name} · ${sym.kind}`, symbol: true }));
            setMentionItems(items.length ? items : null);
            setMentionActive(0);
          })
          .catch(() => {
            if (mentionSeq.current === seq) {
              setMentionItems(null);
            }
          });
        return;
      }
      controller
        .listFiles(cwd, dir)
        .then((listing) => {
          if (mentionSeq.current !== seq) {
            return;
          }
          const query = file.toLowerCase();
          const items: MentionItem[] = [];
          for (const entry of listing.entries ?? []) {
            if (!entry.name.toLowerCase().includes(query)) {
              continue;
            }
            const isDir = entry.kind === "dir";
            items.push({ rel: (dir ? `${dir}/` : "") + entry.name + (isDir ? "/" : ""), dir: isDir });
            if (items.length >= 8) {
              break;
            }
          }
          setMentionItems(items.length ? items : null);
          setMentionActive(0);
        })
        .catch(() => {
          if (mentionSeq.current === seq) {
            setMentionItems(null);
          }
        });
    }, 150);
    return () => clearTimeout(timer);
  }, [mentionToken?.start, mentionToken?.query, props.cwd, controller, menu]);
  const mentionRow = mentionItems && mentionItems.length ? Math.max(0, Math.min(mentionActive, mentionItems.length - 1)) : 0;
  const pickMention = (item: MentionItem) => {
    if (!mentionToken) {
      return;
    }
    setSnippet(null);
    const applied = applyMention(text, caret, mentionToken.start, item.rel);
    if (item.dir) {
      // Keep the token open inside the directory: drop the trailing space the file case needs.
      const value = `${applied.value.slice(0, applied.caret - 1)}${applied.value.slice(applied.caret)}`;
      setText(value);
      setCaret(applied.caret - 1);
      requestAnimationFrame(() => {
        const el = ref.current;
        el?.focus();
        el?.setSelectionRange(applied.caret - 1, applied.caret - 1);
      });
      return;
    }
    setText(applied.value);
    setCaret(applied.caret);
    setMentionItems(null);
    requestAnimationFrame(() => {
      const el = ref.current;
      el?.focus();
      el?.setSelectionRange(applied.caret, applied.caret);
    });
  };

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4))}px`;
    // A draft restored, handed back or filled in puts the caret at the end without a select event.
    setCaret(el.selectionStart);
  }, [text]);

  useEffect(() => {
    const el = ref.current;
    if (props.autoFocus && !props.readOnly && el) {
      el.focus({ preventScroll: true });
      // Focusing puts the caret before a restored draft; carry on typing at its end instead.
      el.setSelectionRange(el.value.length, el.value.length);
      setCaret(el.value.length);
    }
  }, [props.autoFocus, props.readOnly, props.sessionId, props.cwd]);

  const submit = async (steer: boolean) => {
    if ((!hasText && files.length === 0) || props.readOnly || starting) {
      return;
    }
    // Pinned now: mention reads below await, and the send must land where it started.
    const sessionId = props.sessionId ?? null;
    const cwd = props.cwd ?? null;
    const value = text;
    const outgoing = files;
    if (!tryConsume(value, outgoing)) {
      return;
    }
    setText("");
    setHistIndex(null);
    setSnippet(null);
    setFiles([]);
    // The tray's blob previews die with the clear; the echo carries data URLs now, so nothing
    // on screen depends on them. A failed send below hands the files back with fresh previews.
    revokePreviewUrls(outgoing);
    // A new prompt takes the floor: anything being read aloud stops, and dictation stops
    // so utterances cannot land in the cleared draft.
    stopSpeech();
    stopDictation();
    if (sessionId) {
      // Queued first: the echo lands now, mentions resolve and delivery follows in the
      // background, and the destination was captured above — switching threads cannot
      // retarget it. A failure hands the text back through the draft handoff above.
      void controller.queueSend(sessionId, value, {
        cwd,
        steer,
        attachments: outgoing.map(toOutgoing),
        previews: outgoing.map(toPreview),
        displayText: value,
      });
      return;
    }
    // @file mentions, @file#symbol pins and bare paths named in the prompt resolve
    // to fenced context on the wire; the echo keeps what was typed. Unreadable
    // paths stay literal so nothing is ever lost.
    let full = value;
    const rels = props.cwd ? extractMentions(value) : [];
    const bare = props.cwd ? extractBarePaths(value, rels) : [];
    const wanted = [
      ...rels.map((rel) => ({ ...splitMentionRef(rel), bare: false })),
      ...bare.map((rel) => ({ rel, symbol: null as string | null, bare: true })),
    ].slice(0, 3);
    if (wanted.length && props.cwd) {
      const cwd = props.cwd;
      const parts: { rel: string; content: string; bare: boolean; symbol?: string }[] = [];
      for (const { rel, symbol, bare: isBare } of wanted) {
        if (!rel) {
          continue;
        }
        try {
          if (symbol && !isBare) {
            const block = await controller.readFileSymbol(cwd, rel, symbol);
            parts.push({ rel, content: block.snippet.slice(0, 20000), bare: isBare, symbol });
          } else {
            const file = await controller.readFile(cwd, rel);
            if (file.content) {
              parts.push({ rel, content: file.content.slice(0, 20000), bare: isBare });
            }
          }
        } catch {
          // Named path is missing or binary: leave the text for the model to see.
        }
      }
      full = value + buildMentionContext(parts);
    }
    const sent = await controller.send(full, {
      steer,
      attachments: outgoing.map(toOutgoing),
      previews: outgoing.map(toPreview),
      displayText: value,
      sessionId: sessionId ?? undefined,
      newThreadCwd: sessionId ? undefined : (cwd ?? undefined),
    });
    if (!sent) {
      consumedRef.current = null;
      setText(value);
      setFiles(outgoing.map(withDataPreview));
    }
  };

  /** Runs a command picked from the menu, or sends the draft as a plain prompt when Muse has no such command. */
  const runNow = async (value: string, raw: boolean) => {
    if (props.readOnly || starting) {
      return;
    }
    if (!tryConsume(value, null)) {
      return;
    }
    const sessionId = props.sessionId ?? null;
    const cwd = props.cwd ?? null;
    setText("");
    setHistIndex(null);
    stopSpeech();
    const sent = await controller.send(value, { raw, sessionId: sessionId ?? undefined, newThreadCwd: sessionId ? undefined : (cwd ?? undefined) });
    if (!sent) {
      consumedRef.current = null;
      setText(value);
    }
  };

  const fill = (prefix: string, command: SlashCommand) => {
    const next = `${prefix}${command.name} `;
    setSnippet(null);
    setText(next);
    setCaret(next.length);
    requestAnimationFrame(() => {
      const el = ref.current;
      el?.focus();
      el?.setSelectionRange(next.length, next.length);
    });
  };

  const pick = (view: SlashMenuView, command: SlashCommand) => {
    if (view.prefix === "/" && command.kind === "action" && command.runsBare) {
      void runNow(`/${command.name}`, false);
    } else {
      fill(view.prefix, command);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (ime.isImeKey(event)) {
      return;
    }
    const live = menuAt(event.currentTarget.selectionStart);
    if (live) {
      const list = live.kind === "list" ? live.items : [];
      const row = Math.max(0, Math.min(active, list.length - 1));
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && list.length > 0) {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((row + step + list.length) % list.length);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setDismissed(word);
        return;
      }
      if (event.key === "Tab" && !event.shiftKey && list[row]) {
        event.preventDefault();
        fill(live.prefix, list[row] as SlashCommand);
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        // A held Enter repeats: the first press already picked, so later ones do nothing.
        if (event.repeat) {
          return;
        }
        if (live.kind === "list" && list[row]) {
          pick(live, list[row] as SlashCommand);
        } else if (live.kind === "unknown") {
          void runNow(text, true);
        } else {
          // Skills are still loading: send anyway, and the controller resolves the command once they arrive.
          void submit(resolveSteer(props.running, event.metaKey || event.ctrlKey, steerByDefault));
        }
        return;
      }
    }
    const mentionOpen = mentionToken && mentionItems && mentionItems.length > 0;
    if (mentionOpen && mentionItems) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setMentionActive((mentionRow + step + mentionItems.length) % mentionItems.length);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setMentionItems(null);
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
        event.preventDefault();
        if (event.repeat) {
          return;
        }
        const item = mentionItems[mentionRow];
        if (item) {
          pickMention(item);
        }
        return;
      }
    }
    if (event.key === "Tab" && snippet) {
      event.preventDefault();
      const next = (snippet.index + (event.shiftKey ? -1 : 1) + snippet.stops.length) % snippet.stops.length;
      setSnippet({ ...snippet, index: next });
      const stop = snippet.stops[next]!;
      requestAnimationFrame(() => {
        ref.current?.setSelectionRange(stop.start, stop.end);
        setCaret(stop.end);
      });
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      // A held Enter repeats: the first press already sent, so later ones do nothing. Shift+Enter keeps
      // repeating, since holding it for several new lines is deliberate.
      if (event.repeat) {
        return;
      }
      void submit(resolveSteer(props.running, event.metaKey || event.ctrlKey, steerByDefault));
    } else if ((event.key === "ArrowUp" || event.key === "ArrowDown") && props.sessionId && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
      // Terminal-style history: Up walks back through sent prompts, Down walks forward to the
      // draft. Multi-line drafts keep native caret movement unless the caret is on the edge line.
      const box = event.currentTarget;
      const caret = box.selectionStart ?? 0;
      const atFirst = !box.value.slice(0, caret).includes("\n");
      const atLast = !box.value.slice(caret).includes("\n");
      const edge = event.key === "ArrowUp" ? atFirst : atLast;
      const fold = controller.store.get().threads[props.sessionId]?.fold;
      const history = fold ? promptHistory(fold) : [];
      if (edge && history.length > 0 && (histIndex !== null || !hasText)) {
        event.preventDefault();
        if (histIndex === null) {
          stash.current = text;
        }
        const next = event.key === "ArrowUp" ? (histIndex === null ? 0 : Math.min(histIndex + 1, history.length - 1)) : histIndex === null ? -1 : histIndex - 1;
        if (next < 0) {
          setHistIndex(null);
          setText(stash.current);
          setCaret(stash.current.length);
          requestAnimationFrame(() => ref.current?.setSelectionRange(stash.current.length, stash.current.length));
        } else {
          setHistIndex(next);
          setText(history[next]!);
          setCaret(history[next]!.length);
          requestAnimationFrame(() => {
            const length = ref.current?.value.length ?? 0;
            ref.current?.setSelectionRange(length, length);
          });
        }
        return;
      }
      if (event.key === "ArrowUp") {
        setHistIndex(null);
      }
    } else if (event.key === "Escape" && props.running && !hasText && props.sessionId) {
      event.preventDefault();
      void controller.stop(props.sessionId);
    }
  };

  const threadTitle = useApp((s) => (props.sessionId ? (s.sessions[props.sessionId]?.title ?? null) : null));
  const placeholder = props.readOnly
    ? "Read-only while another Muse session has this thread open"
    : props.running
      ? steerByDefault
        ? `Steer this turn, or press ${MOD}+Enter to queue for later`
        : `Queue a follow-up, or press ${MOD}+Enter to add it to this turn`
      : props.variant === "home"
        ? "Describe a change, a fix, or a question about the code. Use @path to point at files."
        : "Reply, or ask for the next change";

  const sendLabel = showStop
    ? "Stop the turn"
    : shell
      ? "Run command"
      : props.running
        ? steerByDefault
          ? "Steer turn"
          : "Queue message"
        : "Send";

  return (
    <div
      className={cn(
        "relative min-w-0 max-w-full rounded-[18px] bg-raised shadow-[0_0_0_1px_var(--border-strong),0_1px_2px_oklch(0_0_0/0.05)] transition-shadow duration-150 ease-out focus-within:shadow-[0_0_0_1px_color-mix(in_oklch,var(--fg)_30%,transparent),0_2px_8px_-2px_oklch(0_0_0/0.12)]",
        props.readOnly && "opacity-75",
      )}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          ref.current?.focus();
        }
      }}
      onDragOver={(event) => {
        if (event.dataTransfer?.types?.includes("Files")) {
          event.preventDefault();
        }
      }}
      onDrop={(event) => {
        if (event.dataTransfer?.files?.length) {
          event.preventDefault();
          addFiles(Array.from(event.dataTransfer.files));
        }
      }}
    >
      {menu ? (
        <SlashMenu
          id={menuId}
          state={menu}
          placement={props.variant === "home" ? "below" : "above"}
          active={activeRow}
          onActive={setActive}
          onPick={(command) => pick(menu, command)}
          onSendRaw={() => void runNow(text, true)}
        />
      ) : null}
      {!menu && mentionToken && mentionItems && mentionItems.length ? (
        <MentionMenu
          id={mentionMenuId}
          items={mentionItems}
          active={mentionRow}
          placement={props.variant === "home" ? "below" : "above"}
          onActive={setMentionActive}
          onPick={pickMention}
        />
      ) : null}
      {/* Names the thread, so landing in the composer says which conversation a message would go to. */}
      <label htmlFor={id} className="sr-only">
        {threadTitle ? `Message Muse in ${threadTitle}` : "Message Muse"}
      </label>
      <TopContextMeter sessionId={props.sessionId}>
        <TemplatesPicker
          side="bottom"
          draft={text}
          cwd={props.cwd}
          disabled={props.readOnly}
          onFill={(filled, stops) => {
            setText(filled);
            ref.current?.focus();
            if (stops.length > 0) {
              setSnippet({ stops, index: 0, len: filled.length });
              const first = stops[0]!;
              requestAnimationFrame(() => {
                ref.current?.setSelectionRange(first.start, first.end);
                setCaret(first.end);
              });
            } else {
              setSnippet(null);
            }
          }}
        />
        <PolishPicker
          side="bottom"
          draft={text}
          disabled={props.readOnly}
          onApply={(original, mode) => {
            void (async () => {
              const polished = await controller.polishDraftText(original, mode);
              if (!polished || polished === original) {
                return;
              }
              if (textRef.current !== original) {
                controller.toast("info", "Draft changed", "Polish discarded; what you typed meanwhile stays.");
                return;
              }
              setText(polished);
              ref.current?.focus();
              const label = mode === "tighten" ? "Tightened" : mode === "expand" ? "Expanded" : "Tone fixed";
              controller.toast("success", `Draft polished: ${label.toLowerCase()}`, undefined, {
                label: "Undo",
                run: () => setText(original),
              });
            })();
          }}
        />
        {props.sessionId ? (
          <SchedulePicker
            side="bottom"
            draft={text}
            hasFiles={files.length > 0}
            disabled={props.readOnly}
            onSchedule={(atMs) => {
              if (!props.sessionId) {
                return;
              }
              const id = controller.scheduleSend(props.sessionId, text, atMs);
              if (id) {
                setText("");
                setHistIndex(null);
                setSnippet(null);
              }
            }}
          />
        ) : null}
        {props.sessionId ? (
          <Tip label="Search sent prompts">
            <IconButton size="md" label="Search sent prompts" onClick={() => setHistoryOpen(true)}>
              <ClockCounterClockwiseIcon size={15} className="text-sky-600 dark:text-sky-400" />
            </IconButton>
          </Tip>
        ) : null}
        {props.sessionId && !props.readOnly ? (
          <Tip label="Queue as batch: separate sections with a --- line">
            <IconButton
              size="md"
              label="Queue as batch"
              disabled={starting}
              onClick={() => {
                const parts = splitBatch(text);
                if (parts.length < 2) {
                  controller.toast("info", "Nothing to batch yet", "Separate sections with a --- line on its own, then queue each as its own prompt.");
                  return;
                }
                stopSpeech();
                stopDictation();
                void controller.sendBatch(props.sessionId as string, parts).then((ok) => {
                  if (ok) {
                    setText("");
                    setHistIndex(null);
                    setSnippet(null);
                  }
                });
              }}
            >
              <StackIcon size={15} className="text-violet-600 dark:text-violet-400" />
            </IconButton>
          </Tip>
        ) : null}
      </TopContextMeter>
      {shell ? (
        <div className="flex items-center gap-1.5 px-4 pt-2.5 text-xs text-muted">
          <TerminalWindowIcon size={13} className="shrink-0" />
          <span className="truncate">
            MuseCodeIcon runs this{props.cwd ? ` in ${basename(props.cwd)}` : ""}; the output stays here until you send it to Muse
          </span>
        </div>
      ) : null}
      <AttachmentTray files={files} onRemove={removeFile} />
      {dictating && dict.interim ? (
        <p aria-live="polite" className="truncate px-4 pt-2 text-sm text-subtle italic">
          …{dict.interim}
        </p>
      ) : null}
      {pendingSends.length > 0 ? (
        <div className="flex flex-col gap-1 px-4 pt-2">
          {pendingSends.map((send) => (
            <p key={send.id} className="flex items-center gap-2 text-xs text-subtle">
              <ClockIcon size={12} className="shrink-0" aria-hidden="true" />
              <span className="shrink-0 font-medium">Sending {formatCountdown(send.at, nowTick)}</span>
              <span className="min-w-0 flex-1 truncate">{send.text.replace(/\s+/g, " ")}</span>
              <button
                type="button"
                onClick={() => controller.cancelScheduledSend(send.id)}
                className="shrink-0 rounded-md px-1.5 py-0.5 text-xs text-subtle hover:bg-hover hover:text-fg"
              >
                Cancel
              </button>
            </p>
          ))}
        </div>
      ) : null}
      <textarea
        id={id}
        ref={ref}
        {...{ [FOCUS_HOME]: "" }}
        data-composer-input=""
        value={text}
        rows={props.variant === "home" ? 3 : 1}
        disabled={props.readOnly}
        placeholder={placeholder}
        spellCheck
        role={menu || (mentionToken && mentionItems?.length) ? "combobox" : undefined}
        aria-expanded={menu || (mentionToken && mentionItems?.length) ? true : undefined}
        aria-controls={menu ? menuId : mentionToken && mentionItems?.length ? mentionMenuId : undefined}
        aria-autocomplete={menu || (mentionToken && mentionItems?.length) ? "list" : undefined}
        aria-activedescendant={
          menu ? slashOptionId(menuId, activeRow) : mentionToken && mentionItems?.length ? mentionOptionId(mentionMenuId, mentionRow) : undefined
        }
        onChange={(event) => {
          const next = event.currentTarget.value;
          setText(next);
          setCaret(event.currentTarget.selectionStart);
          // Typing inside the current stop shifts the later ones by the length drift.
          setSnippet((prev) => {
            if (!prev || next.length === prev.len) {
              return prev;
            }
            const delta = next.length - prev.len;
            return {
              ...prev,
              len: next.length,
              stops: prev.stops.map((s, i) =>
                i <= prev.index ? s : { start: Math.max(0, s.start + delta), end: Math.max(0, s.end + delta) },
              ),
            };
          });
          // Editing a recalled prompt forks it: the next Up starts over from the newest.
          setHistIndex(null);
          if (!event.currentTarget.value.startsWith("/")) {
            setDismissed(null);
          }
        }}
        // A caret move by hand leaves snippet mode; programmatic selections do not fire this.
        onSelect={(event) => {
          setCaret(event.currentTarget.selectionStart);
          setSnippet(null);
        }}
        onKeyDown={onKeyDown}
        onKeyUp={ime.onKeyUp}
        onCompositionStart={ime.onCompositionStart}
        onCompositionEnd={ime.onCompositionEnd}
        onBlur={() => setDismissed(word)}
        onFocus={() => setDismissed(null)}
        onPaste={(event) => {
          const dt = event.clipboardData;
          if (!dt) {
            return;
          }
          if (dt.files?.length) {
            event.preventDefault();
            addFiles(Array.from(dt.files));
            return;
          }
          const pasted = dt.getData("text/plain");
          if (!pasted) {
            return;
          }
          const el = event.currentTarget;
          const value = el.value;
          const s = el.selectionStart ?? value.length;
          const e = el.selectionEnd ?? value.length;
          const selected = value.slice(s, e);
          const insert = (snippet: string, caret: number) => {
            event.preventDefault();
            const next = value.slice(0, s) + snippet + value.slice(e);
            setText(next);
            setCaret(caret);
            setHistIndex(null);
            setSnippet(null);
            if (!next.startsWith("/")) {
              setDismissed(null);
            }
            requestAnimationFrame(() => {
              ref.current?.setSelectionRange(caret, caret);
            });
          };
          const url = pasted.trim();
          // A URL over selected text becomes a link.
          if (selected && !selected.includes("\n") && isBareUrl(pasted)) {
            const link = `[${selected}](${url})`;
            insert(link, s + link.length);
            return;
          }
          // A lone URL pastes exactly as copied: no title fetch, no rewrite.
          if (looksLikeCode(pasted)) {
            const fenced = fencePaste(pasted);
            insert(fenced, s + fenced.length);
          }
          // Anything else pastes as it always has.
        }}
        className={cn(
          "block max-h-[40vh] min-h-[52px] w-full min-w-0 max-w-full resize-none overflow-x-hidden bg-transparent px-4 pb-1.5 text-md leading-relaxed text-fg outline-none [field-sizing:content] [overflow-wrap:anywhere] whitespace-pre-wrap placeholder:text-subtle focus-visible:outline-none disabled:cursor-not-allowed",
          shell ? "pt-1.5 font-mono text-sm" : "pt-3.5",
        )}
      />
      {/* One line that never wraps: the pickers squeeze, then scroll, so the meters and the send button stay pinned at the right. */}
      <div className="flex min-w-0 items-center gap-0.5 px-2 pb-2">
        {/* The new-thread composer sits high, so its menus open downward; they still flip when there is no room. */}
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <AttachButton onFiles={(picked) => addFiles(Array.from(picked))} disabled={props.readOnly || files.length >= MAX_FILES} />
          <TaskModePicker sessionId={props.sessionId} side={props.variant === "home" ? "bottom" : "top"} />
          <ModelPicker sessionId={props.sessionId} side={props.variant === "home" ? "bottom" : "top"} />
          <EffortPicker side={props.variant === "home" ? "bottom" : "top"} />
          <AccessPicker sessionId={props.sessionId} side={props.variant === "home" ? "bottom" : "top"} />
          <AccountPicker sessionId={props.sessionId} cwd={props.cwd} variant={props.variant} />
        </div>
        {props.sessionId ? <SpeedReadout sessionId={props.sessionId} /> : null}
        {props.sessionId ? <CostMeter sessionId={props.sessionId} /> : null}
        <DraftEstimate sessionId={props.sessionId} text={text} />
        {props.running && props.sessionId && hasText ? (
          <Tip label="Stop the turn" shortcut={["Esc"]}>
            <IconButton
              size="md"
              label="Stop the turn"
              disabled={stopping}
              onClick={() => {
                stopSpeech();
                return void controller.stop(props.sessionId as string);
              }}
            >
              <SquareIcon weight="fill" size={11} />
            </IconButton>
          </Tip>
        ) : null}
        {!props.readOnly ? (
          <DictateButton
            draftKey={draftKey}
            disabled={starting}
            textRef={textRef}
            onText={setText}
            onHeard={() => {
              requestAnimationFrame(() => {
                const el = ref.current;
                if (el) {
                  el.focus();
                  el.setSelectionRange(el.value.length, el.value.length);
                  setCaret(el.value.length);
                }
              });
            }}
          />
        ) : null}
        <Tip label={sendLabel} shortcut={[showStop ? "Esc" : "Enter"]}>
          <button
            type="button"
            aria-label={
              showStop ? "Stop the turn" : shell ? "Run command" : props.running ? (steerByDefault ? "Steer turn" : "Queue message") : "Send message"
            }
            disabled={showStop ? stopping : (!hasText && files.length === 0) || props.readOnly || starting}
            onClick={() => {
              stopSpeech();
              return showStop ? void controller.stop(props.sessionId as string) : void submit(resolveSteer(props.running, false, steerByDefault));
            }}
            className={cn(
              "ml-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-[transform,background-color,color] duration-150 active:scale-95",
              showStop ? "bg-inverse text-inverse-fg" : "bg-accent text-accent-fg hover:bg-accent-hover disabled:bg-active disabled:text-subtle",
            )}
          >
            <SwapIcon value={starting || stopping ? "busy" : showStop ? "stop" : "send"}>
              {starting || stopping ? (
                <Spinner size={13} />
              ) : showStop ? (
                <SquareIcon weight="fill" size={11} />
              ) : (
                <ArrowUpIcon size={16} />
              )}
            </SwapIcon>
          </button>
        </Tip>
      </div>
      {props.sessionId ? (
        <HistoryPalette
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          sessionId={props.sessionId}
          onPick={(prompt) => {
            setText(prompt);
            setHistIndex(null);
            ref.current?.focus();
            requestAnimationFrame(() => {
              ref.current?.setSelectionRange(prompt.length, prompt.length);
              setCaret(prompt.length);
            });
          }}
        />
      ) : null}
    </div>
  );
}

const ToolbarTrigger = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { icon: ReactNode; label: ReactNode; tone?: "warn" }
>(function ToolbarTrigger({ icon, label, tone, className, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      {...rest}
      className={cn(
        "inline-flex h-7 max-w-[240px] min-w-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted transition-colors duration-100 hover:bg-hover hover:text-fg data-[state=open]:bg-hover data-[state=open]:text-fg",
        tone === "warn" && "text-warn-text hover:text-warn-text",
        className,
      )}
    >
      <span className="shrink-0">{icon}</span>
      <span className="flex min-w-0 items-center truncate">{label}</span>
      <CaretDownIcon size={12} className="shrink-0 opacity-60" />
    </button>
  );
});

/** Marks contributor-tier models. In menus the option's description explains it; elsewhere a tooltip does. */
function ContributorBadge(props: { tip?: boolean }) {
  const badge = <span className="shrink-0 rounded-[5px] bg-warn-soft px-1 py-px text-2xs font-medium text-warn-text">Contributor</span>;
  return props.tip ? <Tip label="Your chats may be used to improve Meta's products">{badge}</Tip> : badge;
}

/** Which way a composer menu opens: away from the screen edge the composer sits against. */
type PickerSide = "top" | "bottom";

const TASK_MODE_ORDER: TaskMode[] = ["build", "supervised", "plan", "research", "debug"];

/** What the thread is doing: frames plain prompts, and tunes the fallback chips. Permissions stay separate. */
function TaskModePicker(props: { sessionId: string | null; side: PickerSide }) {
  const controller = useController();
  const open = useApp((s) => s.picker === "taskMode");
  const current = useApp((s) => (props.sessionId ? (s.prefs.threadModes[props.sessionId] ?? s.prefs.defaultTaskMode) : s.prefs.defaultTaskMode));
  return (
    <Menu open={open} onOpenChange={(next) => (next ? controller.setPicker("taskMode") : controller.closePicker("taskMode"))}>
      <MenuTrigger asChild>
        <ToolbarTrigger
          icon={<WrenchIcon size={13} className="text-orange-600 dark:text-orange-400" />}
          label={
            <>
              <span className="sr-only">Task mode: </span>
              <span className="truncate">{TASK_MODES[current].label}</span>
            </>
          }
        />
      </MenuTrigger>
      <MenuContent side={props.side} className="w-[330px]">
        <MenuLabel>{props.sessionId ? "Task mode for this thread" : "Task mode for new threads"}</MenuLabel>
        <MenuRadioGroup value={current} onValueChange={(value) => controller.setTaskMode(props.sessionId, value as TaskMode)}>
          {TASK_MODE_ORDER.map((mode) => (
            <MenuOption
              key={mode}
              value={mode}
              tone={seedTone(mode)}
              label={TASK_MODES[mode].label}
              description={TASK_MODES[mode].desc}
            />
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** Saved prompt starters: fill the composer from one, or keep the current draft as one. */
const SCHEDULE_QUICK = [
  { label: "In 15 minutes", minutes: 15 },
  { label: "In 30 minutes", minutes: 30 },
  { label: "In 1 hour", minutes: 60 },
  { label: "In 3 hours", minutes: 180 },
];

/** Holds the draft for later instead of sending it now. */
function SchedulePicker(props: { side: PickerSide; draft: string; hasFiles: boolean; disabled: boolean; onSchedule: (atMs: number) => void }) {
  const controller = useController();
  const open = useApp((s) => s.picker === "schedule");
  const [custom, setCustom] = useState("");
  const blocked = !props.draft.trim() || props.hasFiles || props.disabled;
  const pick = (atMs: number) => {
    controller.closePicker("schedule");
    props.onSchedule(atMs);
  };
  return (
    <Menu open={open} onOpenChange={(next) => (next ? controller.setPicker("schedule") : controller.closePicker("schedule"))}>
      <MenuTrigger asChild>
        <ToolbarTrigger icon={<ClockIcon size={13} className="text-cyan-600 dark:text-cyan-400" />} label="Schedule" />
      </MenuTrigger>
      <MenuContent side={props.side} className="w-[280px]">
        <MenuLabel>Send this draft later</MenuLabel>
        {SCHEDULE_QUICK.map((opt) => (
          <MenuItem key={opt.label} disabled={blocked} onSelect={() => pick(Date.now() + opt.minutes * 60_000)}>
            {opt.label}
          </MenuItem>
        ))}
        <MenuSeparator />
        <div className="flex items-center gap-1.5 px-2 py-1.5">
          <input
            type="datetime-local"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            aria-label="Custom send time"
            disabled={blocked}
            className="h-7 min-w-0 flex-1 rounded-md bg-sunken px-2 text-xs text-fg outline-none [color-scheme:light_dark] placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-45"
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={blocked || !custom}
            onClick={() => {
              const at = Date.parse(custom);
              if (!Number.isNaN(at)) {
                setCustom("");
                pick(at);
              }
            }}
          >
            Set
          </Button>
        </div>
        <p className="px-2.5 py-1.5 text-xs text-subtle">Text only — detach files first. Fires while the app runs; survives restarts.</p>
      </MenuContent>
    </Menu>
  );
}

const POLISH_OPTIONS: { mode: PolishMode; label: string; hint: string }[] = [
  { mode: "tighten", label: "Tighten", hint: "Fewer words, same ask" },
  { mode: "expand", label: "Expand", hint: "Goal, context, steps" },
  { mode: "tone", label: "Fix tone", hint: "Grammar and polish" },
];

/** One cheap model rewrite of the draft, with Undo when it lands. */
function PolishPicker(props: { side: PickerSide; draft: string; disabled: boolean; onApply: (original: string, mode: PolishMode) => void }) {
  const controller = useController();
  const open = useApp((s) => s.picker === "polish");
  const busy = useApp((s) => Boolean(s.busy["polish"]));
  const empty = !props.draft.trim();
  return (
    <Menu open={open} onOpenChange={(next) => (next ? controller.setPicker("polish") : controller.closePicker("polish"))}>
      <MenuTrigger asChild>
        <ToolbarTrigger icon={busy ? <Spinner size={13} /> : <SparkleIcon size={13} className="text-fuchsia-600 dark:text-fuchsia-400" />} label="Polish" />
      </MenuTrigger>
      <MenuContent side={props.side} className="w-[280px]">
        <MenuLabel>Polish the draft</MenuLabel>
        {POLISH_OPTIONS.map((opt) => (
          <MenuItem
            key={opt.mode}
            hint={opt.hint}
            disabled={empty || busy || props.disabled}
            onSelect={() => {
              controller.closePicker("polish");
              props.onApply(props.draft, opt.mode);
            }}
          >
            {opt.label}
          </MenuItem>
        ))}
        <p className="px-2.5 py-1.5 text-xs text-subtle">One cheap model call on your plan; Undo brings the draft back.</p>
      </MenuContent>
    </Menu>
  );
}

function TemplatesPicker(props: { side: PickerSide; draft: string; cwd: string | null; onFill: (text: string, stops: SnippetStop[]) => void; disabled: boolean }) {
  const controller = useController();
  const open = useApp((s) => s.picker === "templates");
  const templates = useApp((s) => s.prefs.templates);
  const [name, setName] = useState("");
  const save = () => {
    controller.saveTemplate(name, props.draft);
    setName("");
    controller.closePicker("templates");
  };
  return (
    <Menu open={open} onOpenChange={(next) => (next ? controller.setPicker("templates") : controller.closePicker("templates"))}>
      <MenuTrigger asChild>
        <ToolbarTrigger icon={<BookmarkSimpleIcon size={13} className="text-amber-600 dark:text-amber-400" />} label="Templates" />
      </MenuTrigger>
      <MenuContent side={props.side} className="w-[330px]">
        <MenuLabel>Prompt templates</MenuLabel>
        {templates.length === 0 ? (
          <p className="px-2.5 py-2 text-xs text-subtle">None yet. Type a prompt above, name it below, and keep it.</p>
        ) : (
          templates.map((template) => {
            const fields = countPlaceholders(template.text);
            return (
              <div key={template.name} className="group/tpl flex items-center gap-1">
                <MenuItem
                  icon={<NotePencilIcon size={14} />}
                  hint={fields > 0 ? `${fields} field${fields === 1 ? "" : "s"}` : `${template.text.length} chars`}
                  onSelect={() => {
                    const expanded = expandSnippet(template.text, snippetContext(new Date(), props.cwd ?? ""));
                    props.onFill(expanded.text, expanded.stops);
                    controller.closePicker("templates");
                  }}
                >
                  {template.name}
                </MenuItem>
              <button
                type="button"
                aria-label={`Delete ${template.name}`}
                title={`Delete ${template.name}`}
                onClick={() => controller.deleteTemplate(template.name)}
                className="mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-subtle opacity-0 transition-all hover:bg-hover hover:text-fg group-hover/tpl:opacity-100 focus-visible:opacity-100"
              >
                <TrashIcon size={13} />
              </button>
              </div>
            );
          })
        )}
        <MenuSeparator />
        <p className="px-2.5 pt-1 text-xs text-subtle">{"${1:label} fields tab through; ${date}, ${time} and ${cwd} fill in."}</p>
        <div className="flex items-center gap-1.5 px-2 py-1.5">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                save();
              }
            }}
            placeholder="Name this draft…"
            aria-label="Template name"
            spellCheck={false}
            className="h-7 min-w-0 flex-1 rounded-md bg-sunken px-2 text-xs text-fg outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent"
          />
          <Button size="sm" variant="secondary" disabled={!name.trim() || !props.draft.trim() || props.disabled} onClick={save}>
            Save
          </Button>
        </div>
      </MenuContent>
    </Menu>
  );
}

/** A router model row in one line: route state, then price, window and tool support when known. */
function routerModelHint(active: boolean, model: PickerModel): string {
  const parts = [active ? "Active router" : "Switch to this router"];
  if (model.cost) {
    parts.push(`${formatCost(model.cost.input, model.cost.currency ?? "USD")}/${formatCost(model.cost.output, model.cost.currency ?? "USD")} per M`);
  }
  if (typeof model.contextLimit === "number") {
    parts.push(`${formatTokens(model.contextLimit)} context`);
  }
  if (!model.capabilities.tools) {
    parts.push("no tools");
  }
  return parts.join(" · ");
}

function ModelPicker(props: { sessionId: string | null; side: PickerSide }) {
  const controller = useController();
  const open = useApp((s) => s.picker === "model");
  const models = useApp((s) => s.models);
  const sessionModel = useApp((s) =>
    props.sessionId ? (s.threads[props.sessionId]?.fold.meta.modelId ?? s.sessions[props.sessionId]?.modelId ?? null) : null,
  );
  const preferred = useApp((s) => s.prefs.defaultModelId);
  const current = props.sessionId ? sessionModel : (preferred ?? models.find((m) => m.isDefault)?.modelId ?? null);
  const model = models.find((m) => m.modelId === current);
  const contributor = model?.contributor ?? /contributor/i.test(current ?? "");
  const providers = useApp((s) => s.providers);
  const columns = providers?.columns ?? [];
  // The router the app is routed through, when it is no longer offerable at all.
  const offlineRouter = providers?.activeId && !columns.some((c) => c.providerId === providers.activeId)
    ? providers.activeId
    : null;
  const offlineName = offlineRouter
    ? (providers?.routers.find((r) => r.id === offlineRouter)?.name ?? offlineRouter)
    : "";
  const activeColumn = providers?.activeId ? columns.find((c) => c.providerId === providers.activeId) : undefined;
  const activeVariant = providers?.activeVariant ?? null;
  const selectedValue =
    activeColumn && current
      ? activeVariant && activeVariant.routerId === activeColumn.providerId && activeVariant.modelId === current
        ? `${activeColumn.providerId}::${current}::${activeVariant.variantId}`
        : `${activeColumn.providerId}::${current}`
      : current;
  const activeVariantLabel =
    activeVariant && activeColumn && activeVariant.routerId === activeColumn.providerId && activeVariant.modelId === current
      ? (activeColumn.models.find((m) => m.id === current)?.variants.find((v) => v.id === activeVariant.variantId)?.label ?? null)
      : null;
  return (
    <Menu open={open} onOpenChange={(next) => (next ? controller.setPicker("model") : controller.closePicker("model"))}>
      <MenuTrigger asChild>
        <ToolbarTrigger
          icon={<CpuIcon size={13} className="text-blue-600 dark:text-blue-400" />}
          label={
            <>
              {/* Name comes from the content, so it always contains the visible text (voice control). */}
              <span className="sr-only">Model: </span>
              <span className="truncate">
                {modelDisplayName(current)}
                {activeVariantLabel ? ` · ${activeVariantLabel}` : ""}
              </span>
              {contributor ? (
                <span className="ml-1.5">
                  <ContributorBadge tip />
                </span>
              ) : null}
            </>
          }
        />
      </MenuTrigger>
      <MenuContent side={props.side} className="w-[330px]">
        {offlineRouter ? (
          <div className="mx-1 mb-1 rounded-md bg-sunken px-2 py-1.5">
            <p className="text-xs text-fg">{offlineName} is offline.</p>
            <p className="mt-0.5 text-2xs text-muted">New turns will fail until you switch back. Your draft is kept.</p>
            <Button size="sm" variant="secondary" className="mt-1.5" onClick={() => void controller.switchProvider(null)}>
              Back to Meta
            </Button>
          </div>
        ) : null}
        {models.length === 0 && columns.length === 0 ? (
          <p className="px-2 pb-2 text-xs text-muted">The model list loads once Muse is running.</p>
        ) : (
          <div className="max-h-[60vh] overflow-y-auto">
            {/* Meta is always the first column: it is the default and cannot be removed. */}
            <MenuLabel>Meta</MenuLabel>
            <MenuRadioGroup
              value={selectedValue ?? ""}
              onValueChange={(value) => {
                if (!value.includes("::")) {
                  void controller.setModel(value);
                }
              }}
            >
              {models.map((m) => (
                <MenuOption
                  key={m.modelId}
                  value={m.modelId}
                  tone={seedTone(m.modelId)}
                  label={modelDisplayName(m.modelId)}
                  badge={m.contributor ? <ContributorBadge /> : null}
                  description={modelHint(m)}
                />
              ))}
            </MenuRadioGroup>
            {/* One column per router that is configured, enabled and healthy — nothing else. */}
            {columns.map((column) => (
              <div key={column.providerId}>
                <MenuLabel>{column.name}</MenuLabel>
                <MenuRadioGroup
                  value={selectedValue ?? ""}
                  onValueChange={(value) => {
                    const [providerId, modelId, variantId] = value.split("::");
                    if (!providerId || !modelId) {
                      return;
                    }
                    if (variantId) {
                      const variant = column.models.find((m) => m.id === modelId)?.variants.find((v) => v.id === variantId);
                      if (variant) {
                        void controller.selectVariant(providerId, modelId, variantId, variant.effort);
                      }
                      return;
                    }
                    void controller.selectProviderModel(providerId, modelId);
                  }}
                >
                  {column.models.flatMap((model) => [
                    <MenuOption
                      key={`${column.providerId}::${model.id}`}
                      value={`${column.providerId}::${model.id}`}
                      tone={seedTone(model.id)}
                      label={model.id}
                      description={routerModelHint(column.providerId === providers?.activeId, model)}
                    />,
                    ...model.variants.map((variant) => {
                      const live =
                        activeVariant?.routerId === column.providerId && activeVariant?.modelId === model.id && activeVariant?.variantId === variant.id;
                      return (
                        <MenuOption
                          key={`${column.providerId}::${model.id}::${variant.id}`}
                          value={`${column.providerId}::${model.id}::${variant.id}`}
                          tone={seedTone(`${model.id}::${variant.id}`)}
                          label={`↳ ${variant.label}`}
                          description={live ? "Active variant" : "Switch to this variant"}
                        />
                      );
                    }),
                  ])}
                </MenuRadioGroup>
              </div>
            ))}
            {columns.length > 0 ? (
              <p className="px-2 pb-2 pt-1 text-2xs text-subtle">
                Small local models are weaker at agentic tool use than Meta's.
              </p>
            ) : null}
          </div>
        )}
      </MenuContent>
    </Menu>
  );
}

/**
 * Sets the project's default account for new threads (`startThread` reads `project.defaultAccountId`); no
 * transient state of its own. Shows only on the new-thread composer, and only once accounts exist. On an
 * existing thread the account is fixed at spawn and shown by the sidebar badge instead.
 */
function AccountPicker(props: { sessionId: string | null; cwd: string | null; variant: "thread" | "home" }) {
  const controller = useController();
  const accounts = useApp((s) => s.accounts);
  const open = useApp((s) => s.picker === "account");
  const current = useApp((s) => s.projects.find((p) => p.cwd === props.cwd)?.defaultAccountId ?? null);
  // An SSH project runs on the remote host's own login; a local account cannot reach it.
  if (props.sessionId !== null || !props.cwd || isSshPath(props.cwd) || !(accounts && accounts.length > 0)) {
    return null;
  }
  const label = accounts.find((a) => a.id === current)?.name ?? "Default login";
  return (
    <Menu open={open} onOpenChange={(next) => (next ? controller.setPicker("account") : controller.closePicker("account"))}>
      <MenuTrigger asChild>
        <ToolbarTrigger aria-label={`Account: ${label}`} icon={<UserIcon size={13} />} label={<span className="truncate">{label}</span>} />
      </MenuTrigger>
      <MenuContent side={props.variant === "home" ? "bottom" : "top"} className="w-[300px]">
        <MenuLabel>Account</MenuLabel>
        <MenuRadioGroup
          value={current ?? ""}
          onValueChange={(value) => void controller.setProjectDefaultAccount(props.cwd as string, value || null)}
        >
          <MenuOption value="" label="Default login" />
          {accounts.map((a) => (
            <MenuOption key={a.id} value={a.id} label={a.name} description={a.hasLogin ? (a.email ?? "Signed in") : "Not signed in"} />
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** Effort levels on the faster-to-smarter scale. Auto sits outside it: Muse picks per turn. */
export const LEVELS: { value: ReasoningEffort; label: string; description: string }[] = [
  { value: "none", label: "Off", description: "Answers right away, without reasoning" },
  { value: "minimal", label: "Minimal", description: "A quick think before answering" },
  { value: "low", label: "Low", description: "Light reasoning for simple changes" },
  { value: "medium", label: "Medium", description: "Balanced speed and depth" },
  { value: "high", label: "High", description: "Thinks harder problems through" },
  { value: "xhigh", label: "Extra high", description: "Deep reasoning for tricky work" },
  // No Ultra: Muse Code 1.3.0 sends "ultra" to the model as "max", and the CLI stopped offering it.
  { value: "max", label: "Max", description: "The slowest and most thorough" },
];
const TOP = LEVELS.length - 1;
// Where the slider rests while Auto is on and nothing was picked yet: Medium.
const RESTING = 3;

/** Reasoning effort as a stepped slider in a popover, after the Claude desktop effort control. */
function EffortPicker(props: { side: PickerSide }) {
  const controller = useController();
  const open = useApp((s) => s.picker === "effort");
  const effort = useApp((s) => s.prefs.effort);
  const [resting, setResting] = useState(RESTING);
  const thumb = useRef<HTMLSpanElement>(null);
  const switchId = useId();
  const picked = LEVELS.findIndex((l) => l.value === effort);
  const auto = picked < 0;
  const position = auto ? resting : picked;
  const label = auto ? "Auto" : (LEVELS[picked]?.label ?? "Auto");
  const ultra = !auto && picked === TOP;
  const choose = (index: number) => {
    const level = LEVELS[index];
    if (level) {
      setResting(index);
      controller.setEffort(level.value);
    }
  };
  return (
    <Popover.Root open={open} onOpenChange={(next) => (next ? controller.setPicker("effort") : controller.closePicker("effort"))}>
      <Popover.Trigger asChild>
        <ToolbarTrigger aria-label={`Reasoning effort: ${label}`} icon={<BrainIcon size={13} className="text-purple-600 dark:text-purple-400" />} label={label} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={props.side}
          align="start"
          sideOffset={6}
          {...FLOATING}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            thumb.current?.focus();
          }}
          className="pop z-[var(--z-dropdown)] w-[300px] max-w-[calc(100dvw-24px)] rounded-xl bg-raised p-3.5 text-fg shadow-pop outline-none"
        >
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted">Effort</span>
            <span className={cn("text-sm font-semibold", !auto && picked === TOP ? "text-accent-text" : "text-fg")}>{label}</span>
            <span className="flex-1" />
            <Tip label="Higher effort thinks longer for more thorough answers, but each turn takes more time.">
              <button
                type="button"
                aria-label="What effort does"
                className="-m-1 rounded-full p-1 text-subtle transition-colors duration-100 hover:text-fg"
              >
                <QuestionIcon size={15} />
              </button>
            </Tip>
          </div>
          <div className="mt-4 flex justify-between text-xs text-subtle">
            <span>Faster</span>
            <span>Smarter</span>
          </div>
          <Slider.Root
            min={0}
            max={TOP}
            step={1}
            value={[position]}
            onValueChange={([index]) => {
              if (index !== undefined) {
                choose(index);
              }
            }}
            aria-label="Reasoning effort"
            className={cn("effort-slider relative mt-2 flex h-8 touch-none items-center select-none", auto && "opacity-60")}
          >
            <Slider.Track className="relative h-full grow overflow-hidden rounded-lg bg-active">
              <Slider.Range className={cn("effort-range absolute h-full overflow-hidden", ultra ? "bg-accent-soft" : "bg-fg/15")}>
                {ultra ? <PixelFlow className="text-accent-text" /> : null}
              </Slider.Range>
              {/* One dot per level, inset by half the thumb so each sits exactly where the thumb stops. */}
              {ultra ? null : (
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-[9px] left-[9px]">
                  {LEVELS.map((level, index) => (
                    <span
                      key={level.value}
                      className="absolute top-1/2 size-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg/30"
                      style={{ left: `${(index / TOP) * 100}%` }}
                    />
                  ))}
                </span>
              )}
            </Slider.Track>
            <Slider.Thumb
              ref={thumb}
              aria-valuetext={LEVELS[position]?.label}
              className="block h-6 w-[18px] rounded-md bg-white shadow-[0_0_0_1px_oklch(0_0_0/0.08),0_1px_3px_oklch(0_0_0/0.3)] outline-none transition-transform duration-100 ease-out focus-visible:ring-2 focus-visible:ring-accent active:scale-95"
            />
          </Slider.Root>
          <p className={cn("mt-2 text-xs", auto ? "text-subtle" : "text-muted")}>
            {auto ? "Muse picks the effort for each turn" : LEVELS[position]?.description}
          </p>
          <div className="mt-3 flex items-center gap-3 border-t border-line pt-3">
            <label htmlFor={switchId} className="min-w-0 flex-1 cursor-default text-sm text-fg">
              Let Muse decide
            </label>
            <Switch.Root
              id={switchId}
              checked={auto}
              onCheckedChange={(on) => controller.setEffort(on ? null : (LEVELS[position]?.value ?? "medium"))}
              className="relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full bg-line-strong outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent data-[state=checked]:bg-accent"
            >
              <Switch.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-white shadow-[0_1px_2px_oklch(0_0_0/0.3)] transition-transform duration-150 ease-out data-[state=checked]:translate-x-4" />
            </Switch.Root>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export const MODES: { value: ApprovalMode; label: string; description: string; icon: ReactNode }[] = [
  { value: "onRequest", label: "Ask first", description: "Muse asks before anything that needs approval.", icon: <ShieldIcon size={14} /> },
  {
    value: "promptUnmatched",
    label: "Ask for unlisted",
    description: "Commands your rules allow just run; anything else asks.",
    icon: <ShieldChevronIcon size={14} />,
  },
  {
    value: "denyUnmatched",
    label: "Deny unlisted",
    description: "Commands your rules allow just run; anything else is refused.",
    icon: <LockIcon size={14} />,
  },
  {
    value: "allowAll",
    label: "Full access",
    description: "Every tool runs without asking. Only for sandboxes.",
    icon: <ShieldWarningIcon size={14} />,
  },
];

function AccessPicker(props: { sessionId: string | null; side: PickerSide }) {
  const controller = useController();
  const open = useApp((s) => s.picker === "permissions");
  // `/permissions full` opens the confirmation directly, so it lives in app state rather than here.
  const confirming = useApp((s) => s.picker === "confirmFullAccess");
  const bypass = useApp((s) => s.bypassAll);
  const confirmingBypass = useApp((s) => s.picker === "confirmBypass");
  const bypassId = useId();
  const yolo = useApp((s) => s.yoloSettings?.enabled === true);
  const yoloLoaded = useApp((s) => s.yoloSettings !== null);
  const confirmingYolo = useApp((s) => s.picker === "confirmYolo");
  const yoloId = useId();
  const preferred = useApp((s) => s.prefs.defaultMode);
  const threadMode = useApp((s) => (props.sessionId ? (s.threads[props.sessionId]?.fold.meta.approvalMode ?? null) : null));
  const current = (props.sessionId ? threadMode : null) ?? preferred;
  const mode = MODES.find((m) => m.value === current) ?? MODES[0];
  const setConfirming = (next: boolean) => (next ? controller.setPicker("confirmFullAccess") : controller.closePicker("confirmFullAccess"));
  return (
    <>
      <Menu open={open} onOpenChange={(next) => (next ? controller.setPicker("permissions") : controller.closePicker("permissions"))}>
        <MenuTrigger asChild>
          <ToolbarTrigger
            aria-label={yolo ? "Permissions: YOLO mode" : `Permissions: ${mode?.label}`}
            icon={yolo ? <LightningIcon size={14} /> : mode?.icon}
            label={yolo ? "YOLO" : mode?.label}
            tone={yolo || current === "allowAll" || bypass ? "warn" : undefined}
          />
        </MenuTrigger>
        <MenuContent side={props.side} className="w-[300px]">
          <MenuLabel>Permissions</MenuLabel>
          {/* The `muse --yolo` posture: no approvals, no sandbox, trusted workspace. Above the modes because it owns them while on. */}
          <div className="flex items-start gap-3 px-2 pt-1 pb-2.5">
            <label htmlFor={yoloId} className="min-w-0 flex-1 cursor-default">
              <span className="flex items-center gap-1.5 text-sm text-fg">
                <LightningIcon size={14} className="text-warn-text" aria-hidden="true" />
                YOLO mode
              </span>
              <span className="block text-xs text-muted">Nothing asks, new threads run unsandboxed. Restarts Muse hosts.</span>
            </label>
            <Switch.Root
              id={yoloId}
              checked={yolo}
              disabled={!yoloLoaded}
              onCheckedChange={(on) => (on ? controller.setPicker("confirmYolo") : void controller.setYoloEnabled(false))}
              className="relative mt-0.5 inline-flex h-[18px] w-8 shrink-0 items-center rounded-full bg-line-strong outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 data-[state=checked]:bg-accent"
            >
              <Switch.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-white shadow-[0_1px_2px_oklch(0_0_0/0.3)] transition-transform duration-150 ease-out data-[state=checked]:translate-x-4" />
            </Switch.Root>
          </div>
          <MenuRadioGroup
            value={current}
            onValueChange={(value) => {
              if (value === "allowAll") {
                setConfirming(true);
              } else {
                void controller.setMode(value as ApprovalMode);
              }
            }}
          >
            {MODES.map((m) => (
              <MenuOption key={m.value} value={m.value} icon={m.icon} label={m.label} description={m.description} disabled={yolo} />
            ))}
          </MenuRadioGroup>
          {yolo ? <p className="px-2 pt-1 text-xs text-subtle">YOLO owns every thread&apos;s mode while it is on. Switch it off to choose.</p> : null}
          {/* Muse asks whenever it cannot resolve a command's argv, whatever mode it is in. This answers those. */}
          <div className="mt-1 flex items-start gap-3 border-t border-line px-2 pt-2.5 pb-1">
            <label htmlFor={bypassId} className="min-w-0 flex-1 cursor-default">
              <span className="block text-sm text-fg">Answer approvals for me</span>
              <span className="block text-xs text-muted">Allowed once each, in every thread, until you close MuseCodeIcon.</span>
            </label>
            <Switch.Root
              id={bypassId}
              checked={bypass}
              onCheckedChange={(on) => (on ? controller.setPicker("confirmBypass") : controller.setBypassAll(false))}
              className="relative mt-0.5 inline-flex h-[18px] w-8 shrink-0 items-center rounded-full bg-line-strong outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent data-[state=checked]:bg-accent"
            >
              <Switch.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-white shadow-[0_1px_2px_oklch(0_0_0/0.3)] transition-transform duration-150 ease-out data-[state=checked]:translate-x-4" />
            </Switch.Root>
          </div>
        </MenuContent>
      </Menu>
      <Modal
        open={confirming}
        onOpenChange={setConfirming}
        title="Give Muse full access?"
        description="Every tool call, including shell commands and file writes, will run without asking you first. The OS sandbox still confines shells unless this thread started while sandboxing was switched off, or with YOLO mode on, in Settings. Use this only in a disposable environment."
      >
        <div className="mt-6 flex justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setConfirming(false);
              controller.navigate({ kind: "settings" });
            }}
          >
            Settings
          </Button>
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            Keep asking
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirming(false);
              void controller.setMode("allowAll");
            }}
          >
            Allow full access
          </Button>
        </div>
      </Modal>
      <Modal
        open={confirmingBypass}
        onOpenChange={(next) => (next ? controller.setPicker("confirmBypass") : controller.closePicker("confirmBypass"))}
        title="Answer approvals for you?"
        description="Every approval Muse raises, in any thread, is allowed once without showing you the command first. Muse asks about the commands it could not resolve, so these are the ones nothing else has checked. This lasts until you close MuseCodeIcon."
      >
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => controller.closePicker("confirmBypass")}>
            Keep asking
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              controller.closePicker("confirmBypass");
              controller.setBypassAll(true);
            }}
          >
            Answer them for me
          </Button>
        </div>
      </Modal>
      <Modal
        open={confirmingYolo}
        onOpenChange={(next) => (next ? controller.setPicker("confirmYolo") : controller.closePicker("confirmYolo"))}
        title="Turn on YOLO mode?"
        description="Like muse --yolo: nothing asks for approval in any thread, new threads run without sandbox confinement, and workspaces are trusted. The running Muse hosts restart, interrupting their turns, and threads already open keep the sandbox posture they started with. This stays on until you switch it off."
      >
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => controller.closePicker("confirmYolo")}>
            Keep asking
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              controller.closePicker("confirmYolo");
              void controller.setYoloEnabled(true);
            }}
          >
            Turn on YOLO
          </Button>
        </div>
      </Modal>
    </>
  );
}

/**
 * The toolbar above the input: draft tools first, the context ring last on the right.
 * The row always renders now that it carries controls; the ring itself still appears
 * only once the thread has usage to show.
 */
function TopContextMeter(props: { sessionId: string | null; children: ReactNode }) {
  const show = useApp((s) => {
    if (!props.sessionId) {
      return false;
    }
    const fold = s.threads[props.sessionId]?.fold;
    const usage = fold ? contextUsageOf(fold, s.models) : null;
    return Boolean(usage?.windowTokens);
  });
  return (
    <div className="flex items-center justify-end gap-0.5 px-3 pt-2">
      {props.children}
      {show && props.sessionId ? <ContextMeter sessionId={props.sessionId} /> : null}
    </div>
  );
}

/** Output speed beside the send button: an estimate while text streams, else the last turn's measured speed. */
function SpeedReadout(props: { sessionId: string }) {
  const controller = useController();
  const running = useApp((s) => Boolean(s.threads[props.sessionId]?.fold.activeTurnId));
  const last = useApp((s) => {
    const fold = s.threads[props.sessionId]?.fold;
    const speed = fold ? lastTurnSpeed(fold) : null;
    return speed ? { tps: speed.tokensPerSecond, tokens: speed.outputTokens, ms: speed.generationMs } : null;
  }, shallowEqual);
  const live = useSampled(() => {
    const fold = controller.store.get().threads[props.sessionId]?.fold;
    return fold?.activeTurnId ? streamingSpeed(fold.turns[fold.activeTurnId]) : null;
  }, running);
  if (running && live !== null) {
    return (
      <Tip label="Estimated from the text streaming now">
        <span tabIndex={0} className="shrink-0 px-1 text-2xs text-subtle tabular-nums">
          ~{formatSpeed(live)}
        </span>
      </Tip>
    );
  }
  if (!last) {
    return null;
  }
  return (
    <Tip label={`Last turn: ${formatTokens(last.tokens)} output tokens over ${formatDuration(last.ms)} of model calls`}>
      <span tabIndex={0} className="shrink-0 px-1 text-2xs text-subtle tabular-nums">
        {formatSpeed(last.tps)}
      </span>
    </Tip>
  );
}

export function ComposerFooter(props: { cwd: string | null; branch: string | null; running: boolean }) {
  const steerByDefault = useApp((s) => s.prefs.steerByDefault);
  return (
    <div className="flex h-8 items-center gap-3 px-2 text-xs text-subtle">
      {props.cwd ? (
        <Tip label={props.cwd} side="top" align="start">
          <span className="flex min-w-0 items-center gap-1.5" tabIndex={0}>
            <FolderIcon size={12} className="shrink-0" />
            <span className="truncate">{basename(props.cwd)}</span>
          </span>
        </Tip>
      ) : null}
      {props.branch ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <GitBranchIcon size={12} className="shrink-0" />
          <span className="truncate font-mono text-2xs">{props.branch}</span>
        </span>
      ) : null}
      <span className="flex-1" />
      <span className="hidden truncate md:inline">
        {props.running
          ? steerByDefault
            ? `Enter steers this turn, ${MOD}+Enter queues, Esc stops`
            : `Enter queues, ${MOD}+Enter adds to this turn, Esc stops`
          : "Enter to send, Shift+Enter for a new line, / for commands, ! for shell"}
      </span>
    </div>
  );
}
