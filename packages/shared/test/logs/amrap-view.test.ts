import { describe, expect, it } from 'vitest';
import { amrapKey, endAmrap, startAmrap, tapRound, type AmrapScore } from '../../src/logs/amrap';
import { amrapResultOf, amrapResultText, amrapSummaryCards, summaryShape } from '../../src/logs/amrap-view';
import { finishLog } from '../../src/logs/ops';
import type { AmrapState, WorkoutLogDoc } from '../../src/logs/schema';
import { amrapBlockOf, amrapLog, iso, LIB, T0, withAmrapState, type AmrapOpts } from './amrap-fixture';

/** A finished "Cindy" with a round done at each of these times (ms after the start). */
function done(lapsMs: number[], opts: AmrapOpts = {}): WorkoutLogDoc {
  const { log, blockId } = amrapLog(opts);
  let next = startAmrap(log, blockId, T0);
  for (const ms of lapsMs) next = tapRound(next, blockId, T0 + ms);
  const end = T0 + (opts.seconds ?? 1200) * 1000;
  return finishLog(endAmrap(next, blockId, end), iso(end + 1000));
}
const card = (log: WorkoutLogDoc, scores: AmrapScore[] = []) => amrapSummaryCards(log, scores)[0]!;
const score = (log: WorkoutLogDoc, rounds: number, daysAgo = 1, logId = 'earlier'): AmrapScore => ({
  key: amrapKey(amrapBlockOf(log))!,
  logId,
  at: iso(T0 - daysAgo * 86_400_000),
  rounds,
});

describe('amrapSummaryCards (the AMRAP cards of the workout summary)', () => {
  it('first time: label, score, reps in total and every round time, no compare line', () => {
    const c = card(done([84_000, 134_500]));
    expect(c.label).toBe('AMRAP · 20 min');
    expect(c.rounds).toBe('2 rounds');
    expect(c.compare).toBeNull();
    expect(c.totals.map((t) => [t.name, t.total])).toEqual([['Pull-up', 10], ['Push-up', 20], ['Air squat', 30]]);
    expect(c.totals[0]!.exerciseId).toBe(LIB[0]);
    expect(c.times).toEqual([
      { label: 'Round 1', time: '1:24', spoken: 'Round 1, 1:24' },
      { label: 'Round 2', time: '0:50', spoken: 'Round 2, 0:50' },
    ]);
  });

  it('a score that beats every earlier one: best so far, then the last time', () => {
    const log = done([60_000, 120_000, 180_000]);
    expect(card(log, [score(log, 2, 3, 'a'), score(log, 1, 1, 'b')]).compare).toBe('Your best so far. Last time: 1 round');
  });

  it('a tie is not a new best', () => {
    const log = done([60_000, 120_000]);
    expect(card(log, [score(log, 2)]).compare).toBe('Last time: 2 rounds');
  });

  it('counts earlier workouts only, never itself or a later one', () => {
    const log = done([60_000]);
    expect(card(log, [score(log, 5, 1, log.id), score(log, 5, -1, 'later')]).compare).toBeNull();
  });

  it('a changed AMRAP (other time or reps) is not compared', () => {
    const before = [score(done([60_000]), 9)];
    expect(card(done([60_000], { seconds: 900 }), before).compare).toBeNull();
    expect(card(done([60_000], { reps: [5, 10, 20] }), before).compare).toBeNull();
  });

  it('own reps: no compare line', () => {
    const log = done([60_000]);
    const state = amrapBlockOf(log).amrap!.state!;
    const own = withAmrapState(log, { ...state, laps: state.laps.map((l) => ({ ...l, reps: [3, 10, 15] })) }, 1);
    expect(card(own, [score(log, 5)]).compare).toBeNull();
  });

  it('a round without a time shows a dash, spoken "no time"', () => {
    const log = done([60_000, 120_000]);
    const state = amrapBlockOf(log).amrap!.state!;
    const untimed: AmrapState = { ...state, laps: state.laps.map((l, i) => (i === 1 ? { ...l, ms: null } : l)) };
    expect(card(withAmrapState(log, untimed, 2)).times[1]).toEqual({ label: 'Round 2', time: '–', spoken: 'Round 2, no time' });
  });

  it('nothing counted (skipped), or no AMRAP: no cards', () => {
    expect(amrapSummaryCards(finishLog(amrapLog().log, iso(T0 + 1000)), [])).toEqual([]);
    expect(amrapSummaryCards({ ...done([60_000]), blocks: [] }, [])).toEqual([]);
  });
});

describe('amrapResultText (an AMRAP in the history sheets)', () => {
  it('reads rounds and this exercise\'s reps', () => {
    expect(amrapResultText(14, 70)).toBe('14 rounds · 70 reps');
    expect(amrapResultText(1, 1)).toBe('1 round · 1 rep');
  });
});

describe('summaryShape (what the summary counts and hides)', () => {
  it('an AMRAP-only workout counts its exercises, never "0 exercises"', () => {
    expect(summaryShape(done([60_000]), [])).toEqual({ exercises: 3, amrapOnly: true });
  });
  it('mixed: normal rows plus the AMRAP ones, each exercise once', () => {
    const log = done([60_000], { withStraight: true });
    const ticked = { ...log, blocks: log.blocks.map((x) => (x.amrap ? x : { ...x, exercises: x.exercises.map((e) => ({ ...e, sets: e.sets.map((t) => ({ ...t, completedAt: iso(T0) })) })) })) };
    expect(summaryShape(ticked, ['bench', LIB[0]!])).toEqual({ exercises: 4, amrapOnly: false });
    // Ticked sets with no progress row (warm-ups only) still keep today's cards.
    expect(summaryShape(ticked, [])).toEqual({ exercises: 3, amrapOnly: false });
    // Nothing else ticked: the AMRAP cards stand alone.
    expect(summaryShape(log, [])).toEqual({ exercises: 3, amrapOnly: true });
  });
  it('without a counted AMRAP it is today\'s count', () => {
    expect(summaryShape(finishLog(amrapLog().log, iso(T0 + 1000)), ['bench'])).toEqual({ exercises: 1, amrapOnly: false });
    expect(summaryShape(finishLog(amrapLog().log, iso(T0 + 1000)), [])).toEqual({ exercises: 0, amrapOnly: false });
  });
});

describe('amrapResultOf (one exercise\'s AMRAP in a finished log)', () => {
  it('rounds and this exercise\'s reps', () => {
    expect(amrapResultOf(done([60_000, 120_000]), LIB[1]!)).toEqual({ rounds: 2, reps: 20 });
  });
  it('null when skipped or not in an AMRAP', () => {
    expect(amrapResultOf(amrapLog().log, LIB[1]!)).toBeNull();
    expect(amrapResultOf(done([60_000]), 'other')).toBeNull();
  });
});
