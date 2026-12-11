import type { ShellRun } from "../types.js";
import type { LocalEcho, TurnView } from "./fold.js";

/** One row of the thread timeline: a turn, a `!` shell run, or a prompt still on its way out. */
export type TimelineEntry =
  | { kind: "turn"; at: number; turn: TurnView; index: number }
  | { kind: "run"; at: number; run: ShellRun }
  | { kind: "echo"; at: number; echo: LocalEcho };

function parseTime(iso: string | undefined): number | null {
  if (!iso) {
    return null;
  }
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : time;
}

/** When the prompt went in: its record time, or when its turn started. */
export function sentTime(turn: TurnView): number | null {
  return parseTime(turn.prompt?.recordedAt) ?? turn.info?.startedAt ?? null;
}

/** When the turn finished: the live completion, or its reply's record time for history. */
export function completedTime(turn: TurnView): number | null {
  return turn.info?.completedAt ?? parseTime(turn.final?.recordedAt) ?? parseTime(turn.entries[turn.entries.length - 1]?.recordedAt);
}

/** Timeline entries rendered on first paint; older ones arrive a chunk at a time. */
export const TIMELINE_WINDOW = 40;

/** The last `visible` timeline entries — the part of a long thread a fresh open actually shows. */
export function windowTimeline<T>(timeline: readonly T[], visible: number): T[] {
  return visible >= timeline.length ? [...timeline] : timeline.slice(timeline.length - Math.max(0, visible));
}

/**
 * Turns, shell runs and pending prompts in one time order. A prompt still on its
 * way out sorts where it was written — under the previous turn's reply and chips —
 * so the running turn's Working line lands under it, never above it. An echo pinned
 * to its turn sorts just ahead of that turn even when the clocks disagree. An echo
 * whose turn already shows its prompt is redundant (one prompt per turn; a steered
 * note excepted, since it lands inside the turn as its own bubble) and stays out,
 * so a late match never doubles the message.
 */
export function buildTimeline(turns: TurnView[], shellRuns: ShellRun[] | null | undefined, echoes: readonly LocalEcho[]): TimelineEntry[] {
  let last = 0;
  const blocks = turns.map((turn, index) => {
    const at = sentTime(turn) ?? completedTime(turn) ?? last + 1;
    last = at;
    return { kind: "turn" as const, at, turn, index };
  });
  const runs = (shellRuns ?? []).map((run) => ({ kind: "run" as const, at: Date.parse(run.at) || 0, run }));
  const turnAt = new Map<string, number>();
  const prompted = new Set<string>();
  for (const block of blocks) {
    if (block.turn.turnId) {
      turnAt.set(block.turn.turnId, block.at);
      if (block.turn.prompt) {
        prompted.add(block.turn.turnId);
      }
    }
  }
  const pending: TimelineEntry[] = [];
  for (const echo of echoes) {
    if (echo.disposition === "queued") {
      continue;
    }
    if (echo.disposition !== "steered" && echo.turnId != null && prompted.has(echo.turnId)) {
      continue;
    }
    // A steered note joins its turn in progress, so it keeps its own time; a prompt
    // echo caused its turn, so it pins just ahead of it whatever the clocks say.
    const pinned = echo.turnId != null && echo.disposition !== "steered" ? turnAt.get(echo.turnId) : undefined;
    pending.push({ kind: "echo", at: pinned != null ? Math.min(echo.createdAt, pinned - 1) : echo.createdAt, echo });
  }
  return [...blocks, ...runs, ...pending].sort((a, b) => a.at - b.at);
}
