import { describe, expect, it } from 'vitest';
import {
  amrapClock,
  amrapEndDraft,
  amrapScoresOf,
  applyAmrapEnd,
  draftTotal,
  endAmrap,
  fixAmrapClock,
  saveAmrap,
  startAmrap,
  tapRound,
} from '../../src/logs/amrap';
import { draftConflicts, draftEdits } from '../../src/logs/draft-edits';
import { completeSet } from '../../src/logs/ops';
import { rebaseEdits } from '../../src/logs/rebase';
import { amrapsLost, parseWorkoutLogDocLenient, WorkoutLogDoc as LogSchema, type WorkoutLogDoc } from '../../src/logs/schema';
import { autoFinishTime } from '../../src/logs/summary';
import { swapLogFromPast } from '../../src/logs/workout-swap';
import { T0, amrapBlockOf, amrapLog, iso } from './amrap-fixture';
import { uuid } from './fixture';

// Opus review of ba9240f1 (28 Dec), points 1 to 6: each case failed before its fix.

const MIN = 60_000;
const block = (log: WorkoutLogDoc) => amrapBlockOf(log);
const bench = (log: WorkoutLogDoc) => log.blocks[0]!.exercises[0]!.sets[0]!;
const ticks = (log: WorkoutLogDoc) => block(log).exercises.map((e) => e.sets[0]!.completedAt);

function taps(log: WorkoutLogDoc, blockId: string, atMs: number[]): WorkoutLogDoc {
  return atMs.reduce((l, t) => {
    const next = tapRound(l, blockId, T0 + t);
    if (next === l) throw new Error(`tap at ${t} refused`);
    return next;
  }, log);
}

/** Bench then Cindy (20 min) started at T0, revision 5. */
function started() {
  const { log, blockId } = amrapLog({ withStraight: true });
  return { log: startAmrap({ ...log, revision: 5 }, blockId, T0), blockId };
}

const merged = (base: WorkoutLogDoc, draft: WorkoutLogDoc, onto: WorkoutLogDoc) => rebaseEdits(onto, draftEdits(base, draft).edits).doc;

describe('review 1: a phone clock that jumps past the full time', () => {
  it('is fixed back (not ended): still running at minute 5, and taps count', () => {
    const { log, blockId } = started();
    const jump = T0 + 5 * MIN + 60 * MIN; // minute 5 of 20, the phone clock now an hour ahead
    expect(amrapClock(block(log), log.status, jump).phase).not.toBe('running');
    const fixed = fixAmrapClock(log, blockId, 5 * MIN, jump);
    expect(fixed).not.toBe(log);
    const clock = amrapClock(block(fixed), fixed.status, jump);
    expect(clock.phase).toBe('running');
    expect(clock.passedMs).toBe(5 * MIN);
    const tapped = tapRound(fixed, blockId, jump + 10_000);
    expect(block(tapped).amrap!.rounds).toBe(1);
    expect(block(tapped).amrap!.state!.laps[0]!.ms).toBe(5 * MIN + 10_000);
  });

  it('still refuses an ended or paused clock (same object)', () => {
    const { log, blockId } = started();
    const ended = endAmrap(log, blockId, T0 + 3 * MIN);
    expect(fixAmrapClock(ended, blockId, MIN, T0 + 90 * MIN)).toBe(ended);
  });
});

describe('review 2: another tab ended and corrected the score by hand', () => {
  /** Base: 1 round. Server (tab A): round 2, ended, a total corrected by hand, saved. Draft (tab B): rounds 2 and 3, running. */
  function twoTabs() {
    const { log: s, blockId } = started();
    const base = taps(s, blockId, [MIN]);
    const two = taps(base, blockId, [2 * MIN]);
    const end = endAmrap(two, blockId, T0 + 4 * MIN);
    const corrected = applyAmrapEnd(end, blockId, draftTotal(amrapEndDraft(block(end))!, 0, 12), T0 + 4 * MIN);
    const server = { ...saveAmrap(corrected, blockId, T0 + 4 * MIN), revision: 9 };
    const draft = taps(base, blockId, [2 * MIN, 3 * MIN]);
    return { base, server, draft, blockId };
  }

  it('a running draft does not overwrite it: the server copy stays and the conflict shows', () => {
    const { base, server, draft } = twoTabs();
    expect(block(server).exercises[0]!.sets[0]!.actualReps).toBe(12);
    const out = merged(base, draft, server);
    expect(block(out)).toEqual(block(server));
    expect(draftConflicts(base, draft, server)).toBe(true);
  });

  it('both ended with different corrections: a conflict, the server copy stays', () => {
    const { base, server, draft: running, blockId } = twoTabs();
    const end = endAmrap(running, blockId, T0 + 5 * MIN);
    const draft = applyAmrapEnd(end, blockId, draftTotal(amrapEndDraft(block(end))!, 1, 33), T0 + 5 * MIN);
    expect(merged(base, draft, server)).toEqual(server);
    expect(draftConflicts(base, draft, server)).toBe(true);
  });

  it('an unfinished earlier save of the same clock is still replaced whole (the draft ended it)', () => {
    const { base, draft: running, blockId } = twoTabs();
    const server = { ...taps(base, blockId, [2 * MIN]), revision: 9 };
    const draft = endAmrap(running, blockId, T0 + 5 * MIN);
    expect(block(merged(base, draft, server))).toEqual(block(draft));
    expect(draftConflicts(base, draft, server)).toBe(false);
  });
});

describe('review 3: the tick time is the latest round tapped', () => {
  it('after 3 taps every tick is the third tap, so auto-finish uses the latest round', () => {
    const { log: s, blockId } = started();
    const log = taps(s, blockId, [MIN, 2 * MIN, 15 * MIN]);
    expect(ticks(log)).toEqual([iso(T0 + 15 * MIN), iso(T0 + 15 * MIN), iso(T0 + 15 * MIN)]);
    expect(autoFinishTime(log)).toBe(iso(T0 + 15 * MIN));
  });

  it('a later correction in the end editor keeps the tick time', () => {
    const { log: s, blockId } = started();
    const end = endAmrap(taps(s, blockId, [MIN, 2 * MIN]), blockId, T0 + 3 * MIN);
    const fixed = applyAmrapEnd(end, blockId, draftTotal(amrapEndDraft(block(end))!, 0, 20), T0 + 9 * MIN);
    expect(ticks(fixed)).toEqual(ticks(end));
  });
});

describe('review 4: a log with an unreadable AMRAP', () => {
  function stored() {
    const { log: s, blockId } = started();
    const log = completeSet(taps(s, blockId, [MIN, 2 * MIN]), bench(s).id, iso(T0 + 30_000));
    const raw = JSON.parse(JSON.stringify(log)) as { blocks: Array<{ id: string; amrap?: { state: { laps: unknown } } }> };
    raw.blocks.find((b) => b.id === blockId)!.amrap!.state.laps = 'broken';
    return { log, raw, blockId };
  }

  it('reads with only the AMRAP dropped: the ticks and totals stay, and the drop is named', () => {
    const { log, raw, blockId } = stored();
    expect(LogSchema.safeParse(raw).success).toBe(false);
    const read = parseWorkoutLogDocLenient(raw);
    expect(read.success).toBe(true);
    const got = read.data!;
    const b = got.blocks.find((x) => x.id === blockId)!;
    expect(b.amrap ?? null).toBeNull();
    expect(b.exercises).toEqual(block(log).exercises);
    expect(bench(got).completedAt).toBe(iso(T0 + 30_000));
    expect(read.amrapDropped).toEqual([blockId]);
    expect(amrapsLost(log, got)).toEqual([blockId]);
  });

  it('a readable log names no drop', () => {
    const { log } = stored();
    const read = parseWorkoutLogDocLenient(JSON.parse(JSON.stringify(log)));
    expect(read.amrapDropped).toEqual([]);
    expect(amrapsLost(log, read.data!)).toEqual([]);
  });

  it('a draft read that way never saves the loss: the server keeps its AMRAP and the conflict shows', () => {
    const { log: server, raw, blockId } = stored();
    const draft = parseWorkoutLogDocLenient(raw).data!;
    const out = merged(server, draft, server);
    expect(block(out).amrap).toEqual(block(server).amrap);
    expect(out.blocks.find((b) => b.id === blockId)).toEqual(block(server));
    expect(draftConflicts(server, draft, server)).toBe(true);
  });
});

describe('review 5: a past AMRAP with 0 rounds and some reps', () => {
  it('is done again as the AMRAP (all exercises, no rounds, clock or ticks)', () => {
    const { log: s, blockId } = started();
    const end = endAmrap(s, blockId, T0 + 20 * MIN);
    const scored = applyAmrapEnd(end, blockId, draftTotal(amrapEndDraft(block(end))!, 0, 3), T0 + 20 * MIN);
    expect(block(scored).amrap!.rounds).toBe(0);
    const past = { ...scored, status: 'completed' as const, finishedAt: iso(T0 + 21 * MIN) };
    const swapped = swapLogFromPast(past, null, uuid, iso(T0 + 60 * MIN));
    const b = amrapBlockOf(swapped);
    expect(b.amrap).toEqual({ seconds: 1200, name: 'Cindy', rounds: null, state: null });
    expect(b.exercises).toHaveLength(3);
    expect(b.exercises.every((e) => e.sets.every((x) => x.completedAt === null && x.actualReps === null))).toBe(true);
    expect(LogSchema.parse(swapped)).toEqual(swapped);
  });
});

describe('review 6: an AMRAP started but nothing counted', () => {
  it('adds no score ("last time 0 rounds" never shows)', () => {
    const { log: s, blockId } = started();
    const done = completeSet(endAmrap(s, blockId, T0 + 20 * MIN), bench(s).id, iso(T0 + 30_000));
    const log = { ...done, status: 'completed' as const, finishedAt: iso(T0 + 21 * MIN) };
    expect(block(log).amrap!.rounds).toBe(0);
    expect(amrapScoresOf(log)).toEqual([]);
  });
});

describe('review round 2: tick times compare as instants, not text', () => {
  /** The server's way of writing the same instant ("+00:00" in place of "Z"). */
  const asServer = (t: string | null) => (t === null ? null : t.replace('Z', '+00:00'));

  it('an ended, saved draft whose reply was lost matches the server copy written as "+00:00": no conflict', () => {
    const { log: s, blockId } = started();
    const base = taps(s, blockId, [MIN]);
    const draft = saveAmrap(endAmrap(taps(base, blockId, [2 * MIN]), blockId, T0 + 4 * MIN), blockId, T0 + 4 * MIN);
    const server: WorkoutLogDoc = {
      ...draft,
      revision: 9,
      blocks: draft.blocks.map((b) => ({
        ...b,
        exercises: b.exercises.map((e) => ({ ...e, sets: e.sets.map((x) => ({ ...x, completedAt: asServer(x.completedAt) })) })),
      })),
    };
    expect(ticks(server)[0]).toMatch(/\+00:00$/);
    expect(draftConflicts(base, draft, server)).toBe(false);
    expect(merged(base, draft, server)).toBe(server);
  });
});
