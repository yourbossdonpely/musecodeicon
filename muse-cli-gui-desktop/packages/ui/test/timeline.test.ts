import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildTimeline, windowTimeline, TIMELINE_WINDOW } from "../src/model/timeline.js";
import type { LocalEcho, TurnView } from "../src/model/fold.js";
import type { MspItem, ShellRun } from "../src/types.js";

const T0 = Date.parse("2026-12-09T10:00:00Z");

function prompt(turnId: string, at: number): MspItem {
  return { itemId: `u-${turnId}`, kind: "userMessage", status: "completed", revision: 1, turnId, recordedAt: new Date(at).toISOString(), text: `prompt ${turnId}` };
}

function reply(turnId: string, at: number): MspItem {
  return { itemId: `r-${turnId}`, kind: "agentMessage", status: "completed", revision: 1, turnId, recordedAt: new Date(at).toISOString(), text: `reply ${turnId}` };
}

function finishedTurn(turnId: string, at: number): TurnView {
  return {
    key: `turn:${turnId}`,
    turnId,
    prompt: prompt(turnId, at),
    entries: [],
    final: reply(turnId, at + 1000),
    after: [],
    info: { turnId, startedAt: at, completedAt: at + 2000, terminal: "completed" },
    running: false,
  };
}

function runningTurn(turnId: string, at: number, withPrompt: boolean): TurnView {
  return {
    key: `turn:${turnId}`,
    turnId,
    prompt: withPrompt ? prompt(turnId, at) : null,
    entries: [],
    final: null,
    after: [],
    info: { turnId, startedAt: at },
    running: true,
  };
}

function echo(localId: string, text: string, turnId: string | null, disposition: LocalEcho["disposition"], createdAt: number): LocalEcho {
  return { localId, text, turnId, disposition, createdAt };
}

function kinds(entries: ReturnType<typeof buildTimeline>): string[] {
  return entries.map((e) => (e.kind === "turn" ? `turn:${e.turn.turnId}` : e.kind === "run" ? `run:${e.run.id}` : `echo:${e.echo.localId}`));
}

describe("buildTimeline", () => {
  it("keeps turns and shell runs in time order", () => {
    const run: ShellRun = { id: "sh1", sessionId: "s", command: "git status", exitCode: 0, output: "", truncated: false, durationMs: 1, at: new Date(T0 + 5000).toISOString() };
    const entries = buildTimeline([finishedTurn("t1", T0), finishedTurn("t2", T0 + 10_000)], [run], []);
    assert.deepEqual(kinds(entries), ["turn:t1", "run:sh1", "turn:t2"]);
  });

  it("sorts a fresh prompt under the previous reply, above the running turn", () => {
    // The prompt item has not landed yet: the turn is running with no prompt, and the
    // echo is the only copy of what the user sent. It must sit under the previous
    // turn (reply first, chips with it) so Working lands under it, never above it.
    const entries = buildTimeline([finishedTurn("t1", T0), runningTurn("t2", T0 + 10_000, false)], [], [echo("e1", "second question", "t2", "started", T0 + 9000)]);
    assert.deepEqual(kinds(entries), ["turn:t1", "echo:e1", "turn:t2"]);
  });

  it("pins the echo ahead of its turn even when the clocks disagree", () => {
    // Remote host whose clock trails the client: the turn's start reads older than
    // the echo written just before it. The echo still goes first: it caused the turn.
    const entries = buildTimeline([finishedTurn("t1", T0), runningTurn("t2", T0 + 8000, false)], [], [echo("e1", "second question", "t2", "started", T0 + 9000)]);
    assert.deepEqual(kinds(entries), ["turn:t1", "echo:e1", "turn:t2"]);
  });

  it("leaves the echo out once its turn shows the prompt", () => {
    const entries = buildTimeline([finishedTurn("t1", T0), runningTurn("t2", T0 + 10_000, true)], [], [echo("e1", "second question", "t2", "started", T0 + 9000)]);
    assert.deepEqual(kinds(entries), ["turn:t1", "turn:t2"]);
  });

  it("keeps a steered note beside its prompted turn", () => {
    const entries = buildTimeline([runningTurn("t1", T0, true)], [], [echo("e1", "actually use tabs", "t1", "steered", T0 + 5000)]);
    assert.deepEqual(kinds(entries), ["turn:t1", "echo:e1"]);
  });

  it("never shows queued prompts in the transcript", () => {
    const entries = buildTimeline([runningTurn("t1", T0, true)], [], [echo("e1", "later", null, "queued", T0 + 5000)]);
    assert.deepEqual(kinds(entries), ["turn:t1"]);
  });

  it("orders several pending prompts by when they were written", () => {
    const entries = buildTimeline(
      [finishedTurn("t1", T0)],
      [],
      [echo("e2", "second", null, "sending", T0 + 9000), echo("e1", "first", null, "sending", T0 + 8000)],
    );
    assert.deepEqual(kinds(entries), ["turn:t1", "echo:e1", "echo:e2"]);
  });
});

describe("windowTimeline", () => {
  it("keeps only the newest entries, and everything when the window covers it", () => {
    const entries = Array.from({ length: 100 }, (_, i) => i);
    assert.deepEqual(windowTimeline(entries, TIMELINE_WINDOW), entries.slice(-TIMELINE_WINDOW));
    assert.deepEqual(windowTimeline(entries, 100), entries);
    assert.deepEqual(windowTimeline(entries, 250), entries);
    assert.deepEqual(windowTimeline(entries, 0), []);
    assert.deepEqual(windowTimeline([], 10), []);
  });

  it("always includes the newest entry, where the active turn lives", () => {
    const entries = Array.from({ length: 500 }, (_, i) => i);
    for (const visible of [1, 7, TIMELINE_WINDOW]) {
      assert.equal(windowTimeline(entries, visible).at(-1), 499);
    }
  });
});
