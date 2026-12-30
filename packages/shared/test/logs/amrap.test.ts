import { describe, expect, it } from 'vitest';
import {
  amrapClock,
  amrapEndDraft,
  amrapKey,
  amrapLabel,
  amrapRoundReps,
  amrapRoundTimes,
  amrapScoresOf,
  applyAmrapEnd,
  canSaveAmrap,
  compareAmrap,
  draftRounds,
  draftTotal,
  endAmrap,
  fixAmrapClock,
  hasOwnReps,
  hasOwnRepsWith,
  isAmrap,
  pauseAmrap,
  resumeAmrap,
  roundsText,
  saveAmrap,
  setRoundReps,
  startAmrap,
  tapRound,
  type AmrapEndDraft,
  type AmrapScore,
} from '../../src/logs/amrap';
import { finishLog, reopenLog } from '../../src/logs/ops';
import { WorkoutLogDoc, type AmrapLap, type AmrapState } from '../../src/logs/schema';
import type { WorkoutLogDoc as WorkoutLogDocT } from '../../src/logs/schema';
import { WorkoutDoc } from '../../src/workouts/schema';
import { fixtureSectionedWorkout, fixtureWorkout } from './fixture';
import { startLogFromWorkout } from '../../src/logs/start';
import { uuid } from './fixture';
import { LIB, T0, amrapBlockOf, amrapLog, amrapWorkout, iso, withAmrapState } from './amrap-fixture';

const FULL = 1_200_000;
const S = 1000;
const CINDY = [5, 10, 15];
const clockOf = (log: WorkoutLogDocT, now: number) => amrapClock(amrapBlockOf(log), log.status, now);
const amrapOf = (log: WorkoutLogDocT) => amrapBlockOf(log).amrap!;
const stateOf = (log: WorkoutLogDocT) => amrapOf(log).state!;
const totals = (log: WorkoutLogDocT) => amrapBlockOf(log).exercises.map((e) => e.sets[0]!.actualReps);
const ticked = (log: WorkoutLogDocT) => amrapBlockOf(log).exercises.map((e) => e.sets[0]!.completedAt !== null);
const every = (n: number, gap: number, from = 0) => Array.from({ length: n }, (_, i) => from + (i + 1) * gap);
const valid = (log: WorkoutLogDocT) => WorkoutLogDoc.safeParse(JSON.parse(JSON.stringify(log))).success;

/** Started at T0, then a round tapped at each of `atMs` (ms after T0, no pauses). */
function tapped(atMs: number[], opts = {}) {
  const { log, blockId } = amrapLog(opts);
  let l = startAmrap(log, blockId, T0);
  for (const t of atMs) {
    const next = tapRound(l, blockId, T0 + t);
    if (next === l) throw new Error(`tap at ${t} refused`);
    l = next;
  }
  return { log: l, blockId };
}
/** The end draft of the log's AMRAP (it must have one). */
function draftOf(log: WorkoutLogDocT): AmrapEndDraft {
  const d = amrapEndDraft(amrapBlockOf(log));
  if (!d) throw new Error('no end draft');
  return d;
}
/** The draft after `steps` (+1 / -1) on the ended block. */
function drafted(log: WorkoutLogDocT, steps: Array<1 | -1>): AmrapEndDraft {
  const block = amrapBlockOf(log);
  let d = amrapEndDraft(block)!;
  for (const step of steps) d = draftRounds(block, d, step);
  return d;
}

describe('amrap: the block', () => {
  it('isAmrap reads plan and log blocks; a normal block is not one', () => {
    expect(amrapWorkout({ withStraight: true }).blocks.map(isAmrap)).toEqual([false, true]);
    expect(amrapLog({ withStraight: true }).log.blocks.map(isAmrap)).toEqual([false, true]);
  });

  it('start copies the plan with no score and no clock', () => {
    const { log } = amrapLog();
    expect(amrapOf(log)).toEqual({ seconds: 1200, name: 'Cindy', rounds: null, state: null });
    expect(amrapBlockOf(log).kind).toBe('superset');
    expect(amrapRoundReps(amrapBlockOf(log))).toEqual(CINDY);
    expect(valid(log)).toBe(true);
  });

  it('labels', () => {
    expect(amrapLabel(amrapBlockOf(amrapLog().log))).toBe('AMRAP · 20 min');
    expect(amrapLabel(amrapBlockOf(amrapLog({ seconds: 90 }).log))).toBe('AMRAP · 1 min 30 s');
    expect(amrapLabel(amrapWorkout().blocks[0]!)).toBe('AMRAP · 20 min');
    expect(roundsText(0)).toBe('0 rounds');
    expect(roundsText(1)).toBe('1 round');
    expect(roundsText(14)).toBe('14 rounds');
  });
});

describe('amrap 1: the clock', () => {
  it('before the start nothing runs', () => {
    const { log } = amrapLog();
    expect(clockOf(log, T0 + 5 * S)).toEqual({ phase: 'before', passedMs: 0, leftMs: FULL, endsAt: null, green: false, roundInProgress: 1 });
  });

  it('at 0, mid-way, exactly full and past full', () => {
    const { log, blockId } = amrapLog();
    const l = startAmrap(log, blockId, T0);
    expect(amrapOf(l)).toMatchObject({ rounds: 0, state: { startedAt: T0, runAt: T0, bankedMs: 0, laps: [], endedAt: null } });
    expect(clockOf(l, T0)).toEqual({ phase: 'running', passedMs: 0, leftMs: FULL, endsAt: T0 + FULL, green: false, roundInProgress: 1 });
    expect(clockOf(l, T0 + 600 * S)).toMatchObject({ phase: 'running', passedMs: 600 * S, leftMs: 600 * S, endsAt: T0 + FULL });
    expect(clockOf(l, T0 + FULL)).toEqual({ phase: 'ended', passedMs: FULL, leftMs: 0, endsAt: null, green: false, roundInProgress: null });
    expect(clockOf(l, T0 + FULL + 60 * S)).toMatchObject({ phase: 'ended', passedMs: FULL, leftMs: 0 });
  });

  it('two pauses are left out', () => {
    const { log, blockId } = amrapLog();
    let l = startAmrap(log, blockId, T0);
    l = pauseAmrap(l, blockId, T0 + 100 * S);
    expect(clockOf(l, T0 + 120 * S)).toMatchObject({ phase: 'paused', passedMs: 100 * S, endsAt: null, roundInProgress: 1 });
    l = resumeAmrap(l, blockId, T0 + 150 * S);
    l = pauseAmrap(l, blockId, T0 + 200 * S);
    l = resumeAmrap(l, blockId, T0 + 300 * S);
    expect(clockOf(l, T0 + 400 * S)).toMatchObject({ phase: 'running', passedMs: 250 * S, leftMs: FULL - 250 * S, endsAt: T0 + 400 * S + FULL - 250 * S });
  });

  it('reopened after the time ran out: ended, and End fixes endedAt at the real end', () => {
    const { log, blockId } = amrapLog();
    let l = startAmrap(log, blockId, T0);
    l = pauseAmrap(l, blockId, T0 + 100 * S);
    l = resumeAmrap(l, blockId, T0 + 160 * S);
    expect(clockOf(l, T0 + 3_000 * S).phase).toBe('ended');
    const ended = endAmrap(l, blockId, T0 + 3_000 * S);
    expect(stateOf(ended)).toMatchObject({ endedAt: T0 + 60 * S + FULL, bankedMs: FULL, runAt: null });
    expect(clockOf(ended, T0 + 4_000 * S)).toMatchObject({ phase: 'ended', passedMs: FULL });
    expect(endAmrap(ended, blockId, T0 + 5_000 * S)).toBe(ended);
    expect(resumeAmrap(ended, blockId, T0 + 5_000 * S)).toBe(ended);
    expect(startAmrap(ended, blockId, T0 + 5_000 * S)).toBe(ended);
    expect(pauseAmrap(ended, blockId, T0 + 5_000 * S)).toBe(ended);
  });

  it('End early keeps the time passed; End while paused too', () => {
    const { log, blockId } = amrapLog();
    const l = endAmrap(startAmrap(log, blockId, T0), blockId, T0 + 90 * S);
    expect(stateOf(l)).toMatchObject({ endedAt: T0 + 90 * S, bankedMs: 90 * S, runAt: null });
    expect(clockOf(l, T0 + 200 * S)).toMatchObject({ phase: 'ended', passedMs: 90 * S, leftMs: FULL - 90 * S });
    const p = endAmrap(pauseAmrap(startAmrap(log, blockId, T0), blockId, T0 + 50 * S), blockId, T0 + 500 * S);
    expect(stateOf(p)).toMatchObject({ endedAt: T0 + 500 * S, bankedMs: 50 * S });
    expect(endAmrap(log, blockId, T0)).toBe(log);
  });

  it('phone clock moved back: never below the last round; moved forward: never past full', () => {
    const { log } = tapped([10 * S]);
    expect(clockOf(log, T0 + 5 * S).passedMs).toBe(10 * S);
    expect(clockOf(log, T0 - 60 * S).passedMs).toBe(10 * S);
    expect(clockOf(log, T0 + 5 * 3600 * S)).toMatchObject({ phase: 'ended', passedMs: FULL });
  });

  it('fixAmrapClock moves runAt so the clock reads the true time; never before the last lap; refused when not running', () => {
    const { log, blockId } = tapped([10 * S]);
    const fixed = fixAmrapClock(log, blockId, 40 * S, T0 + 50 * S);
    expect(clockOf(fixed, T0 + 50 * S).passedMs).toBe(40 * S);
    expect(clockOf(fixed, T0 + 51 * S).passedMs).toBe(41 * S);
    expect(stateOf(fixed).laps).toEqual(stateOf(log).laps);
    expect(clockOf(fixAmrapClock(log, blockId, 5 * S, T0 + 50 * S), T0 + 50 * S).passedMs).toBe(10 * S);
    expect(clockOf(fixAmrapClock(log, blockId, FULL + 9 * S, T0 + 50 * S), T0 + 50 * S).phase).toBe('ended');
    expect(fixAmrapClock(log, blockId, 50 * S, T0 + 50 * S)).toBe(log);
    const paused = pauseAmrap(log, blockId, T0 + 20 * S);
    expect(fixAmrapClock(paused, blockId, 40 * S, T0 + 50 * S)).toBe(paused);
  });

  it('a finished log never runs again, also after Add missed sets', () => {
    const { log, blockId } = tapped([10 * S]);
    const done = finishLog(log, iso(T0 + 30 * S));
    expect(done.status).toBe('completed');
    expect(clockOf(done, T0 + 40 * S).phase).toBe('ended');
    expect(stateOf(done)).toMatchObject({ endedAt: T0 + 30 * S, bankedMs: 30 * S, runAt: null });
    expect(resumeAmrap(done, blockId, T0 + 40 * S)).toBe(done);
    expect(tapRound(done, blockId, T0 + 40 * S)).toBe(done);
    // Finished by the server's idle job while the clock was running (the server never touches the clock).
    const auto: WorkoutLogDocT = { ...log, status: 'completed', autoFinished: true, finishedAt: iso(T0 + 3 * 3600 * S) };
    expect(clockOf(auto, T0 + 3 * 3600 * S).phase).toBe('ended');
    const reopened = reopenLog(auto, iso(T0 + 4 * 3600 * S));
    expect(reopened.status).toBe('in_progress');
    expect(clockOf(reopened, T0 + 4 * 3600 * S)).toMatchObject({ phase: 'ended', passedMs: FULL });
    expect(stateOf(reopened).endedAt).toBe(T0 + FULL);
    expect(tapRound(reopened, blockId, T0 + 4 * 3600 * S)).toBe(reopened);
    expect(startAmrap(reopened, blockId, T0 + 4 * 3600 * S)).toBe(reopened);
    expect(resumeAmrap(reopened, blockId, T0 + 4 * 3600 * S)).toBe(reopened);
  });

  it('start is refused twice, on a normal block and on a finished log', () => {
    const { log, blockId } = amrapLog({ withStraight: true });
    const started = startAmrap(log, blockId, T0);
    expect(startAmrap(started, blockId, T0 + S)).toBe(started);
    expect(startAmrap(log, log.blocks[0]!.id, T0)).toBe(log);
    const discarded: WorkoutLogDocT = { ...log, status: 'discarded' };
    expect(startAmrap(discarded, blockId, T0)).toBe(discarded);
  });
});

describe('amrap 2: tapping a round', () => {
  it('the 2-second guard from Start', () => {
    const { log, blockId } = amrapLog();
    const l = startAmrap(log, blockId, T0);
    expect(tapRound(l, blockId, T0 + 1_999)).toBe(l);
    const one = tapRound(l, blockId, T0 + 2_000);
    expect(amrapOf(one)).toMatchObject({ rounds: 1, state: { laps: [{ ms: 2_000, reps: CINDY }] } });
    expect(totals(one)).toEqual(CINDY);
    expect(ticked(one)).toEqual([true, true, true]);
    expect(one.lastActivityAt).toBe(iso(T0 + 2_000));
    expect(one.revision).toBe(l.revision + 1);
    expect(clockOf(one, T0 + 2_000).roundInProgress).toBe(2);
    expect(valid(one)).toBe(true);
  });

  it('the guard after a round; green on after a tap and off at 2 s', () => {
    const { log, blockId } = tapped([10 * S]);
    expect(clockOf(log, T0 + 10 * S).green).toBe(true);
    expect(clockOf(log, T0 + 11_999).green).toBe(true);
    expect(clockOf(log, T0 + 12 * S).green).toBe(false);
    expect(tapRound(log, blockId, T0 + 11_999)).toBe(log);
    expect(amrapOf(tapRound(log, blockId, T0 + 12 * S)).rounds).toBe(2);
  });

  it('green is off after a pause, also once resumed', () => {
    const { log, blockId } = tapped([10 * S]);
    const paused = pauseAmrap(log, blockId, T0 + 11 * S);
    expect(clockOf(paused, T0 + 11 * S).green).toBe(false);
    const resumed = resumeAmrap(paused, blockId, T0 + 20 * S);
    expect(clockOf(resumed, T0 + 20_500).green).toBe(false);
  });

  it('the guard after Resume (also the start after a countdown or Skip) counts running time since it, without green', () => {
    const { log, blockId } = tapped([3 * S]);
    let l = pauseAmrap(log, blockId, T0 + 10 * S);
    l = resumeAmrap(l, blockId, T0 + 20 * S);
    expect(clockOf(l, T0 + 21 * S).green).toBe(false);
    expect(tapRound(l, blockId, T0 + 21_999)).toBe(l);
    const two = tapRound(l, blockId, T0 + 22 * S);
    expect(stateOf(two).laps.map((x) => x.ms)).toEqual([3 * S, 12 * S]);
    // Edit, Done, then the countdown's end (or Skip) is one resume: the guard runs from it again.
    let e = pauseAmrap(two, blockId, T0 + 30 * S);
    e = setRoundReps(e, blockId, [4, 10, 15], T0 + 35 * S);
    e = resumeAmrap(e, blockId, T0 + 38 * S);
    expect(tapRound(e, blockId, T0 + 39_999)).toBe(e);
    expect(stateOf(tapRound(e, blockId, T0 + 40 * S)).laps.at(-1)).toEqual({ ms: 22 * S, reps: [4, 10, 15] });
  });

  it('refused paused, before the start and at full time; 1 ms before full counts', () => {
    const { log, blockId } = amrapLog();
    expect(tapRound(log, blockId, T0)).toBe(log);
    const started = tapRound(startAmrap(log, blockId, T0), blockId, T0 + 10 * S);
    const paused = pauseAmrap(started, blockId, T0 + 20 * S);
    expect(tapRound(paused, blockId, T0 + 30 * S)).toBe(paused);
    expect(tapRound(started, blockId, T0 + FULL)).toBe(started);
    expect(tapRound(started, blockId, T0 + FULL + 5 * S)).toBe(started);
    expect(stateOf(tapRound(started, blockId, T0 + FULL - 1)).laps.map((x) => x.ms)).toEqual([10 * S, FULL - 1]);
    const ended = endAmrap(started, blockId, T0 + 30 * S);
    expect(tapRound(ended, blockId, T0 + 40 * S)).toBe(ended);
  });

  it('round 501 is refused', () => {
    const { log, blockId } = amrapLog({ seconds: 7200 });
    const laps: AmrapLap[] = every(500, 2 * S).map((ms) => ({ ms, reps: CINDY }));
    const full = withAmrapState(log, { startedAt: T0, runAt: T0, bankedMs: 0, laps, roundReps: null, endedAt: null, savedAt: null }, 500);
    expect(valid(full)).toBe(true);
    expect(tapRound(full, blockId, T0 + 1_100 * S)).toBe(full);
  });
});

describe('amrap 3: edit while running', () => {
  const NEW = [3, 10, 15];

  it('pause, 30 s, Done, 3 s, resume: the 33 s are in no round and not in the clock', () => {
    const { log, blockId } = tapped([60 * S]);
    let l = pauseAmrap(log, blockId, T0 + 70 * S);
    l = setRoundReps(l, blockId, NEW, T0 + 100 * S);
    l = resumeAmrap(l, blockId, T0 + 103 * S);
    expect(clockOf(l, T0 + 103 * S).passedMs).toBe(70 * S);
    l = tapRound(l, blockId, T0 + 123 * S);
    expect(stateOf(l).laps).toEqual([
      { ms: 60 * S, reps: CINDY },
      { ms: 90 * S, reps: NEW },
    ]);
    expect(amrapRoundTimes(amrapBlockOf(l))).toEqual([
      { round: 1, seconds: 60 },
      { round: 2, seconds: 30 },
    ]);
  });

  it('after Done and before resume: paused with the new reps, taps refused; resume twice = the same object', () => {
    const { log, blockId } = tapped([60 * S]);
    const paused = pauseAmrap(log, blockId, T0 + 70 * S);
    const done = setRoundReps(paused, blockId, NEW, T0 + 80 * S);
    expect(clockOf(done, T0 + 90 * S)).toMatchObject({ phase: 'paused', passedMs: 70 * S });
    expect(amrapRoundReps(amrapBlockOf(done))).toEqual(NEW);
    expect(stateOf(done).laps).toEqual(stateOf(paused).laps);
    expect(totals(done)).toEqual(totals(paused));
    expect(tapRound(done, blockId, T0 + 90 * S)).toBe(done);
    const resumed = resumeAmrap(done, blockId, T0 + 83 * S);
    expect(resumeAmrap(resumed, blockId, T0 + 84 * S)).toBe(resumed);
  });

  it('X keeps the reps; paused before stays paused', () => {
    const { log, blockId } = tapped([60 * S]);
    const x = resumeAmrap(pauseAmrap(log, blockId, T0 + 70 * S), blockId, T0 + 80 * S);
    expect(amrapRoundReps(amrapBlockOf(x))).toEqual(CINDY);
    expect(stateOf(x).roundReps).toBeNull();
    const before = pauseAmrap(log, blockId, T0 + 70 * S);
    const edited = setRoundReps(before, blockId, NEW, T0 + 90 * S);
    expect(clockOf(edited, T0 + 200 * S)).toMatchObject({ phase: 'paused', passedMs: 70 * S });
  });

  it('at full time refused: no pause, no reps change', () => {
    const { log, blockId } = tapped([60 * S]);
    expect(pauseAmrap(log, blockId, T0 + FULL)).toBe(log);
    expect(setRoundReps(log, blockId, NEW, T0 + FULL)).toBe(log);
    const ended = endAmrap(log, blockId, T0 + 100 * S);
    expect(setRoundReps(ended, blockId, NEW, T0 + 101 * S)).toBe(ended);
  });

  it('saved with the sheet open and read again an hour later: paused, same time, old reps', () => {
    const { log, blockId } = tapped([60 * S]);
    const paused = pauseAmrap(log, blockId, T0 + 70 * S);
    const stored = WorkoutLogDoc.parse(JSON.parse(JSON.stringify(paused)));
    expect(clockOf(stored, T0 + 70 * S + 3600 * S)).toMatchObject({ phase: 'paused', passedMs: 70 * S });
    expect(amrapRoundReps(amrapBlockOf(stored))).toEqual(CINDY);
    expect(stored.blocks[0]!.id).toBe(blockId);
  });

  it('tap then Edit: that round has the old reps; Edit then tap: refused', () => {
    const { log, blockId } = tapped([60 * S]);
    const tap = tapRound(log, blockId, T0 + 80 * S);
    const edit = setRoundReps(pauseAmrap(tap, blockId, T0 + 80 * S), blockId, NEW, T0 + 81 * S);
    expect(stateOf(edit).laps.at(-1)).toEqual({ ms: 80 * S, reps: CINDY });
    expect(amrapRoundReps(amrapBlockOf(edit))).toEqual(NEW);
    const editFirst = pauseAmrap(log, blockId, T0 + 80 * S);
    expect(tapRound(editFirst, blockId, T0 + 80 * S)).toBe(editFirst);
  });

  it('reps are 1 to 100, one per exercise; a change to the same reps is refused; all equal to the plan = null', () => {
    const { log, blockId } = tapped([60 * S]);
    expect(setRoundReps(log, blockId, [0, 10, 15], T0 + 70 * S)).toBe(log);
    expect(setRoundReps(log, blockId, [101, 10, 15], T0 + 70 * S)).toBe(log);
    expect(setRoundReps(log, blockId, [2.5, 10, 15], T0 + 70 * S)).toBe(log);
    expect(setRoundReps(log, blockId, [5, 10], T0 + 70 * S)).toBe(log);
    expect(setRoundReps(log, blockId, CINDY, T0 + 70 * S)).toBe(log);
    const own = setRoundReps(log, blockId, NEW, T0 + 70 * S);
    expect(setRoundReps(own, blockId, NEW, T0 + 71 * S)).toBe(own);
    expect(stateOf(setRoundReps(own, blockId, CINDY, T0 + 72 * S)).roundReps).toBeNull();
  });
});

describe('amrap 4: round times', () => {
  it('a pause inside a round is left out', () => {
    const { log, blockId } = tapped([30 * S]);
    let l = pauseAmrap(log, blockId, T0 + 40 * S);
    l = resumeAmrap(l, blockId, T0 + 100 * S);
    l = tapRound(l, blockId, T0 + 120 * S);
    expect(amrapRoundTimes(amrapBlockOf(l))).toEqual([
      { round: 1, seconds: 30 },
      { round: 2, seconds: 30 },
    ]);
  });

  it('14 times add up to the last lap, in whole seconds', () => {
    const taps = every(14, 80_000).map((t, i) => t + i * 357);
    const { log } = tapped(taps);
    const times = amrapRoundTimes(amrapBlockOf(log));
    expect(times.map((t) => t.round)).toEqual(every(14, 1));
    expect(times.reduce((s, t) => s + t.seconds!, 0)).toBe(Math.floor(taps.at(-1)! / 1000));
    expect(times.every((t) => Number.isInteger(t.seconds))).toBe(true);
  });

  it('a plan block, a block not started and one logged in person', () => {
    expect(amrapRoundTimes(amrapBlockOf(amrapLog().log))).toEqual([]);
    const { log, blockId } = amrapLog();
    const inPerson = applyAmrapEnd(log, blockId, drafted(log, [1, 1]), T0);
    expect(amrapRoundTimes(amrapBlockOf(inPerson))).toEqual([
      { round: 1, seconds: null },
      { round: 2, seconds: null },
    ]);
  });
});

describe('amrap 5: reps per round', () => {
  it('8 rounds of 5 + 6 of 3 = 58', () => {
    const { log, blockId } = tapped(every(8, 10 * S));
    const p = setRoundReps(pauseAmrap(log, blockId, T0 + 85 * S), blockId, [3, 10, 15], T0 + 90 * S);
    let l = resumeAmrap(p, blockId, T0 + 95 * S);
    for (const t of every(6, 10 * S, 95 * S)) l = tapRound(l, blockId, T0 + t);
    expect(amrapOf(l).rounds).toBe(14);
    expect(totals(l)).toEqual([58, 140, 210]);
    expect(valid(l)).toBe(true);
  });

  it('two changes in a row before a tap: the last one counts', () => {
    const { log, blockId } = tapped([10 * S]);
    let l = setRoundReps(log, blockId, [3, 10, 15], T0 + 12 * S);
    l = setRoundReps(l, blockId, [4, 9, 15], T0 + 13 * S);
    l = tapRound(l, blockId, T0 + 20 * S);
    expect(stateOf(l).laps.at(-1)!.reps).toEqual([4, 9, 15]);
    expect(totals(l)).toEqual([9, 19, 30]);
  });

  it('a change after 0 rounds, and before the start', () => {
    const { log, blockId } = amrapLog();
    const before = setRoundReps(log, blockId, [3, 10, 15], T0);
    expect(amrapOf(before)).toMatchObject({ rounds: null, state: { startedAt: null, roundReps: [3, 10, 15], laps: [] } });
    expect(valid(before)).toBe(true);
    expect(amrapOf(setRoundReps(before, blockId, CINDY, T0 + S)).state).toBeNull();
    const started = startAmrap(log, blockId, T0);
    const l = tapRound(setRoundReps(started, blockId, [3, 10, 15], T0 + S), blockId, T0 + 5 * S);
    expect(totals(l)).toEqual([3, 10, 15]);
  });

  it('rounds finished before a change never change', () => {
    const { log, blockId } = tapped(every(3, 10 * S));
    const l = setRoundReps(log, blockId, [1, 1, 1], T0 + 35 * S);
    expect(stateOf(l).laps).toEqual(stateOf(log).laps);
    expect(totals(l)).toEqual([15, 30, 45]);
  });

  it('totals stop at 1000 and are right again when a round is taken off', () => {
    const { log, blockId } = amrapLog({ seconds: 7200, reps: [5, 100] });
    const laps: AmrapLap[] = every(10, 2 * S).map((ms) => ({ ms, reps: [5, 100] }));
    let l = withAmrapState(log, { startedAt: T0, runAt: T0, bankedMs: 0, laps, roundReps: null, endedAt: null, savedAt: null }, 10);
    l = tapRound(l, blockId, T0 + 300 * S);
    expect(totals(l)).toEqual([55, 1000]);
    l = endAmrap(l, blockId, T0 + 310 * S);
    const d = drafted(l, [-1]);
    expect(d.totals).toEqual([50, 1000]);
    expect(drafted(l, [-1, -1]).totals).toEqual([45, 900]);
  });
});

describe('amrap 6: the end draft', () => {
  /** 14 rounds: 8 at the plan's reps, then 6 at [3, 10, 15]; ended at full time. */
  function fourteen() {
    const { log, blockId } = tapped(every(8, 60 * S));
    let l = setRoundReps(log, blockId, [3, 10, 15], T0 + 485 * S);
    for (const t of every(6, 60 * S, 480 * S)) l = tapRound(l, blockId, T0 + t);
    return { log: endAmrap(l, blockId, T0 + FULL), blockId };
  }

  it('is offered only when ended or with no clock', () => {
    const { log } = tapped([10 * S]);
    expect(amrapEndDraft(amrapBlockOf(log))).toBeNull();
    expect(amrapEndDraft(amrapLog({ withStraight: true }).log.blocks[0]!)).toBeNull();
    const { log: ended } = fourteen();
    expect(amrapEndDraft(amrapBlockOf(ended))).toEqual({ rounds: 14, laps: stateOf(ended).laps, totals: [58, 140, 210], removed: [] });
  });

  it('14 to 13 takes off that round with its own reps and time; 13 to 14 in the same sheet brings both back', () => {
    const { log } = fourteen();
    const down = drafted(log, [-1]);
    expect(down.rounds).toBe(13);
    expect(down.laps).toHaveLength(13);
    expect(down.totals).toEqual([55, 130, 195]);
    expect(down.removed).toEqual([{ ms: 840 * S, reps: [3, 10, 15] }]);
    const up = drafted(log, [-1, 1]);
    expect(up).toEqual(amrapEndDraft(amrapBlockOf(log)));
  });

  it('after Done a + adds a round with no time and the reps set last; 15 = the reps set last', () => {
    const { log, blockId } = fourteen();
    const done = applyAmrapEnd(log, blockId, drafted(log, [-1]), T0 + FULL + S);
    expect(amrapOf(done).rounds).toBe(13);
    const again = drafted(done, [1]);
    expect(again.laps!.at(-1)).toEqual({ ms: null, reps: [3, 10, 15] });
    const fifteen = drafted(log, [1]);
    expect(fifteen.rounds).toBe(15);
    expect(fifteen.laps!.at(-1)).toEqual({ ms: null, reps: [3, 10, 15] });
    expect(fifteen.totals).toEqual([61, 150, 225]);
    const saved = applyAmrapEnd(log, blockId, fifteen, T0 + FULL + S);
    expect(amrapRoundTimes(amrapBlockOf(saved)).at(-1)).toEqual({ round: 15, seconds: null });
    expect(valid(saved)).toBe(true);
    const plain = tapped([10 * S]);
    const noOwn = endAmrap(plain.log, plain.blockId, T0 + 20 * S);
    expect(drafted(noOwn, [1]).laps!.at(-1)).toEqual({ ms: null, reps: CINDY });
  });

  it('Rounds replaces a hand-corrected total; a corrected total keeps rounds, laps and key', () => {
    const { log, blockId } = fourteen();
    const block = amrapBlockOf(log);
    const d0 = amrapEndDraft(block)!;
    const corrected = draftTotal(d0, 1, 143);
    expect(corrected.totals).toEqual([58, 143, 210]);
    expect(corrected.rounds).toBe(14);
    expect(corrected.laps).toEqual(d0.laps);
    expect(draftRounds(block, draftRounds(block, corrected, -1), 1).totals).toEqual([58, 140, 210]);
    const saved = applyAmrapEnd(log, blockId, corrected, T0 + FULL + S);
    expect(totals(saved)).toEqual([58, 143, 210]);
    expect(amrapOf(saved).rounds).toBe(14);
    expect(stateOf(saved).laps).toEqual(stateOf(log).laps);
    expect(amrapKey(amrapBlockOf(saved))).toBe(amrapKey(amrapBlockOf(log)));
    expect(draftTotal(d0, 1, 1001)).toBe(d0);
    expect(draftTotal(d0, 1, -1)).toBe(d0);
    expect(draftTotal(d0, 3, 5)).toBe(d0);
  });

  it('0 to 500 rounds', () => {
    const { log } = amrapLog();
    const block = amrapBlockOf(log);
    const d0 = amrapEndDraft(block)!;
    expect(draftRounds(block, d0, -1)).toBe(d0);
    const max = { ...d0, rounds: 500 };
    expect(draftRounds(block, max, 1)).toBe(max);
  });

  it('X leaves the log as it was', () => {
    const { log } = fourteen();
    const before = JSON.stringify(log);
    drafted(log, [-1, -1, 1]);
    draftTotal(drafted(log, [1]), 0, 3);
    expect(JSON.stringify(log)).toBe(before);
  });

  it('applying an unchanged draft gives the same object; refused while running', () => {
    const { log, blockId } = fourteen();
    expect(applyAmrapEnd(log, blockId, draftOf(log), T0 + FULL + S)).toBe(log);
    const running = tapped([10 * S]);
    const fake: AmrapEndDraft = { rounds: 0, laps: [], totals: [0, 0, 0], removed: [] };
    expect(applyAmrapEnd(running.log, running.blockId, fake, T0 + 20 * S)).toBe(running.log);
  });

  it('0 rounds and 0 reps clears the ticks and can not be saved; with 3 reps it can', () => {
    const { log, blockId } = tapped([10 * S]);
    const ended = endAmrap(log, blockId, T0 + 30 * S);
    const zero = applyAmrapEnd(ended, blockId, drafted(ended, [-1]), T0 + 31 * S);
    expect(amrapOf(zero).rounds).toBe(0);
    expect(ticked(zero)).toEqual([false, false, false]);
    expect(totals(zero)).toEqual([null, null, null]);
    expect(canSaveAmrap(amrapBlockOf(zero))).toBe(false);
    expect(saveAmrap(zero, blockId, T0 + 40 * S)).toBe(zero);
    const three = applyAmrapEnd(zero, blockId, draftTotal(draftOf(zero), 0, 3), T0 + 35 * S);
    expect(canSaveAmrap(amrapBlockOf(three))).toBe(true);
    expect(ticked(three)).toEqual([true, false, false]);
    const saved = saveAmrap(three, blockId, T0 + 40 * S);
    expect(amrapOf(saved)).toMatchObject({ rounds: 0, state: { savedAt: T0 + 40 * S } });
    expect(saveAmrap(saved, blockId, T0 + 50 * S)).toBe(saved);
    expect(finishLog(saved, iso(T0 + 60 * S)).status).toBe('completed');
    expect(saveAmrap(log, blockId, T0 + 20 * S)).toBe(log);
  });

  it('in person: no laps, totals = rounds x target, no clock', () => {
    const { log, blockId } = amrapLog();
    const block = amrapBlockOf(log);
    const d0 = amrapEndDraft(block)!;
    expect(d0).toEqual({ rounds: 0, laps: null, totals: [0, 0, 0], removed: [] });
    const d8 = Array.from({ length: 8 }).reduce<AmrapEndDraft>((d) => draftRounds(block, d, 1), d0);
    expect(d8).toEqual({ rounds: 8, laps: null, totals: [40, 80, 120], removed: [] });
    const saved = applyAmrapEnd(log, blockId, d8, T0);
    expect(amrapOf(saved)).toMatchObject({ rounds: 8, state: null });
    expect(totals(saved)).toEqual([40, 80, 120]);
    expect(ticked(saved)).toEqual([true, true, true]);
    expect(startAmrap(saved, blockId, T0 + S)).toBe(saved);
    expect(amrapEndDraft(amrapBlockOf(saved))).toEqual(d8);
    expect(valid(saved)).toBe(true);
  });
});

describe('amrap 7: own reps', () => {
  const own = (log: WorkoutLogDocT) => hasOwnReps(amrapBlockOf(log));

  it('in the Edit sheet, a draft counts as own reps only once a number differs from the coach', () => {
    const { log, blockId } = amrapLog();
    const block = amrapBlockOf(log);
    const coach = amrapRoundReps(block);
    expect(hasOwnRepsWith(block, coach)).toBe(false);
    expect(hasOwnRepsWith(block, [coach[0]! - 1, ...coach.slice(1)])).toBe(true);
    // A finished round with other reps already stays own reps, also when the draft is back at the coach's numbers.
    const started = startAmrap(setRoundReps(log, blockId, [coach[0]! - 1, ...coach.slice(1)], T0), blockId, T0);
    const done = tapRound(started, blockId, T0 + 5 * S);
    expect(hasOwnRepsWith(amrapBlockOf(done), coach)).toBe(true);
  });

  it('before the start', () => {
    const { log, blockId } = amrapLog();
    expect(own(log)).toBe(false);
    const l = setRoundReps(log, blockId, [3, 10, 15], T0);
    expect(own(l)).toBe(true);
    expect(amrapKey(amrapBlockOf(l))).toBeNull();
  });

  it('from round 9 on', () => {
    const { log, blockId } = tapped(every(8, 10 * S));
    let l = setRoundReps(log, blockId, [3, 10, 15], T0 + 85 * S);
    l = tapRound(l, blockId, T0 + 90 * S);
    l = endAmrap(l, blockId, T0 + 100 * S);
    expect(own(l)).toBe(true);
    expect(amrapKey(amrapBlockOf(l))).toBeNull();
  });

  it('changed and set back before a tap: compared', () => {
    const { log, blockId } = tapped([10 * S]);
    let l = setRoundReps(log, blockId, [3, 10, 15], T0 + 12 * S);
    l = setRoundReps(l, blockId, CINDY, T0 + 13 * S);
    l = tapRound(l, blockId, T0 + 20 * S);
    expect(own(l)).toBe(false);
  });

  it('changed for a round never finished: own while running, compared once ended', () => {
    const { log, blockId } = tapped([10 * S]);
    const l = setRoundReps(log, blockId, [3, 10, 15], T0 + 12 * S);
    expect(own(l)).toBe(true);
    const ended = endAmrap(l, blockId, T0 + 20 * S);
    expect(own(ended)).toBe(false);
    expect(amrapKey(amrapBlockOf(ended))).toBe(amrapKey(amrapBlockOf(log)));
  });

  it('set back after a round with other reps: still own; that round taken off at the end: compared', () => {
    const { log, blockId } = tapped([10 * S]);
    let l = setRoundReps(log, blockId, [3, 10, 15], T0 + 12 * S);
    l = tapRound(l, blockId, T0 + 20 * S);
    l = setRoundReps(l, blockId, CINDY, T0 + 22 * S);
    l = endAmrap(l, blockId, T0 + 30 * S);
    expect(own(l)).toBe(true);
    const off = applyAmrapEnd(l, blockId, drafted(l, [-1]), T0 + 31 * S);
    expect(own(off)).toBe(false);
    expect(amrapKey(amrapBlockOf(off))).not.toBeNull();
  });

  it('0 rounds with own reps: no key', () => {
    const { log, blockId } = amrapLog();
    let l = startAmrap(setRoundReps(log, blockId, [3, 10, 15], T0), blockId, T0 + S);
    l = endAmrap(l, blockId, T0 + 30 * S);
    expect(own(l)).toBe(true);
    expect(amrapKey(amrapBlockOf(l))).toBeNull();
  });
});

describe('amrap 8: the key', () => {
  const keyOf = (opts = {}) => amrapKey(amrapBlockOf(amrapLog(opts).log));

  it('is the same after a rename, and different for time, reps, order and exercise', () => {
    const base = keyOf();
    expect(base).toEqual(expect.any(String));
    expect(keyOf({ name: 'Mary' })).toBe(base);
    expect(keyOf({ name: null })).toBe(base);
    expect(keyOf({ seconds: 900 })).not.toBe(base);
    expect(keyOf({ reps: [5, 10, 20] })).not.toBe(base);
    expect(keyOf({ lib: [LIB[1]!, LIB[0]!, LIB[2]!] })).not.toBe(base);
    expect(keyOf({ lib: [LIB[0]!, LIB[1]!, LIB[3]!] })).not.toBe(base);
  });

  it('a plan block and its log give the same key; a normal block has none', () => {
    const w = amrapWorkout({ withStraight: true });
    const log = startLogFromWorkout(w, uuid, iso(T0));
    expect(amrapKey(w.blocks[1]!)).toBe(amrapKey(log.blocks[1]!));
    expect(amrapKey(w.blocks[1]!)).not.toBeNull();
    expect(amrapKey(w.blocks[0]!)).toBeNull();
    expect(amrapKey(log.blocks[0]!)).toBeNull();
  });
});

describe('amrap 9: last time and best', () => {
  /** A finished log of Cindy on day `day` with `rounds` (in person), or done with own reps. */
  function finished(day: number, rounds: number, withOwn = false) {
    const start = T0 + day * 86_400 * S;
    const { log, blockId } = amrapLog({}, start);
    let l = log;
    if (withOwn) {
      l = startAmrap(setRoundReps(l, blockId, [3, 10, 15], start), blockId, start);
      for (const t of every(rounds, 10 * S)) l = tapRound(l, blockId, start + t);
      l = endAmrap(l, blockId, start + FULL);
    } else {
      let d = amrapEndDraft(amrapBlockOf(l))!;
      for (let i = 0; i < rounds; i += 1) d = draftRounds(amrapBlockOf(l), d, 1);
      l = applyAmrapEnd(l, blockId, d, start + 60 * S);
    }
    return finishLog(l, iso(start + 30 * 60 * S));
  }
  const KEY = amrapKey(amrapBlockOf(amrapLog().log))!;
  const DAY3 = iso(T0 + 3 * 86_400 * S);

  it('scores of a finished log; none in progress or with own reps', () => {
    const l = finished(1, 12);
    expect(amrapScoresOf(l)).toEqual([{ key: KEY, logId: l.id, at: l.finishedAt, rounds: 12 }]);
    expect(amrapScoresOf(amrapLog().log)).toEqual([]);
    expect(amrapScoresOf(finished(2, 20, true))).toEqual([]);
  });

  it('first time: nothing to compare', () => {
    expect(compareAmrap(KEY, [], 'x', iso(T0), 10)).toEqual({ last: null, best: null, isBest: false });
  });

  it('last and best on different days; isBest only when it beats them', () => {
    const scores: AmrapScore[] = [...amrapScoresOf(finished(2, 10)), ...amrapScoresOf(finished(1, 12))];
    const r = compareAmrap(KEY, scores, 'me', DAY3, 11);
    expect(r.last!.rounds).toBe(10);
    expect(r.best!.rounds).toBe(12);
    expect(r.isBest).toBe(false);
    expect(compareAmrap(KEY, scores, 'me', DAY3, 12).isBest).toBe(false);
    expect(compareAmrap(KEY, scores, 'me', DAY3, 13).isBest).toBe(true);
    expect(compareAmrap(KEY, scores, 'me', DAY3, null).isBest).toBe(false);
  });

  it('a tie goes to the earlier date', () => {
    const d1 = amrapScoresOf(finished(1, 12));
    const d2 = amrapScoresOf(finished(2, 12));
    const r = compareAmrap(KEY, [...d2, ...d1], 'me', DAY3, 9);
    expect(r.best!.logId).toBe(d1[0]!.logId);
    expect(r.last!.logId).toBe(d2[0]!.logId);
  });

  it('its own log, later logs and other keys are left out', () => {
    const d1 = amrapScoresOf(finished(1, 12));
    const self = amrapScoresOf(finished(3, 15));
    const later = amrapScoresOf(finished(5, 30));
    const other = [{ ...d1[0]!, key: 'other', rounds: 99 }];
    const r = compareAmrap(KEY, [...d1, ...self, ...later, ...other], self[0]!.logId, self[0]!.at, 15);
    expect(r).toEqual({ last: d1[0], best: d1[0], isBest: true });
  });

  it('an own-reps score is never used; a null key compares to nothing', () => {
    expect(compareAmrap(KEY, amrapScoresOf(finished(1, 20, true)), 'me', DAY3, 5)).toEqual({ last: null, best: null, isBest: false });
    expect(compareAmrap(null, amrapScoresOf(finished(1, 12)), 'me', DAY3, 5)).toEqual({ last: null, best: null, isBest: false });
  });
});

describe('amrap 11: documents', () => {
  it('every existing fixture parses and saves the same, with no amrap key', () => {
    for (const w of [fixtureWorkout(), fixtureSectionedWorkout()]) {
      const again = WorkoutDoc.parse(JSON.parse(JSON.stringify(w)));
      expect(again).toEqual(w);
      expect(w.blocks.some((b) => 'amrap' in b)).toBe(false);
      const log = startLogFromWorkout(w, uuid, iso(T0));
      expect(log.blocks.some((b) => 'amrap' in b)).toBe(false);
      expect(WorkoutLogDoc.parse(JSON.parse(JSON.stringify(log)))).toEqual(log);
    }
  });

  it('a plan AMRAP is refused as a pick-one group, past 8 exercises, without exactly one set, with substitutes or without reps per round', () => {
    type RawBlock = Record<string, unknown> & { exercises: Array<Record<string, unknown> & { sets: Array<Record<string, unknown>> }> };
    const raw = JSON.parse(JSON.stringify(amrapWorkout())) as { blocks: RawBlock[] };
    const ok = (fn: (b: RawBlock) => void) => {
      const copy = JSON.parse(JSON.stringify(raw)) as typeof raw;
      fn(copy.blocks[0]!);
      return WorkoutDoc.safeParse(copy).success;
    };
    expect(ok(() => undefined)).toBe(true);
    expect(ok((b) => (b.kind = 'choice'))).toBe(false);
    expect(ok((b) => void b.exercises[0]!.sets.push({ ...b.exercises[0]!.sets[0]!, id: '00000000-0000-4000-8000-b00000000001' }))).toBe(false);
    expect(
      ok((b) => (b.exercises[0]!.substitutes = [{ id: '00000000-0000-4000-8000-b00000000002', exerciseId: LIB[3], exerciseName: 'Burpee', trackingType: 'reps', note: null, sets: b.exercises[0]!.sets }])),
    ).toBe(false);
    expect(ok((b) => (b.amrap = { seconds: 59, name: null }))).toBe(false);
    expect(ok((b) => (b.amrap = { seconds: 7201, name: null }))).toBe(false);
    expect(ok((b) => Object.assign(b.exercises[0]!.sets[0]!, { targetRepsMin: null, targetRepsMax: null }))).toBe(false);
    expect(ok((b) => Object.assign(b.exercises[0]!.sets[0]!, { targetRepsMin: 101, targetRepsMax: 101 }))).toBe(false);
    expect(ok((b) => (b.exercises[0]!.sets[0]!.targetRepsMax = 8))).toBe(false);
    const eight = amrapWorkout({ reps: [1, 2, 3, 4] });
    const many = (n: number) => {
      const copy = JSON.parse(JSON.stringify(eight)) as { blocks: RawBlock[] };
      const ex = copy.blocks[0]!.exercises;
      copy.blocks[0]!.exercises = Array.from({ length: n }, (_, i) => ({ ...ex[i % 4]!, id: `00000000-0000-4000-8000-c000000000${String(i).padStart(2, '0')}` }));
      return WorkoutDoc.safeParse(copy).success;
    };
    expect(many(8)).toBe(true);
    expect(many(9)).toBe(false);
  });

  it('bad clock states are refused', () => {
    const { log } = amrapLog();
    const base: AmrapState = { startedAt: T0, runAt: null, bankedMs: 30 * S, laps: [], roundReps: null, endedAt: T0 + 30 * S, savedAt: null };
    const lap = (ms: number | null, reps = CINDY): AmrapLap => ({ ms, reps });
    const check = (state: AmrapState, rounds: number | null) => valid(withAmrapState(log, state, rounds));
    expect(check({ ...base, laps: [lap(10 * S), lap(20 * S)] }, 2)).toBe(true);
    expect(check({ ...base, laps: [lap(10 * S), lap(20 * S), lap(null)] }, 3)).toBe(true);
    expect(check({ ...base, laps: [lap(10 * S), lap(20 * S)] }, 3)).toBe(false);
    expect(check({ ...base, laps: [lap(20 * S), lap(10 * S)] }, 2)).toBe(false);
    expect(check({ ...base, laps: [lap(10 * S), lap(10 * S)] }, 2)).toBe(false);
    expect(check({ ...base, laps: [lap(null), lap(10 * S)] }, 2)).toBe(false);
    expect(check({ ...base, laps: [lap(FULL + 1)] }, 1)).toBe(false);
    expect(check({ ...base, laps: [lap(10 * S, [5, 10])] }, 1)).toBe(false);
    expect(check({ ...base, laps: [lap(10 * S, [5, 10, 101])] }, 1)).toBe(false);
    expect(check({ ...base, roundReps: [5, 10] }, 0)).toBe(false);
    expect(check({ ...base, bankedMs: FULL + 1 }, 0)).toBe(false);
    expect(check({ ...base, startedAt: null, runAt: null, bankedMs: 0, endedAt: null, roundReps: [3, 10, 15] }, null)).toBe(true);
    expect(check({ ...base, laps: [lap(10 * S)] }, null)).toBe(false);
    const tooMany: AmrapState = { ...base, laps: every(501, 2 * S).map((ms) => lap(ms)) };
    expect(valid(withAmrapState(amrapLog({ seconds: 7200 }).log, tooMany, 501))).toBe(false);
  });

  it('the largest state (500 rounds of 8 exercises) is under 40 KB of text', () => {
    const { log } = amrapLog({ seconds: 7200, reps: [100, 100, 100, 100] });
    const eight = { ...log, blocks: log.blocks.map((b) => ({ ...b, kind: 'superset' as const, exercises: [...b.exercises, ...b.exercises].map((e, i) => ({ ...e, id: `00000000-0000-4000-8000-d000000000${String(i).padStart(2, '0')}` })) })) };
    const state: AmrapState = {
      startedAt: 1_798_000_000_000,
      runAt: null,
      bankedMs: 7_200_000,
      laps: every(500, 14_399).map((ms) => ({ ms, reps: Array(8).fill(100) as number[] })),
      roundReps: Array(8).fill(100) as number[],
      endedAt: 1_798_007_200_000,
      savedAt: 1_798_007_210_000,
    };
    const big = withAmrapState(eight, state, 500);
    expect(valid(big)).toBe(true);
    expect(JSON.stringify(state).length).toBeLessThan(40 * 1024);
  });

  it('a stored AMRAP log round-trips through the schema', () => {
    const { log, blockId } = tapped(every(3, 30 * S));
    const done = finishLog(saveAmrap(endAmrap(log, blockId, T0 + 100 * S), blockId, T0 + 110 * S), iso(T0 + 120 * S));
    expect(WorkoutLogDoc.parse(JSON.parse(JSON.stringify(done)))).toEqual(done);
  });

  it('read by the old schema, an AMRAP with different reps per round is a valid superset with the right totals', () => {
    const { log, blockId } = tapped(every(8, 60 * S));
    let l = setRoundReps(log, blockId, [3, 10, 15], T0 + 485 * S);
    for (const t of every(6, 60 * S, 480 * S)) l = tapRound(l, blockId, T0 + t);
    const done = finishLog(endAmrap(l, blockId, T0 + FULL), iso(T0 + FULL + 60 * S));
    // zod drops keys a schema doesn't know: an old build reads the block exactly as this one does without `amrap`.
    const old = JSON.parse(JSON.stringify(done)) as { blocks: Array<Record<string, unknown>> };
    for (const b of old.blocks) delete b.amrap;
    const parsed = WorkoutLogDoc.parse(old);
    const block = parsed.blocks[0]!;
    expect('amrap' in block).toBe(false);
    expect(block.kind).toBe('superset');
    expect(parsed.status).toBe('completed');
    expect(block.exercises.map((e) => e.sets.length)).toEqual([1, 1, 1]);
    expect(block.exercises.map((e) => e.sets[0]!.actualReps)).toEqual([58, 140, 210]);
    expect(block.exercises.every((e) => e.sets[0]!.completedAt !== null && e.sets[0]!.actualWeightKg === null)).toBe(true);
  });
});
