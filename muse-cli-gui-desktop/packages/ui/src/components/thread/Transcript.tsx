import { ArrowCounterClockwiseIcon, ArrowDownIcon, CaretRightIcon, EyeIcon, NotePencilIcon, PencilSimpleIcon, QuotesIcon, SpeakerHighIcon, SpeakerSlashIcon, SquareIcon, TerminalWindowIcon, WarningCircleIcon, XIcon } from "../ui/icons.js";
import { useImeGuard } from "../../app/ime.js";
import { speakText, speechState, stopSpeech, subscribeSpeech } from "../../app/speech.js";
import { wakeLabels } from "../../model/monitor.js";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { useStickToBottom } from "use-stick-to-bottom";
import { useApp, useController, useNow } from "../../app/context.js";
import { useSampled } from "../../app/sampled.js";
import { buildTurns, inheritedTurns, promptHistory, sideStart, type EchoAttachment, type LocalEcho, type ThreadFold, type TurnView } from "../../model/fold.js";
import {
  describeTool,
  formatClock,
  formatDuration,
  formatFullDate,
  formatSpeed,
  formatTokens,
  parseArgs,
  plural,
  quoteSelection,
  toolKind,
} from "../../model/format.js";
import { routerPriceOptions, streamingSpeed, turnCosts, turnSpeeds, type TurnCost, type TurnSpeed } from "../../model/usage.js";
import { STARTER_PROMPTS, fallbackSuggestions, parseSuggestions, stripSuggestions } from "../../model/suggestions.js";
import { buildTimeline, completedTime, sentTime, TIMELINE_WINDOW, windowTimeline } from "../../model/timeline.js";
import { formatCost } from "../../model/pricing.js";
import { signedOut, stuckThread } from "../../model/errors.js";
import { isReviewTurn } from "../../model/review.js";
import { HelpLink, MUSE_HELP_URL } from "../home/Home.js";
import type { ThreadState } from "../../model/store.js";
import type { AttachmentView, MspItem, OutgoingAttachment, ShellRun, UserInputAnswer } from "../../types.js";
import { CodeBlock, FileLinksContext, type FileLinks } from "../ui/Markdown.js";
import { fileTarget } from "../../model/files.js";
import { SentAttachments, refetchAttachments, toOutgoing, toPreview } from "../composer/attachments.js";
import { CopyButton } from "../ui/Markdown.js";
import { Tip } from "../ui/overlays.js";
import { Button, IconButton, LoadingBar, Shimmer, Spinner, cn } from "../ui/primitives.js";
import { PixelLoader } from "../ui/sourced.js";
import {
  AgentText,
  BackgroundDoneRow,
  CompactionRow,
  EarlierHistoryRow,
  DiffChips,
  GenericRow,
  PeerMessageRow,
  SystemNoticeRow,
  ReasoningRow,
  ShellRow,
  SideChatRow,
  SideOriginRow,
  SteerBubble,
  SubagentRow,
  ToolRow,
  type Gate,
} from "./items.js";
import { WorkflowCard } from "./WorkflowCard.js";

type GateMap = Record<string, Gate>;
type AnswerMap = Record<string, UserInputAnswer[]>;

function gateMap(fold: ThreadFold): GateMap {
  const map: GateMap = {};
  for (const approval of Object.values(fold.approvals)) {
    if (approval.itemId) {
      map[approval.itemId] = "approval";
    }
  }
  for (const input of Object.values(fold.userInputs)) {
    if (input.itemId) {
      map[input.itemId] = "input";
    }
  }
  return map;
}

function answerMap(fold: ThreadFold): AnswerMap {
  const map: AnswerMap = {};
  for (const [id, settled] of Object.entries(fold.settled)) {
    map[id] = settled.answers;
  }
  return map;
}

export function Transcript(props: { sessionId: string; thread: ThreadState }) {
  const { thread } = props;
  const fold = thread.fold;
  const sideSince = useApp((s) => sideStart(s.sessions[props.sessionId]));
  const sideOf = useApp((s) => s.sessions[props.sessionId]?.sideOf ?? null);
  const inherited = useMemo(() => inheritedTurns(fold, sideSince), [fold, sideSince]);
  const turns = useMemo(() => buildTurns(fold, inherited), [fold, inherited]);
  const wakes = useMemo(() => wakeLabels(turns), [turns]);
  const gates = useMemo(() => gateMap(fold), [fold.approvals, fold.userInputs]);
  const answers = useMemo(() => answerMap(fold), [fold.settled]);
  const speeds = useMemo(() => turnSpeeds(fold), [fold.meta.calls, fold.turns, fold.activeTurnId]);
  const models = useApp((s) => s.models);
  const controller = useController();
  const cwd = useApp((s) => s.sessions[props.sessionId]?.cwd ?? null);
  // Paths Muse mentions in a reply open in the file viewer rather than a browser tab.
  const links = useMemo<FileLinks | null>(
    () =>
      cwd
        ? {
            resolve: (href) => fileTarget(href, cwd),
            open: (target) => controller.openFile(props.sessionId, target.path, target.line),
            imageUrl: (src) => {
              const target = fileTarget(src, cwd);
              return target ? controller.fileUrl(cwd, target.path) : null;
            },
          }
        : null,
    [controller, cwd, props.sessionId],
  );
  const providers = useApp((s) => s.providers);
  const costs = useMemo(
    () => turnCosts(fold, [...models, ...routerPriceOptions(providers?.columns ?? [])]),
    [fold.meta.calls, models, providers],
  );
  const echoes = useMemo(() => fold.echoes.filter((e) => e.disposition !== "queued"), [fold.echoes]);
  // Turns, the commands MuseCodeIcon ran, and prompts still on their way out share one
  // timeline: a command's output caused the prompt after it, and a fresh prompt sits
  // under the previous reply until the turn's own prompt replaces it.
  const timeline = useMemo(() => buildTimeline(turns, thread.shellRuns, fold.echoes), [turns, thread.shellRuns, fold.echoes]);
  // First paint renders only the tail of a long thread; earlier entries chunk in on demand.
  // The fold still holds everything — search, costs and the turn rail stay whole-thread.
  const [visibleCount, setVisibleCount] = useState(TIMELINE_WINDOW);
  useEffect(() => {
    setVisibleCount(TIMELINE_WINDOW);
  }, [props.sessionId]);
  const visibleTimeline = useMemo(() => windowTimeline(timeline, visibleCount), [timeline, visibleCount]);
  const expandAnchor = useRef<{ height: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const anchor = expandAnchor.current;
    const scroller = scrollRef.current;
    if (!anchor || !scroller) {
      return;
    }
    expandAnchor.current = null;
    scroller.scrollTop = anchor.top + (scroller.scrollHeight - anchor.height);
  }, [visibleCount]);
  const showEarlier = () => {
    const scroller = scrollRef.current;
    if (scroller) {
      expandAnchor.current = { height: scroller.scrollHeight, top: scroller.scrollTop };
    }
    setVisibleCount((count) => count + TIMELINE_WINDOW);
  };

  // Files the server kept for this thread, grouped by the turn they were sent with.
  const attachmentsByTurn = useMemo(() => {
    const map: Record<string, AttachmentView[]> = {};
    for (const file of thread.attachments ?? []) {
      const key = file.turnId ?? "";
      (map[key] ??= []).push(file);
    }
    return map;
  }, [thread.attachments]);
  const { scrollRef, contentRef, isAtBottom, scrollToBottom } = useStickToBottom({ initial: "instant", resize: "smooth" });
  const compact = useApp((s) => s.prefs.density === "compact");
  // Quote-to-ask: selecting transcript text offers one click to question it in the composer.
  const [quote, setQuote] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const update = () => {
      const selection = window.getSelection();
      const root = contentRef.current;
      if (!selection || selection.isCollapsed || !root) {
        setQuote(null);
        return;
      }
      const anchor = selection.anchorNode;
      if (!(anchor instanceof Node) || !root.contains(anchor instanceof Element ? anchor : anchor.parentElement)) {
        setQuote(null);
        return;
      }
      const text = selection.toString();
      if (text.trim().length < 3) {
        setQuote(null);
        return;
      }
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      const host = root.getBoundingClientRect();
      setQuote({
        text,
        x: Math.min(Math.max(rect.left + rect.width / 2, host.left + 80), host.right - 80),
        y: Math.max(rect.top, host.top + 8),
      });
    };
    const clear = () => setQuote(null);
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        clear();
      }
    };
    const scroller = scrollRef.current;
    document.addEventListener("selectionchange", update);
    scroller?.addEventListener("scroll", clear);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("selectionchange", update);
      scroller?.removeEventListener("scroll", clear);
      document.removeEventListener("keydown", onKey);
    };
  }, [contentRef, scrollRef]);

  // The dock below grows when a request or panel appears, which shrinks this viewport. Follow it down so the
  // last thing Muse said is never left cut off behind the card asking about it.
  const requests = Object.keys(fold.approvals).length + Object.keys(fold.userInputs).length;
  useEffect(() => {
    if (requests > 0) {
      void scrollToBottom();
    }
  }, [requests, scrollToBottom]);
  const atBottom = useRef(isAtBottom);
  atBottom.current = isAtBottom;
  // The listener effects below must not re-attach whenever the scroll helper's identity changes, and
  // a callback from the hook can be new each render. Holding it in a ref keeps those effects mounted.
  const scrollToBottomRef = useRef(scrollToBottom);
  scrollToBottomRef.current = scrollToBottom;
  // Idle auto-follow: a running turn pulls a quiet reader back to the latest after two minutes
  // up-thread. Only real input counts — wheel, touch and scroll keys — so programmatic scrolls
  // never reset the clock, and any scroll by hand postpones it.
  const lastInput = useRef(Date.now());
  const liveTurn = thread.fold.activeTurnId != null;
  const liveTurnRef = useRef(liveTurn);
  liveTurnRef.current = liveTurn;
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) {
      return;
    }
    const mark = () => {
      lastInput.current = Date.now();
    };
    const markKey = (event: globalThis.KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "PageUp", "PageDown", "Home", "End"].includes(event.key)) {
        mark();
      }
    };
    scroller.addEventListener("wheel", mark, { passive: true });
    scroller.addEventListener("touchmove", mark, { passive: true });
    scroller.addEventListener("keydown", markKey);
    const timer = window.setInterval(() => {
      if (liveTurnRef.current && !atBottom.current && Date.now() - lastInput.current > 120_000) {
        lastInput.current = Date.now();
        void scrollToBottomRef.current();
      }
    }, 15_000);
    return () => {
      scroller.removeEventListener("wheel", mark);
      scroller.removeEventListener("touchmove", mark);
      scroller.removeEventListener("keydown", markKey);
      window.clearInterval(timer);
    };
  }, [scrollRef]);
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || typeof ResizeObserver === "undefined") {
      return;
    }
    let height = element.clientHeight;
    const observer = new ResizeObserver(() => {
      const next = element.clientHeight;
      if (next < height && atBottom.current) {
        void scrollToBottomRef.current();
      }
      height = next;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [scrollRef]);

  const empty = turns.length === 0 && echoes.length === 0;
  return (
    <FileLinksContext.Provider value={links}>
      <div className="relative min-h-0 flex-1">
        <div ref={scrollRef} className="h-full overflow-y-auto [scrollbar-gutter:stable_both-edges]">
          <section
            ref={contentRef}
            aria-label="Conversation"
            className={cn(
              "mx-auto flex w-full max-w-[776px] flex-col px-4 pt-8 pb-10 @min-[520px]:px-6",
              compact ? "gap-4" : "gap-8",
            )}
          >
            {thread.truncated ? (
              <p className="text-center text-xs text-subtle">Earlier turns are not shown. Open the session in Muse to see the full history.</p>
            ) : null}
            {sideOf ? <SideOriginRow parentId={sideOf} /> : null}
            {thread.load === "loading" && empty ? <LoadingPanel /> : null}
            {timeline.length > visibleCount ? (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={showEarlier}
                  className="enter-up inline-flex h-8 items-center gap-1.5 rounded-full bg-raised px-3 text-xs font-medium text-muted shadow-pop hover:text-fg"
                >
                  Show earlier messages ({(timeline.length - visibleCount).toLocaleString()} more)
                </button>
              </div>
            ) : null}
            {visibleTimeline.map((entry) =>
              entry.kind === "turn" ? (
                <TurnBlock
                  key={entry.turn.key}
                  turn={entry.turn}
                  gates={gates}
                  answers={answers}
                  attachments={attachmentsByTurn}
                  sessionId={props.sessionId}
                  isLast={entry.index === turns.length - 1}
                  readOnly={thread.readOnly}
                  speed={entry.turn.turnId ? (speeds[entry.turn.turnId] ?? null) : null}
                  cost={entry.turn.turnId ? (costs[entry.turn.turnId] ?? null) : null}
                  wake={wakes[entry.turn.key] ?? null}
                />
              ) : entry.kind === "run" ? (
                <ShellRunRow key={entry.run.id} run={entry.run} sessionId={props.sessionId} />
              ) : (
                <PendingPrompt key={`echo:${entry.echo.localId}`} echo={entry.echo} />
              ),
            )}
            {thread.load === "error" ? <LoadError sessionId={props.sessionId} message={thread.error} /> : null}
            {empty && thread.load === "ready" ? <EmptyThread sessionId={props.sessionId} /> : null}
          </section>
        </div>
        {(thread.load === "loading" && !empty) || (thread.load === "ready" && thread.syncing) ? (
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
            <span role="status" className="enter-up pointer-events-auto inline-flex h-8 items-center gap-2 rounded-full bg-raised px-3 text-xs font-medium text-muted shadow-pop">
              <Spinner size={11} />
              {thread.load === "ready" ? "Syncing…" : "Loading…"}
              <LoadingBar className="w-24" />
            </span>
          </div>
        ) : null}
        {!isAtBottom && !empty ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <button
              type="button"
              onClick={() => void scrollToBottom()}
              className="enter-up pointer-events-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-raised px-3 text-xs font-medium text-muted shadow-pop hover:text-fg"
            >
              <ArrowDownIcon size={13} /> Latest
            </button>
          </div>
        ) : null}
        {turns.length >= 2 ? (
          <TurnRail
            turns={turns}
            sessionId={props.sessionId}
            onJump={(key) => {
              const at = timeline.findIndex((entry) => entry.kind === "turn" && entry.turn.key === key);
              if (at >= 0) {
                const needed = timeline.length - at + 5;
                setVisibleCount((count) => Math.max(count, needed));
              }
            }}
          />
        ) : null}
        {quote && !thread.readOnly ? (
          <button
            type="button"
            aria-label="Ask about the selected text"
            title="Ask about the selected text"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const quoted = quoteSelection(quote.text);
              if (quoted) {
                controller.prefillComposer(props.sessionId, quoted);
              }
              window.getSelection()?.removeAllRanges();
              setQuote(null);
            }}
            style={{ left: quote.x, top: quote.y }}
            className="enter-up fixed z-[var(--z-dropdown)] inline-flex h-8 -translate-x-1/2 -translate-y-[calc(100%+8px)] items-center gap-1.5 rounded-full bg-raised px-3 text-xs font-medium text-fg shadow-pop hover:text-accent-text"
          >
            <QuotesIcon size={13} /> Ask about this
          </button>
        ) : null}
      </div>
    </FileLinksContext.Provider>
  );
}

/** A minimap of the thread's turns: status at a glance, click a segment to jump to it. */
function TurnRail(props: { turns: TurnView[]; sessionId: string; onJump?: (key: string) => void }) {
  const jump = (key: string) => {
    props.onJump?.(key);
    // The turn may enter the rendered window this frame; scroll once it exists.
    requestAnimationFrame(() => {
      document.getElementById(`turn-${props.sessionId}-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };
  // Sits left of the scrollbar track rather than over it.
  return (
    <nav aria-label="Turns" className="absolute top-0 right-5 bottom-0 hidden w-3.5 flex-col gap-[3px] py-8 @min-[720px]:flex">
      {props.turns.map((turn, index) => {
        const prompt = (turn.prompt?.displayText ?? turn.prompt?.text ?? "").replace(/\s+/g, " ").trim();
        const label = prompt ? `#${index + 1} ${prompt.slice(0, 80)}` : `Turn ${index + 1}`;
        const color = turn.running
          ? "bg-accent-text animate-pulse"
          : turn.info?.terminal === "failed"
            ? "bg-danger-text"
            : turn.entries.length > 0
              ? "bg-subtle"
              : "bg-line-strong";
        return (
          <button
            key={turn.key}
            type="button"
            title={label}
            aria-label={`Go to ${label}`}
            onClick={() => jump(turn.key)}
            className={`min-h-[6px] w-full flex-1 rounded-full opacity-60 transition-opacity hover:opacity-100 ${color}`}
          />
        );
      })}
    </nav>
  );
}

function sameEntries(a: MspItem[], b: MspItem[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

const TurnBlock = memo(
  function TurnBlock(props: {
    turn: TurnView;
    gates: GateMap;
    answers: AnswerMap;
    attachments: Record<string, AttachmentView[]>;
    sessionId: string;
    isLast: boolean;
    readOnly: boolean;
    speed: TurnSpeed | null;
    cost: TurnCost | null;
    /** Set when Muse started this turn itself because a monitor woke it. */
    wake: string | null;
  }) {
    const { turn } = props;
    const info = turn.info;
    const closed = useApp((s) => (turn.turnId ? s.prefs.dismissedTurnErrors.includes(`${props.sessionId}:${turn.turnId}`) : false));
    const failed = info?.terminal === "failed" && !info.dismissed && !closed;
    const cancelled = info?.terminal === "cancelled";
    // Items outside any turn are the user's own `!` commands: shown as they are, never folded into a work log.
    const standalone = !turn.turnId && !turn.prompt;
    // A finished turn folds its work into one line. The rows stay where they were and are only hidden, so
    // finishing never rebuilds the turn under a screen reader: the reply it was reading keeps its place.
    // Thoughts are exempt: they stay on screen when the turn ends, so reading them never needs the work-log
    // header clicked. A turn with nothing but thoughts gets no header at all.
    const hasFoldableWork = turn.entries.some((item) => item.kind !== "reasoning");
    const logged = !turn.running && !standalone && hasFoldableWork;
    const keepOpen = useApp((s) => s.prefs.expandWork);
    const [expanded, setExpanded] = useState<boolean | null>(null);
    const workRef = useRef<HTMLDivElement>(null);
    const wasRunning = useRef(turn.running);
    if (wasRunning.current !== turn.running) {
      // Work that has focus when the turn ends stays open rather than hiding what the user is on.
      if (wasRunning.current && expanded === null && workRef.current?.contains(document.activeElement)) {
        setExpanded(true);
      }
      wasRunning.current = turn.running;
    }
    const open = !logged || (expanded ?? (info?.terminal === "failed" || keepOpen));
    const rows: ReactElement[] = [];
    if (logged) {
      rows.push(
        <WorkLogHeader key="log" turn={turn} open={open} onToggle={() => setExpanded(!open)} speed={turn.final ? null : props.speed} />,
      );
    }
    for (const item of turn.entries) {
      const thought = item.kind === "reasoning";
      rows.push(
        <div
          key={item.itemId}
          hidden={!open && !thought}
          className={logged && open ? "ml-[7px] border-l border-line py-0.5 pl-4" : "py-[3px]"}
        >
          <Entry item={item} gate={props.gates[item.itemId]} answers={props.answers[item.itemId] ?? null} sessionId={props.sessionId} />
        </div>,
      );
    }
    if (turn.running) {
      rows.push(<LiveStatus key="live" turn={turn} gates={props.gates} />);
    }
    if (logged) {
      rows.push(<DiffChips key="diffs" entries={turn.entries} className="mt-2" sessionId={props.sessionId} />);
    }
    if (turn.final) {
      // Same key and wrapper as when it streamed in as the last entry, so the reply's node carries over.
      // The follow-up block is stripped for display; FollowUpChips renders it as clickable chips.
      const final = stripSuggestions(turn.final.text ?? "") === (turn.final.text ?? "")
        ? turn.final
        : { ...turn.final, text: stripSuggestions(turn.final.text ?? "") };
      rows.push(
        <div key={turn.final.itemId} className={cn("group/final flex flex-col gap-1", rows.length > 0 && "mt-3")}>
          <Entry item={final} answers={null} sessionId={props.sessionId} />
          <TurnFooter turn={turn} speed={props.speed} cost={props.cost} />
          <FollowUpChips turn={turn} readOnly={props.readOnly} sessionId={props.sessionId} />
          {isReviewTurn(turn) && !props.readOnly ? (
            <ApplyReviewButton sessionId={props.sessionId} />
          ) : null}
        </div>,
      );
    }
    for (const item of turn.after) {
      rows.push(
        <div key={item.itemId} className="py-[3px]">
          <Entry item={item} answers={null} sessionId={props.sessionId} />
        </div>,
      );
    }
    return (
      <article id={`turn-${props.sessionId}-${turn.key}`} className="flex scroll-mt-6 flex-col gap-3" aria-label="Turn">
        {props.wake ? (
          <p className="flex items-center gap-2 text-xs text-subtle">
            <EyeIcon size={12} className="shrink-0 text-accent-text" aria-hidden="true" />
            <span className="min-w-0 truncate">{props.wake}</span>
            <span aria-hidden="true" className="h-px flex-1 bg-line" />
          </p>
        ) : null}
        {turn.prompt ? (
          <PromptBubble
            item={turn.prompt}
            sentAt={sentTime(turn)}
            files={props.attachments[turn.turnId ?? ""] ?? []}
            sessionId={props.sessionId}
            readOnly={props.readOnly}
            running={turn.running}
          />
        ) : null}
        <div ref={workRef} className="flex flex-col">
          {rows}
        </div>
        {failed && !props.isLast ? (
          // A failure the thread has since moved past stays in the record, but quietly.
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-subtle">
            <WarningCircleIcon size={12} className="shrink-0 text-danger" />
            <span className="shrink-0">Failed</span>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 truncate" title={info?.error?.message ?? undefined}>
              {info?.error?.message ?? "The turn failed."}
            </span>
          </p>
        ) : failed ? (
          <TurnError
            message={info?.error?.message ?? "The turn failed."}
            kind={info?.error?.kind ?? null}
            retryable={info?.error?.retryable ?? true}
            prompt={props.isLast && !props.readOnly ? (turn.prompt?.displayText ?? turn.prompt?.text ?? null) : null}
            sessionId={props.sessionId}
            turnId={turn.turnId}
            readOnly={props.readOnly}
            files={props.attachments[turn.turnId ?? ""] ?? []}
          />
        ) : null}
        {cancelled ? (
          <p className="flex items-center gap-1.5 text-xs text-subtle">
            <SquareIcon weight="fill" size={11} /> Stopped
            {info?.durationMs ? <span className="tabular-nums">after {formatDuration(info.durationMs)}</span> : null}
          </p>
        ) : null}
      </article>
    );
  },
  (a, b) =>
    a.turn.prompt === b.turn.prompt &&
    a.turn.final === b.turn.final &&
    a.turn.info === b.turn.info &&
    a.turn.running === b.turn.running &&
    sameEntries(a.turn.entries, b.turn.entries) &&
    sameEntries(a.turn.after, b.turn.after) &&
    a.gates === b.gates &&
    a.answers === b.answers &&
    a.isLast === b.isLast &&
    a.readOnly === b.readOnly &&
    a.attachments === b.attachments &&
    a.wake === b.wake &&
    // Prices arrive after the catalog loads, so a turn's cost can change with nothing else about it changing.
    a.cost?.cost === b.cost?.cost &&
    a.speed?.tokensPerSecond === b.speed?.tokensPerSecond,
);

/** Clickable follow-ups parsed from the closing reply; falls back to generic ones. Hidden while running or read-only. */
function FollowUpChips(props: { turn: TurnView; readOnly: boolean; sessionId: string }) {
  const controller = useController();
  const mode = useApp((s) => s.prefs.threadModes[props.sessionId] ?? s.prefs.defaultTaskMode);
  const { turn } = props;
  if (props.readOnly || turn.running || !turn.final) {
    return null;
  }
  const parsed = parseSuggestions(turn.final.text ?? "");
  const chips = parsed.length ? parsed : fallbackSuggestions(mode);
  const fold = useApp((s) => s.threads[props.sessionId]?.fold ?? null);
  // A chip grays out once its prompt went: sent prompts include unsent echoes, so the
  // chip dims the instant it is clicked and stays dim across reloads.
  const sent = useMemo(() => new Set(fold ? promptHistory(fold) : []), [fold]);
  return (
    <div data-testid="suggest-chips" className="flex flex-wrap gap-2 pt-1">
      {chips.map((suggestion, index) => {
        // Sent chips cannot send again; the pencil still can, since editing is deliberate.
        // A same-tick double click also dies in queueSend's dedupe, before any echo exists.
        // Standing chips stay live: brainstorming twice is the point, not a mistake.
        const used = !suggestion.standing && sent.has(suggestion.full);
        const send = (
          <button
            type="button"
            title={used ? "Already sent" : "Send this follow-up"}
            aria-disabled={used || undefined}
            // Queued like a composer send, but with no mention scope: a chip sends as-is.
            // Guarded, not disabled, so the hover preview still works on sent chips.
            onClick={used ? undefined : () => void controller.queueSend(props.sessionId, suggestion.full, { cwd: null })}
            className={cn(
              "flex h-full items-center px-2.5 transition-colors duration-150 ease-out outline-none",
              used ? "cursor-default" : "hover:bg-hover focus-visible:bg-hover active:scale-[0.97]",
            )}
          >
            {suggestion.label}
          </button>
        );
        return (
        <span
          key={`${suggestion.label}:${index}`}
          data-testid="suggest-chip"
          data-sent={used || undefined}
          className={cn(
            "inline-flex h-7 shrink-0 items-center overflow-hidden rounded-md bg-raised text-sm font-medium whitespace-nowrap text-fg shadow-btn",
            used && "opacity-40",
          )}
        >
          {suggestion.full !== suggestion.label ? (
            <Tip label={suggestion.full} side="top">
              {send}
            </Tip>
          ) : (
            send
          )}
          <span aria-hidden="true" className="h-4 w-px shrink-0 bg-line" />
          <button
            type="button"
            title="Edit this follow-up in the composer"
            aria-label={`Edit follow-up: ${suggestion.label}`}
            onClick={() => controller.prefillComposer(props.sessionId, suggestion.full)}
            className="flex h-full items-center px-1.5 text-accent-text transition-colors duration-150 ease-out outline-none hover:bg-hover hover:text-fg focus-visible:bg-hover focus-visible:text-fg active:scale-[0.97]"
          >
            <NotePencilIcon size={13} />
          </button>
        </span>
        );
      })}
    </div>
  );
}

/** Sends the model back over its own review. Shown only on turns that actually reviewed. */
function ApplyReviewButton(props: { sessionId: string }) {
  const controller = useController();
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      <Button size="sm" variant="secondary" title="Fix each finding from the review above" onClick={() => void controller.applyReview(props.sessionId)}>
        Apply findings
      </Button>
    </div>
  );
}

function Entry(props: { item: MspItem; gate?: Gate; answers: UserInputAnswer[] | null; sessionId?: string }) {
  const { item } = props;
  switch (item.kind) {
    case "agentMessage": {
      // Stripped while streaming too, so the follow-up block never shows as raw brackets.
      const text = stripSuggestions(item.text ?? "");
      if (!text.trim()) {
        return null;
      }
      const shown = text === (item.text ?? "") ? item : { ...item, text };
      return (
        <div className="py-1">
          <AgentText item={shown} streaming={item.status === "inProgress"} />
        </div>
      );
    }
    case "reasoning":
      return <ReasoningRow item={item} />;
    case "toolCall":
      return <ToolRow item={item} gate={props.gate} answers={props.answers} sessionId={props.sessionId} />;
    case "userShell":
      return <ShellRow item={item} sessionId={props.sessionId} />;
    case "subagent":
      return <SubagentRow item={item} sessionId={props.sessionId} />;
    case "workflow":
      return <WorkflowCard item={item} sessionId={props.sessionId} />;
    case "compaction":
      return <CompactionRow item={item} />;
    case "earlierHistory":
      return <EarlierHistoryRow item={item} />;
    case "sideChat":
      return <SideChatRow item={item} />;
    case "backgroundTerminalCompletion":
      return <BackgroundDoneRow item={item} />;
    case "peerMessage":
      return <PeerMessageRow item={item} />;
    case "systemNotice":
      return <SystemNoticeRow item={item} />;
    case "userMessage":
      return <SteerBubble item={item} />;
    default:
      return <GenericRow item={item} />;
  }
}

function summarize(entries: MspItem[]): string {
  let commands = 0;
  let edits = 0;
  let reads = 0;
  let searches = 0;
  let goals = 0;
  let monitors = 0;
  let other = 0;
  for (const item of entries) {
    if (item.kind === "userShell") {
      commands += 1;
    } else if (item.kind === "toolCall") {
      const kind = toolKind(item.tool, parseArgs(item.args));
      if (kind === "shell") {
        commands += 1;
      } else if (kind === "edit" || kind === "write") {
        edits += 1;
      } else if (kind === "read" || kind === "list") {
        reads += 1;
      } else if (kind === "search" || kind === "web") {
        searches += 1;
      } else if (kind === "goal") {
        goals += 1;
      } else if (kind === "monitor") {
        monitors += 1;
      } else {
        other += 1;
      }
    }
  }
  const parts: string[] = [];
  if (edits) parts.push(plural(edits, "edit", "edits"));
  if (commands) parts.push(plural(commands, "command", "commands"));
  if (reads) parts.push(plural(reads, "file read", "files read"));
  if (searches) parts.push(plural(searches, "search", "searches"));
  if (goals) parts.push(plural(goals, "goal update", "goal updates"));
  if (monitors) parts.push(plural(monitors, "monitor", "monitors"));
  if (other) parts.push(plural(other, "tool call", "tool calls"));
  return parts.join(", ");
}

function turnDuration(turn: TurnView): number | null {
  const info = turn.info;
  if (!info) {
    return null;
  }
  if (info.durationMs !== undefined) {
    return info.durationMs;
  }
  if (info.startedAt !== undefined && info.completedAt !== undefined) {
    return info.completedAt - info.startedAt;
  }
  return null;
}

/**
 * The one line a finished turn's work folds into; the rows it opens are the turn's own, hidden in place.
 * Header grammar via Beautiful UI ToolChips (beautifului.dev), MIT (c) 2026 Shane Levine.
 */
function WorkLogHeader(props: { turn: TurnView; open: boolean; onToggle: () => void; speed?: TurnSpeed | null }) {
  const { turn } = props;
  const duration = turnDuration(turn);
  const summary = summarize(turn.entries);
  return (
    <button
      type="button"
      aria-expanded={props.open}
      onClick={props.onToggle}
      className={cn(
        "group/log -mx-1.5 flex h-8 max-w-full min-w-0 items-center gap-2 overflow-hidden rounded-lg px-1.5 text-sm text-subtle transition-colors duration-100 hover:bg-hover hover:text-muted",
        props.open && "mb-1",
      )}
    >
      <CaretRightIcon size={13} className={cn("shrink-0 transition-transform duration-200 ease-out", props.open && "rotate-90")} />
      <span className="shrink-0">{duration !== null ? `Worked for ${formatDuration(duration)}` : "Work log"}</span>
      {summary ? (
        <>
          <span className="h-3 w-px shrink-0 bg-line-strong" aria-hidden="true" />
          <span className="truncate">{summary}</span>
        </>
      ) : null}
      {props.speed ? (
        <>
          <span className="h-3 w-px shrink-0 bg-line-strong" aria-hidden="true" />
          <span className="shrink-0 tabular-nums">{formatSpeed(props.speed.tokensPerSecond)}</span>
        </>
      ) : null}
    </button>
  );
}

function LiveStatus(props: { turn: TurnView; gates: GateMap }) {
  const now = useNow(1000);
  const { turn } = props;
  const infoRef = useRef(turn.info);
  infoRef.current = turn.info;
  const speed = useSampled(() => streamingSpeed(infoRef.current), true);
  const startedAt = turn.info?.startedAt;
  const elapsed = startedAt ? formatDuration(now - startedAt) : null;
  const waiting = turn.entries.some((e) => props.gates[e.itemId]);
  const last = turn.entries[turn.entries.length - 1];
  const retry = turn.info?.retry;
  let label = "Working";
  if (retry) {
    label = `Retrying (attempt ${retry.nextAttempt} of ${retry.maxAttempts})`;
  } else if (last?.status === "inProgress" && last.kind === "toolCall") {
    const d = describeTool(last);
    label = d.subject && d.mono ? `${d.verb} ${d.subject.split("\n")[0]}` : d.verb;
  } else if (last?.status === "inProgress" && last.kind === "reasoning") {
    label = "Thinking";
  } else if (last?.kind === "agentMessage" && last.status === "inProgress") {
    label = "Writing";
  }
  return (
    // Not a live region: the label and timer change every second. The thread's announcer says what matters.
    <div className="flex h-8 items-center gap-2.5 text-sm">
      {waiting ? (
        <>
          <span className="attention-pulse size-2 rounded-full bg-warn" />
          <span className="font-medium text-warn-text">Waiting for you below</span>
        </>
      ) : (
        <>
          <PixelLoader className="text-accent-text" />
          <Shimmer className="max-w-[60ch] truncate font-medium">{label}</Shimmer>
        </>
      )}
      {elapsed ? <span className="font-mono text-xs text-subtle tabular-nums">{elapsed}</span> : null}
      {speed !== null && !waiting ? (
        <Tip label="Estimated from the text streaming now">
          <span tabIndex={0} className="font-mono text-xs text-subtle tabular-nums">
            ~{formatSpeed(speed)}
          </span>
        </Tip>
      ) : null}
      {retry?.reason ? <span className="truncate text-xs text-subtle">{retry.reason}</span> : null}
    </div>
  );
}

/** Reads one finished reply aloud, or stops it; only the reply being read shows the stop form. */
function SpeakButton(props: { text: string; speechKey: string }) {
  const controller = useController();
  const voice = useApp((s) => s.prefs.voice);
  const [, setTick] = useState(0);
  useEffect(() => subscribeSpeech(() => setTick((t) => t + 1)), []);
  const st = speechState();
  const talking = st.speaking && st.key === props.speechKey;
  const toggle = () => {
    if (talking) {
      stopSpeech();
      return;
    }
    const ok = speakText(props.text, voice?.uri || undefined, voice?.rate ?? 0.95, props.speechKey);
    if (!ok) {
      controller.toast("info", "Speech unavailable", "This browser has no voice to read with.");
    }
  };
  return (
    <button
      type="button"
      aria-label={talking ? "Stop reading" : "Read aloud"}
      title={talking ? "Stop reading" : "Read aloud"}
      onClick={toggle}
      className="inline-flex size-6 items-center justify-center rounded-md text-accent-text transition-colors hover:bg-hover hover:text-fg"
    >
      {talking ? <SpeakerSlashIcon size={13} /> : <SpeakerHighIcon size={13} />}
    </button>
  );
}

/** The reply clock in two tones: sky time, violet meridiem. Falls back to one tone on 24-hour clocks. */
function ClockText(props: { ms: number }) {
  const clock = formatClock(props.ms);
  const match = /\s([AP]M)$/i.exec(clock);
  if (!match) {
    return <span className="text-sky-600 dark:text-sky-400">{clock}</span>;
  }
  return (
    <>
      <span className="text-sky-600 dark:text-sky-400">{clock.slice(0, match.index)}</span> <span className="text-violet-600 dark:text-violet-400">{match[1]}</span>
    </>
  );
}

/** Under a reply: when it finished, how long it took when there was no work log, and its output speed. */
function TurnFooter(props: { turn: TurnView; speed: TurnSpeed | null; cost: TurnCost | null }) {
  const duration = turnDuration(props.turn);
  const hasWork = props.turn.entries.length > 0;
  const completed = completedTime(props.turn);
  const dot = (
    <span aria-hidden="true" className="text-line-strong">
      ·
    </span>
  );
  return (
    <div className="flex h-6 items-center gap-1.5 text-xs text-subtle">
      {completed !== null ? (
        <Tip label={`Completed ${formatFullDate(completed)}`}>
          <span tabIndex={0} className="tabular-nums">
            <span className="font-medium text-yellow-600 dark:text-yellow-300">Completed</span> <ClockText ms={completed} />
          </span>
        </Tip>
      ) : null}
      {duration !== null && !hasWork ? (
        <>
          {completed !== null ? dot : null}
          <span className="tabular-nums">{formatDuration(duration)}</span>
        </>
      ) : null}
      {props.speed ? (
        <>
          {completed !== null || (duration !== null && !hasWork) ? dot : null}
          <Tip label={`${formatTokens(props.speed.outputTokens)} output tokens over ${formatDuration(props.speed.generationMs)} of model calls`}>
            <span tabIndex={0} className="text-ok-text tabular-nums">
              {formatSpeed(props.speed.tokensPerSecond)}
            </span>
          </Tip>
        </>
      ) : null}
      {props.cost && props.cost.cost > 0 ? (
        <>
          {completed !== null || props.speed || (duration !== null && !hasWork) ? dot : null}
          <Tip
            label={`At API rates: ${formatTokens(props.cost.promptTokens)} in (${formatTokens(props.cost.cachedTokens)} cached), ${formatTokens(props.cost.outputTokens)} out${props.cost.complete ? "" : "; a call here has no published price"}`}
          >
            <span tabIndex={0} className="text-danger-text tabular-nums">
              {formatCost(props.cost.cost, props.cost.currency ?? undefined)}
              {props.cost.complete ? "" : "+"}
            </span>
          </Tip>
        </>
      ) : null}
      <span className="ml-0.5 flex items-center">
        {props.turn.final ? (
          <SpeakButton text={stripSuggestions(props.turn.final.text ?? "")} speechKey={props.turn.final.itemId} />
        ) : null}
        <CopyButton text={stripSuggestions(props.turn.final?.text ?? "")} label="Copy reply" tone="text-sky-600 dark:text-sky-400" />
      </span>
    </div>
  );
}

function PromptBubble(props: { item: MspItem; sentAt: number | null; files?: AttachmentView[]; sessionId: string; readOnly: boolean; running: boolean }) {
  const controller = useController();
  const ime = useImeGuard();
  const text = props.item.displayText ?? props.item.text ?? "";
  const long = text.split("\n").length > 12 || text.length > 900;
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const files = props.files ?? [];
  const turnId = props.item.turnId ?? null;
  const rollingBack = useApp((s) => Boolean(s.busy[`rollback:${props.sessionId}`]));
  const startEdit = () => {
    setDraft(text);
    setEditing(true);
  };
  const sendEdit = async () => {
    const clean = draft.trim();
    if (!clean) {
      return;
    }
    if (await controller.send(clean, { sessionId: props.sessionId })) {
      setEditing(false);
    }
  };
  const rollback = () => {
    if (!turnId) {
      return;
    }
    if (window.confirm("Roll back to this message? The rest continues in a new thread; this one stays as it was.")) {
      void controller.rollbackTo(props.sessionId, turnId);
    }
  };
  return (
    <div className="flex justify-end">
      <div className="group/prompt flex max-w-[85%] flex-col items-end gap-1">
        {files.length > 0 ? <SentAttachments files={files} className="pb-0.5" /> : null}
        {editing ? (
          <div className="flex w-full min-w-[min(420px,60vw)] flex-col gap-1.5">
            <textarea
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onCompositionStart={ime.onCompositionStart}
              onCompositionEnd={ime.onCompositionEnd}
              onKeyUp={ime.onKeyUp}
              onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
                if (ime.isImeKey(e)) {
                  return;
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendEdit();
                } else if (e.key === "Escape") {
                  setEditing(false);
                }
              }}
              rows={Math.min(12, Math.max(3, draft.split("\n").length))}
              aria-label="Edit message"
              className="w-full resize-y rounded-2xl rounded-tr-md bg-raised px-4 py-2.5 text-md leading-relaxed whitespace-pre-wrap text-fg shadow-[0_0_0_1.5px_var(--accent)] outline-none [overflow-wrap:anywhere]"
            />
            <div className="flex items-center justify-end gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="secondary" disabled={!draft.trim()} onClick={() => void sendEdit()}>
                Send
              </Button>
            </div>
          </div>
        ) : (
          <div
            className={cn(
              "relative rounded-2xl rounded-tr-md bg-active px-4 py-2.5 text-md leading-relaxed whitespace-pre-wrap text-fg [overflow-wrap:anywhere]",
              long && !expanded && "max-h-[16.5rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]",
            )}
          >
            {text}
          </div>
        )}
        <div className="flex h-6 items-center gap-1">
          {!editing ? (
            <div className="flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover/prompt:opacity-100 focus-within:opacity-100">
              {long ? (
                <button type="button" onClick={() => setExpanded((v) => !v)} className="rounded-md px-1.5 py-0.5 text-xs text-subtle hover:bg-hover hover:text-fg">
                  {expanded ? "Show less" : "Show all"}
                </button>
              ) : null}
              <CopyButton text={text} label="Copy prompt" />
              {!props.readOnly ? (
                <Tip label="Edit and send again">
                  <button
                    type="button"
                    aria-label="Edit and send again"
                    onClick={startEdit}
                    className="inline-flex size-6 items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg"
                  >
                    <PencilSimpleIcon size={13} />
                  </button>
                </Tip>
              ) : null}
              {!props.readOnly && turnId ? (
                <Tip
                  label={
                    rollingBack
                      ? "Rolling back…"
                      : props.running
                        ? "Roll back anyway — Muse refuses while the turn genuinely runs"
                        : "Roll back to this message"
                  }
                >
                  <button
                    type="button"
                    aria-label="Roll back to this message"
                    disabled={rollingBack}
                    onClick={rollback}
                    className="inline-flex size-6 items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg disabled:cursor-wait disabled:opacity-40"
                  >
                    <ArrowCounterClockwiseIcon size={13} />
                  </button>
                </Tip>
              ) : null}
            </div>
          ) : null}
          {props.sentAt !== null ? (
            <Tip label={`Sent ${formatFullDate(props.sentAt)}`}>
              <span tabIndex={0} className="px-1 text-xs text-subtle tabular-nums">
                {formatClock(props.sentAt)}
              </span>
            </Tip>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * A `!` command MuseCodeIcon ran itself. Muse never saw it, so its output stays here until the user hands it over.
 */
function ShellRunRow(props: { run: ShellRun; sessionId: string }) {
  const controller = useController();
  const { run } = props;
  const failed = run.exitCode !== 0;
  const output = run.output.trim();
  return (
    <section className="enter-up flex flex-col gap-1.5" aria-label={`Command ${run.command}`}>
      <div className="flex items-center gap-2">
        <TerminalWindowIcon size={14} className="shrink-0 text-subtle" />
        <span className="shrink-0 text-xs text-muted">You ran</span>
        <code className="min-w-0 flex-1 truncate rounded-md bg-sunken px-1.5 py-0.5 font-mono text-xs text-fg">{run.command}</code>
        {failed ? <span className="shrink-0 text-xs text-danger-text">Exit {run.exitCode ?? "?"}</span> : null}
        {run.durationMs !== null ? (
          <span className="shrink-0 text-2xs text-subtle tabular-nums">{formatDuration(run.durationMs)}</span>
        ) : null}
        <Tip label="Muse did not see this run; this sends it the command and its output">
          <Button size="sm" variant="ghost" onClick={() => void controller.sendShellOutput(props.sessionId, run)}>
            Send to Muse
          </Button>
        </Tip>
      </div>
      {output ? <CodeBlock code={run.truncated ? `[earlier output dropped]\n${output}` : output} language="text" className="my-0" /> : null}
    </section>
  );
}

/**
 * What a prompt says while it waits for the stream to echo it back. Only the first of these is still
 * on its way out: once the host has acknowledged the turn the message is sent, and saying otherwise
 * reads as a message that never left.
 */
const ECHO_LABEL: Record<LocalEcho["disposition"], string> = {
  sending: "Sending",
  started: "Sent",
  queued: "Queued",
  steered: "Adding to the current turn",
};

function PendingPrompt(props: { echo: LocalEcho }) {
  const files = props.echo.attachments ?? [];
  return (
    <div className="enter-up flex flex-col items-end gap-1.5">
      {files.length > 0 ? <SentAttachments files={files} className="max-w-[85%] opacity-75" /> : null}
      {props.echo.text ? (
        <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-active px-4 py-2.5 text-md leading-relaxed whitespace-pre-wrap text-fg opacity-75">
          {props.echo.text}
        </div>
      ) : null}
      <span className="flex items-center gap-1.5 text-2xs text-subtle">
        <Spinner size={9} />
        {ECHO_LABEL[props.echo.disposition]}
      </span>
    </div>
  );
}

function TurnError(props: {
  message: string;
  /** The host's error kind, e.g. `authRequired`; null when the host gave none. */
  kind: string | null;
  retryable: boolean;
  prompt: string | null;
  sessionId: string;
  turnId: string | null;
  readOnly: boolean;
  /** The failed turn's own files: what the provider rejects in the same words, and what a retry has to carry. */
  files: AttachmentView[];
}) {
  const controller = useController();
  const hadImages = props.files.some((file) => file.kind === "image");
  // Some failures are about the thread, not the turn: retrying sends the same history and fails the same way.
  const stuck = stuckThread(props.message, { ownImages: hadImages });
  // Muse reports signing out as not retryable, but signing in is exactly what makes the same prompt work.
  const login = !stuck && signedOut({ kind: props.kind, message: props.message });
  /**
   * Sends the prompt again with the same files: their bytes live on the server, so they are read back
   * rather than left out, which would quietly ask the model a different question. Nothing goes at all
   * when they cannot be read, so the notice stays up and the choice is still the user's.
   */
  const again = (send: (files: { attachments: OutgoingAttachment[]; previews: EchoAttachment[] }) => Promise<unknown>) => {
    void (async () => {
      let carried: { attachments: OutgoingAttachment[]; previews: EchoAttachment[] } = { attachments: [], previews: [] };
      if (props.files.length > 0) {
        try {
          const read = await refetchAttachments(props.files);
          carried = { attachments: read.map(toOutgoing), previews: read.map(toPreview) };
        } catch (error) {
          controller.toast(
            "error",
            "Could not read the attached files again",
            error instanceof Error ? error.message : String(error),
          );
          return;
        }
      }
      controller.dismissTurnError(props.sessionId, props.turnId);
      await send(carried);
    })();
  };
  return (
    <div className="flex items-start gap-3 rounded-xl bg-danger-soft px-3.5 py-3" role="alert">
      <WarningCircleIcon size={16} className="mt-0.5 shrink-0 text-danger" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-fg">
          {stuck ? "This thread cannot go on as it is" : login ? "Sign in to Muse Code first" : "This turn failed"}
        </p>
        <p className="mt-0.5 text-sm break-words text-muted">
          {stuck
            ? stuck.message
            : login
              ? "The muse CLI this project runs on is not signed in. Run this in a terminal (on the remote machine for an SSH project) and sign in with an account that has a Muse Code plan, then retry. Still signed out after that? Quit and reopen MuseCodeIcon."
              : props.message}
        </p>
        {login ? (
          <div className="mt-2 flex items-center gap-2 rounded-lg bg-sunken py-1 pr-1 pl-3 font-mono text-xs text-fg shadow-[0_0_0_1px_var(--border)]">
            <span className="min-w-0 flex-1 truncate">muse login</span>
            <CopyButton text="muse login" label="Copy command" />
          </div>
        ) : null}
        {stuck || login ? <p className="mt-1 text-2xs break-words text-subtle">{props.message}</p> : null}
        {login ? (
          <p className="mt-1.5">
            <HelpLink href={MUSE_HELP_URL}>Sign-in help</HelpLink>
          </p>
        ) : null}
      </div>
      {stuck && stuck.remedy !== "none" && !props.readOnly ? (
        <Tip
          label={
            stuck.remedy === "compact"
              ? "Summarize the history, leave behind what cannot be sent, and carry on"
              : "Start a thread beside this one, without the history that cannot be sent"
          }
        >
          <Button
            size="sm"
            onClick={() => {
              // These failures come back non-retryable, but repairing the history is what changes that:
              // the prompt goes again once the thread can carry it.
              // Either way the files go too: an older unreadable image is what makes this thread stuck, and
              // the turn being retried may carry perfectly good files of its own.
              const prompt = props.prompt;
              again((files) =>
                stuck.remedy === "compact"
                  ? controller.compactAndRetry(props.sessionId, prompt, files)
                  : controller.freshThread(props.sessionId, prompt, files),
              );
            }}
          >
            {stuck.remedy === "compact" ? (
              <>
                <ArrowCounterClockwiseIcon size={13} /> {props.prompt ? "Compact and retry" : "Compact this thread"}
              </>
            ) : (
              <>
                <NotePencilIcon size={13} /> Start a fresh thread
              </>
            )}
          </Button>
        </Tip>
      ) : stuck && stuck.remedy === "none" && !props.readOnly ? (
        <Tip label="If the image you sent opens fine elsewhere, an older one in this thread is the unreadable one">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              // No retry here: the prompt would go back without its image, quietly asking something else.
              controller.dismissTurnError(props.sessionId, props.turnId);
              void controller.compactAndRetry(props.sessionId, null);
            }}
          >
            <ArrowCounterClockwiseIcon size={13} /> Compact the thread
          </Button>
        </Tip>
      ) : props.prompt && (props.retryable || login) ? (
        <Tip label={login ? "Send the same prompt again once you have signed in" : "Send the same prompt again"}>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => again((files) => controller.retryTurn(props.sessionId, props.prompt as string, files))}
          >
            <ArrowCounterClockwiseIcon size={13} /> Retry
          </Button>
        </Tip>
      ) : null}
      <Tip label="Dismiss">
        <IconButton size="sm" label="Dismiss this error" className="-mt-0.5 -mr-1 shrink-0" onClick={() => controller.dismissTurnError(props.sessionId, props.turnId)}>
          <XIcon size={13} />
        </IconButton>
      </Tip>
    </div>
  );
}

function LoadError(props: { sessionId: string; message: string | null }) {
  const controller = useController();
  const login = signedOut({ message: props.message });
  return (
    <div className="flex items-start gap-3 rounded-xl bg-danger-soft px-3.5 py-3" role="alert">
      <WarningCircleIcon size={16} className="mt-0.5 shrink-0 text-danger" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-fg">{login ? "Sign in to Muse Code to open this thread" : "Could not open this thread"}</p>
        <p className="mt-0.5 text-sm break-words text-muted">
          {login
            ? "Opening this thread needs a signed-in Muse, and the muse CLI this project runs on is not signed in. Run this in a terminal (on the remote machine for an SSH project, inside WSL if MuseCodeIcon uses WSL), sign in, then try again."
            : (props.message ?? "Muse did not answer.")}
        </p>
        {login ? (
          <>
            <div className="mt-2 flex items-center gap-2 rounded-lg bg-sunken py-1 pr-1 pl-3 font-mono text-xs text-fg shadow-[0_0_0_1px_var(--border)]">
              <span className="min-w-0 flex-1 truncate">muse login</span>
              <CopyButton text="muse login" label="Copy command" />
            </div>
            <p className="mt-1 text-2xs break-words text-subtle">{props.message}</p>
            <p className="mt-1.5">
              <HelpLink href={MUSE_HELP_URL}>Sign-in help</HelpLink>
            </p>
          </>
        ) : null}
      </div>
      <Button size="sm" onClick={() => void controller.loadThread(props.sessionId)}>
        Try again
      </Button>
    </div>
  );
}

function EmptyThread(props: { sessionId: string }) {
  const controller = useController();
  // Tapped starters gray out; the view only exists while nothing was sent yet.
  const [tried, setTried] = useState<ReadonlySet<string>>(new Set());
  return (
    <div className="flex flex-col items-center pt-[14vh] text-center">
      <p className="font-display text-2xl text-fg">A clean slate</p>
      <p className="mt-2 max-w-[44ch] text-sm text-muted">
        Describe the change you want. Muse reads the project, runs what it needs, and asks before anything risky.
      </p>
      <div className="mt-5 flex max-w-[560px] flex-wrap justify-center gap-2">
        {STARTER_PROMPTS.map((starter) => (
          <Button
            key={starter}
            size="sm"
            variant="secondary"
            title="Fill the composer with this prompt"
            className={tried.has(starter) ? "opacity-40" : undefined}
            onClick={() => {
              setTried((prev) => new Set(prev).add(starter));
              controller.prefillComposer(props.sessionId, starter);
            }}
          >
            {starter}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** What an empty thread shows while its transcript loads: explicit and centered, with a filling bar. */
function LoadingPanel() {
  return (
    <div role="status" aria-label="Loading thread" className="flex min-h-[40vh] flex-col items-center justify-center gap-3">
      <Spinner size={20} className="text-accent-text" />
      <p className="text-sm text-muted">Loading…</p>
      <LoadingBar />
    </div>
  );
}
