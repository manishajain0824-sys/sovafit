import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUTO_FINISH_IDLE_MS, WorkoutDoc, WorkoutLogDoc, addLogExercise, completeSet, discardLog, logSetCount, parseClock, parseIncline, parseLevel } from '@caltracker/shared';
import {
  coachBannerHeading,
  idleMinutes,
  needsServerCopy,
  parseLoggerState,
  formatCommentTime,
  finishedFrom,
  keepDiscarded,
  doneCardLog,
  keepEnded,
  phoneCopy,
  watchServerCopy,
  notesAfterReplace,
  notesAfterRead,
  notesOffPhone,
  notesWith,
  tidyNotes,
  FINISHED_KEPT,
  goneNote,
  unavailableNote,
  logChange,
  rejectedNote,
  reopenFrom,
  summaryLines,
  summaryHeadline,
  effortLine,
  unfinishedLines,
  changesHeading,
  foregroundCheck,
  offerAfterStart,
  offerOpen,
  setAsideOffer,
  setAsideText,
  setAsideTooLateNote,
  formatTimeOfDay,
  stuckNote,
  bannerAfterSettled,
  bannerAfterReopen,
  parseActualInput,
  ambiguousComma,
  startOrResume,
  UnstartableWorkoutError,
  startFailure,
  unstartableNote,
  within,
  workoutStatuses,
  todayReloadAfterSync,
} from './active-log-logic';
import { sampleLog } from './log-fixtures';

let n = 100;
const makeId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const plan: WorkoutDoc = WorkoutDoc.parse({
  id: '00000000-0000-4000-8000-000000000900',
  name: 'Lower B',
  notes: null,
  blocks: [
    {
      id: makeId(),
      kind: 'straight',
      exercises: [
        {
          id: makeId(),
          exerciseId: makeId(),
          exerciseName: 'Barbell Squat',
          trackingType: 'weight_reps',
          note: null,
          sets: [
            {
              id: makeId(),
              setType: 'normal',
              targetRepsMin: 8,
              targetRepsMax: 8,
              targetWeightKg: 60,
              targetDurationS: null,
              targetDistanceM: null,
              toFailure: false,
              restSeconds: 90,
              note: null,
            },
          ],
        },
      ],
    },
  ],
});

const NOW = '2026-11-05T12:00:00.000Z';

describe('startOrResume', () => {
  it('returns the existing log when one is in progress, even for another workout', () => {
    const existing = sampleLog({ status: 'in_progress' });
    expect(startOrResume(existing, plan, makeId, NOW)).toBe(existing);
  });

  it('starts a new log from the plan when nothing is in progress, at revision 1 so it gets uploaded', () => {
    for (const existing of [null, sampleLog({ status: 'discarded' })]) {
      const log = startOrResume(existing, plan, makeId, NOW);
      expect(log).not.toBe(existing);
      expect(log.workoutId).toBe(plan.id);
      expect(log.name).toBe('Lower B');
      expect(log.status).toBe('in_progress');
      expect(log.startedAt).toBe(NOW);
      expect(log.revision).toBe(1);
      expect(WorkoutLogDoc.safeParse(log).success).toBe(true);
    }
  });

  it('refuses a new log from a plan with a zero-set exercise, naming it, and starts nothing', () => {
    const bad = structuredClone(plan);
    bad.blocks[0].exercises[0].sets = [];
    let err: unknown;
    try {
      startOrResume(null, bad, makeId, NOW);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(UnstartableWorkoutError);
    expect((err as UnstartableWorkoutError).exerciseName).toBe('Barbell Squat');
    expect((err as UnstartableWorkoutError).message).toBe(
      'Lower B can’t be started: Barbell Squat has no sets. Ask your coach to update it.',
    );
  });

  it('refuses with a generic message when the plan fails for another reason', () => {
    const bad = structuredClone(plan);
    bad.blocks[0].exercises[0].sets = Array.from({ length: 40 }, () => plan.blocks[0].exercises[0].sets[0]);
    expect(() => startOrResume(null, bad, makeId, NOW)).toThrow(UnstartableWorkoutError);
    expect(unstartableNote('Lower B', null)).toBe('Lower B can’t be started. Ask your coach to update it.');
  });

  it('never blocks resuming a log already in progress, even when its plan is bad', () => {
    const bad = structuredClone(plan);
    bad.blocks[0].exercises[0].sets = [];
    const existing = sampleLog({ status: 'in_progress' });
    expect(startOrResume(existing, bad, makeId, NOW)).toBe(existing);
  });

  it('starts an unplanned log from a name', () => {
    const log = startOrResume(null, 'Run', makeId, NOW);
    expect(log).toMatchObject({ name: 'Run', workoutId: null, blocks: [], revision: 1, status: 'in_progress' });
    const existing = sampleLog();
    expect(startOrResume(existing, 'Run', makeId, NOW)).toBe(existing);
  });
});

describe('foregroundCheck', () => {
  // The last tick at 10:40 local time, whatever zone the tests run in.
  const lastTick = new Date(2026, 10, 5, 10, 40).toISOString();
  const log = () => {
    const l = sampleLog({ name: 'Upper A', lastActivityAt: lastTick });
    l.blocks[0].exercises[0].sets[0].completedAt = lastTick;
    return l;
  };

  it('finishes a log idle for 3 h and words the note with the last tick time', () => {
    const result = foregroundCheck(log(), Date.parse(lastTick) + AUTO_FINISH_IDLE_MS);
    expect(result).not.toBeNull();
    expect(result!.log.status).toBe('completed');
    expect(result!.log.autoFinished).toBe(true);
    expect(result!.log.finishedAt).toBe(lastTick);
    expect(result!.banner).toBe('We finished Upper A for you at 10:40 AM.');
  });

  it('is null before 3 h, and for a log that is not in progress', () => {
    expect(foregroundCheck(log(), Date.parse(lastTick) + AUTO_FINISH_IDLE_MS - 1)).toBeNull();
    expect(foregroundCheck({ ...log(), status: 'completed', finishedAt: lastTick }, Date.parse(lastTick) + 10 * AUTO_FINISH_IDLE_MS)).toBeNull();
  });

  it('discards an idle log with nothing typed or ticked, with no note', () => {
    const empty = sampleLog({ lastActivityAt: lastTick });
    Object.assign(empty.blocks[0].exercises[0].sets[0], { completedAt: null, actualReps: null, actualWeightKg: null });
    const result = foregroundCheck(empty, Date.parse(lastTick) + AUTO_FINISH_IDLE_MS);
    expect(result!.log.status).toBe('discarded');
    expect(result!.banner).toBeNull();
    expect(setAsideOffer(result!.log)).toBeNull();
  });

  // Audit R1 (19 Dec 2026): numbers typed but nothing ticked are set aside, never silently lost.
  it('sets aside an idle log with typed, unticked sets, keeping its numbers, and makes an offer to reopen', () => {
    const typed = sampleLog({ name: 'Upper A', lastActivityAt: lastTick });
    typed.blocks[0].exercises[0].sets[0].completedAt = null; // 8 × 60 kg typed, not ticked
    const now = Date.parse(lastTick) + AUTO_FINISH_IDLE_MS;
    const result = foregroundCheck(typed, now)!;
    expect(result.log.status).toBe('discarded');
    expect(result.log.blocks[0].exercises[0].sets[0].actualReps).toBe(8);
    expect(result.banner).toBeNull(); // the lasting card says it instead
    const offer = setAsideOffer(result.log)!;
    expect(offer).toEqual({ logId: typed.id, workoutId: typed.workoutId, name: 'Upper A', setAsideAt: new Date(now).toISOString() });
    expect(offerOpen(offer, now)).toBe(true);
    expect(setAsideText(offer, now)).toBe(
      'We set Upper A aside after 3 hours because no sets were ticked. Your numbers are kept: reopen it in the next 24 hours to finish it.',
    );
    expect(setAsideText(offer, now + 23.5 * 60 * 60 * 1000)).toContain('in the next 1 hour');
    // The phone clock behind the set-aside time (clock skew): never more than the 24 h window.
    expect(setAsideText(offer, now - 5 * 60 * 60 * 1000)).toContain('in the next 24 hours');
    expect(offerOpen(offer, now + 24 * 60 * 60 * 1000 - 1)).toBe(true);
    expect(offerOpen(offer, now + 24 * 60 * 60 * 1000)).toBe(false);
  });

  it('makes no offer for a finished workout, a discard the client chose, or one with nothing typed', () => {
    const finished = foregroundCheck(log(), Date.parse(lastTick) + AUTO_FINISH_IDLE_MS)!;
    expect(setAsideOffer(finished.log)).toBeNull();
    const typed = sampleLog({ status: 'discarded', autoFinished: false });
    expect(setAsideOffer(typed)).toBeNull();
    const empty = sampleLog({ status: 'discarded', autoFinished: true });
    Object.assign(empty.blocks[0].exercises[0].sets[0], { completedAt: null, actualReps: null, actualWeightKg: null });
    expect(setAsideOffer(empty)).toBeNull();
  });

  it('makes no offer when a reopened set-aside workout is then discarded by hand (phone check D1b)', () => {
    // Reopened via the server: in progress, typed and unticked, still carrying the stored auto_finished = true.
    const reopened = sampleLog({ status: 'in_progress', autoFinished: true, lastActivityAt: lastTick });
    reopened.blocks[0].exercises[0].sets[0].completedAt = null;
    expect(setAsideOffer(discardLog(reopened, NOW))).toBeNull();
  });

  it('setAsideTooLateNote is honest that it can no longer be reopened', () => {
    expect(setAsideTooLateNote('Upper A')).toBe(
      'We set Upper A aside because no sets were ticked for 3 hours. That was over a day ago, so it can no longer be reopened.',
    );
  });
});

// Audit R1 review: reopening the set-aside copy after redoing the same workout would count it twice.
describe('offerAfterStart', () => {
  const offer = { logId: 'old', workoutId: 'w1', name: 'Upper A', setAsideAt: '2026-11-05T12:00:00.000Z' };
  it('ends the offer when the same workout (or another unplanned one) starts, keeps it for a different one', () => {
    expect(offerAfterStart(offer, sampleLog({ id: 'new', workoutId: 'w1' }))).toBeNull();
    expect(offerAfterStart(offer, sampleLog({ id: 'new', workoutId: 'w2' }))).toBe(offer);
    expect(offerAfterStart({ ...offer, workoutId: null }, sampleLog({ id: 'new', workoutId: null }))).toBeNull();
    expect(offerAfterStart(offer, sampleLog({ id: 'old', workoutId: 'w1' }))).toBe(offer); // the reopen itself
    expect(offerAfterStart(null, sampleLog())).toBeNull();
  });
});

describe('bannerAfterReopen ("Add missed sets" takes away "We finished … for you" for that workout only)', () => {
  const at = new Date(2026, 10, 5, 19, 44).toISOString();
  const finished = (name: string) => ({ ...sampleLog({ name }), status: 'completed' as const, autoFinished: true, finishedAt: at });
  const note = 'We finished Upper A for you at 7:44 PM.';

  it('the note of the workout being reopened goes: the person is finishing it themselves now', () => {
    expect(bannerAfterReopen(note, finished('Upper A'))).toBeNull();
  });
  it('the note of another workout stays, and so does any other note', () => {
    expect(bannerAfterReopen('We finished Lower B for you at 7:44 PM.', finished('Upper A'))).toBe('We finished Lower B for you at 7:44 PM.');
    expect(bannerAfterReopen(stuckNote('Upper A', 'refused'), finished('Upper A'))).toBe(stuckNote('Upper A', 'refused'));
    expect(bannerAfterReopen(null, finished('Upper A'))).toBeNull();
  });
  it('a workout that was not finished automatically has no such note to take away', () => {
    expect(bannerAfterReopen(note, { ...finished('Upper A'), autoFinished: false })).toBe(note);
  });
  it('"Add missed sets" uses it with the workout as it was before it was opened again', () => {
    const source = readFileSync(join(__dirname, 'use-active-log.tsx'), 'utf8');
    expect(source).toMatch(/was\.log = l;\s*return reopenLog\(l, nowIso\(\)\);/);
    expect(source).toMatch(/if \(before\) setBanner\(\(b\) => bannerAfterReopen\(b, before\)\);/);
  });
});

describe('bannerAfterSettled (the stuck note goes once its workout saved or was discarded)', () => {
  const text = stuckNote('Upper A', 'refused');
  const shown = { logId: 'log-1', text };
  it('takes the note away for its own workout', () => {
    expect(bannerAfterSettled(text, shown, 'log-1')).toBeNull();
  });
  it('keeps it for another workout, and keeps any other note that replaced it', () => {
    expect(bannerAfterSettled(text, shown, 'log-2')).toBe(text);
    expect(bannerAfterSettled('Some other note', shown, 'log-1')).toBe('Some other note');
    expect(bannerAfterSettled('Some other note', null, 'log-1')).toBe('Some other note');
    expect(bannerAfterSettled(null, shown, 'log-1')).toBeNull();
  });
  it('the workout screen uses it when the save went through and when the workout is discarded', () => {
    const source = readFileSync(join(__dirname, 'use-active-log.tsx'), 'utf8');
    expect(source).toMatch(/onUnstuck: \(id\) => \{\s*if \(mine\(\)\) unstick\(id\);/);
    expect(source).toMatch(/if \(status === 'discarded'\) unstick\(s\.log\.id\);/);
    expect(source).toContain('stuckShown.current = { logId: doc.id, text };');
  });
});

describe('stuckNote', () => {
  it('says the log is kept and still tried, and names the other device for busy', () => {
    expect(stuckNote('Upper A', 'refused')).toBe(
      'Upper A hasn’t saved yet. It’s kept on this phone and we’ll keep trying. Your other workouts still save.',
    );
    expect(stuckNote('Upper A', 'busy')).toContain('another workout is open on another device');
  });
});

describe('formatTimeOfDay', () => {
  it('reads as a 12-hour clock in the phone zone', () => {
    expect(formatTimeOfDay(new Date(2026, 10, 5, 0, 5).toISOString())).toBe('12:05 AM');
    expect(formatTimeOfDay(new Date(2026, 10, 5, 12, 0).toISOString())).toBe('12:00 PM');
    expect(formatTimeOfDay(new Date(2026, 10, 5, 23, 59).toISOString())).toBe('11:59 PM');
  });
});

describe('parseActualInput', () => {
  it('reads whole reps, decimal weights and blanks', () => {
    expect(parseActualInput('8', 'reps')).toBe(8);
    expect(parseActualInput(' ', 'reps')).toBeNull();
    expect(parseActualInput('8.5', 'reps')).toBeUndefined();
    expect(parseActualInput('1001', 'reps')).toBeUndefined();
    expect(parseActualInput('135', 'weight')).toBe(135);
    expect(parseActualInput('61,25', 'weight')).toBe(61.25);
    expect(parseActualInput('-1', 'weight')).toBeUndefined();
    expect(parseActualInput('abc', 'weight')).toBeUndefined();
    expect(parseActualInput('1:30', 'duration')).toBe(90);
    expect(parseActualInput('1:75', 'duration')).toBeUndefined();
    // Digits without a colon read like a microwave timer: 130 is 1:30, 190 is refused.
    expect(parseActualInput('130', 'duration')).toBe(90);
    expect(parseActualInput('190', 'duration')).toBeUndefined();
    expect(parseActualInput('5.2', 'distance')).toBe(5.2);
  });

  it("reads a set box's comma as the decimal mark, refuses the ambiguous 1,250 shape, and refuses iPad-only characters", () => {
    // [typed, weight, distance, incline, reps, level]; undefined = refused, nothing saved.
    const cases: [string, ...(number | undefined)[]][] = [
      ['1,250', undefined, undefined, undefined, undefined, undefined],
      ['2,000', undefined, undefined, undefined, undefined, undefined],
      ['1,000', undefined, undefined, undefined, undefined, undefined],
      ['80,5', 80.5, 80.5, undefined, undefined, undefined], // incline over 40
      ['1,25', 1.25, 1.25, 1.3, undefined, undefined], // incline keeps one decimal
      ['1.25', 1.25, 1.25, 1.3, undefined, undefined],
      ['1250', 1250, undefined, undefined, undefined, undefined], // distance over 1000, reps over 1000, level over 100
      ['1,200.5', undefined, undefined, undefined, undefined, undefined],
      ['1.200,5', undefined, undefined, undefined, undefined, undefined],
      [' 80 ', 80, 80, undefined, 80, 80],
      ['-5', undefined, undefined, undefined, undefined, undefined],
      ['8e1', undefined, undefined, undefined, undefined, undefined],
      ['abc', undefined, undefined, undefined, undefined, undefined],
      ['8 kg', undefined, undefined, undefined, undefined, undefined],
      ['+5', undefined, undefined, undefined, undefined, undefined],
      ['8,', 8, 8, 8, 8, undefined], // a trailing comma reads like a trailing point, as before
    ];
    const fields = ['weight', 'distance', 'incline', 'reps', 'level'] as const;
    for (const [typed, ...want] of cases) {
      fields.forEach((f, k) => expect(parseActualInput(typed, f), `${f} "${typed}"`).toBe(want[k]));
    }
    // Duration is unchanged (its box keeps digits only, clockTyping).
    expect(parseActualInput('1:30', 'duration')).toBe(90);
    expect(parseActualInput('130', 'duration')).toBe(90);
  });

  it('is the same as before this change for every input but the ambiguous 1,250 shape', () => {
    // parseActualInput as it was on main before the iPad keyboard change, copied whole.
    const original = (text: string, field: 'weight' | 'distance' | 'incline' | 'reps' | 'level' | 'duration') => {
      const t = text.trim().replace(',', '.');
      if (t === '') return null;
      if (field === 'duration') {
        const s = parseClock(t);
        return s === null || Number.isNaN(s) || s > 86400 ? undefined : s;
      }
      if (field === 'incline') {
        const p = parseIncline(t);
        return p === null || Number.isNaN(p) ? undefined : p;
      }
      if (field === 'level') {
        const l = parseLevel(t);
        return l === null || Number.isNaN(l) ? undefined : l;
      }
      if (!/^\d+(\.\d*)?$|^\.\d+$/.test(t)) return undefined;
      const v = Number(t);
      if (field === 'reps') return Number.isInteger(v) && v <= 1000 ? v : undefined;
      return v <= (field === 'weight' ? 2000 : 1000) ? v : undefined;
    };
    const inputs = ['', ' ', '0', '8', ' 80 ', '80,5', '80.5', '1,25', '1.25', ',5', '.5', '8,', '8.', '1250', '2000', '2001',
      '1,250', '2,000', '1,000', '0,250', '12,345', '1,2500', '1,200.5', '1.200,5', '1,2,3', '-5', '+5', '8e1', '5e2', 'abc',
      '8 kg', '2,5', '40', '40,1', '100', '101', '1:30', '130', '190', '1,30', '12:00:00'];
    const fields = ['weight', 'distance', 'incline', 'reps', 'level', 'duration'] as const;
    for (const t of inputs) {
      for (const f of fields) {
        const now = parseActualInput(t, f);
        if (ambiguousComma(t)) expect(now, `${f} "${t}"`).toBeUndefined();
        else expect(now, `${f} "${t}"`).toBe(original(t, f));
      }
    }
  });
});

describe('ambiguousComma', () => {
  it('names both readings of a comma before exactly three digits, and nothing else', () => {
    expect(ambiguousComma('1,250')).toEqual({ whole: '1250', decimal: '1.25' });
    expect(ambiguousComma('2,000')).toEqual({ whole: '2000', decimal: '2' });
    expect(ambiguousComma(' 0,250 ')).toEqual({ whole: '250', decimal: '0.25' });
    for (const t of ['1,25', '1,2500', '1.250', '1250', '1,200.5', '-1,250']) expect(ambiguousComma(t), t).toBeNull();
  });
});

describe('keepDiscarded (Release, 24 Dec: Resume stayed on Workouts after Discard)', () => {
  const doc = (id: string, status: WorkoutLogDoc['status']) => ({ id, status, workoutId: 'w1' }) as WorkoutLogDoc;
  const gone = doc('l1', 'discarded');
  it('keeps the discarded workout after its upload cleared the phone, until that same log is something else', () => {
    expect(keepDiscarded(null, gone)).toBe(gone);
    expect(keepDiscarded(gone, null)).toBe(gone);
    expect(keepDiscarded(gone, doc('l2', 'in_progress'))).toBe(gone);
    expect(keepDiscarded(gone, doc('l1', 'completed'))).toBeNull();
    expect(keepDiscarded(null, doc('l1', 'in_progress'))).toBeNull();
  });
  it('a list read before the discard offers no Resume; another finished log of that workout stays Done', () => {
    const row = { id: 'l1', workoutId: 'w1', status: 'in_progress' as const, startedAt: '2026-12-24T09:00:00.000Z', finishedAt: null, lastActivityAt: '2026-12-24T09:05:00.000Z' };
    expect(workoutStatuses([row], null).w1?.kind).toBe('in_progress');
    expect(workoutStatuses([row], null, [], [gone])).toEqual({});
    // Also with another workout started meanwhile.
    expect(workoutStatuses([row], sampleLog({ id: 'l9', workoutId: 'w2' }), [], [gone]).w1).toBeUndefined();
    expect(workoutStatuses([{ ...row, id: 'l0', status: 'completed', finishedAt: '2026-12-24T08:00:00.000Z' }], null, [], [gone]).w1).toMatchObject({ kind: 'done', logId: 'l0' });
  });
  it('the screens that offer Resume know the discarded one', () => {
    const src = (p: string) => readFileSync(join(__dirname, p), 'utf8');
    for (const f of ['../app/(app)/(tabs)/workouts.tsx', '../app/(app)/(tabs)/today.tsx', '../app/(app)/plan/[id].tsx']) expect(src(f), f).toMatch(/listPending/);
    expect(src('use-workout-swap.ts')).toContain('listPending: pending');
    expect(src('use-active-log.tsx')).toContain('discardedLog ? [discardedLog, ...pending] : pending');
  });
});

describe('workoutStatuses', () => {
  const W1 = '00000000-0000-4000-8000-000000000901';
  const W2 = '00000000-0000-4000-8000-000000000902';
  const server = [
    {
      id: 'log-1',
      workoutId: W1,
      status: 'completed' as const,
      startedAt: '2026-11-05T09:00:00.000Z',
      finishedAt: '2026-11-05T09:52:00.000Z',
      lastActivityAt: '2026-11-05T09:52:00.000Z',
    },
  ];

  it('marks finished workouts done with their duration', () => {
    expect(workoutStatuses(server, null)).toEqual({ [W1]: { kind: 'done', logId: 'log-1', durationS: 52 * 60 } });
  });

  it('lets the phone copy win: in progress, finished but not uploaded, or discarded', () => {
    const inProgress = sampleLog({ id: 'local', workoutId: W2 });
    expect(workoutStatuses(server, inProgress)[W2]).toEqual({ kind: 'in_progress', logId: 'local' });

    const finished = sampleLog({ workoutId: W2, status: 'completed', finishedAt: '2026-11-05T09:40:00.000Z' });
    expect(workoutStatuses([], finished)[W2]).toMatchObject({ kind: 'done', durationS: 40 * 60 });

    const discarded = sampleLog({ workoutId: W1, status: 'discarded' });
    expect(workoutStatuses(server, discarded)[W1]).toBeUndefined();
  });
});

// The "Start workout" dip (27 Dec 2026): a workout finished with no signal, the app started again before the
// upload. The Done ✓ note lived only in memory, so once the upload cleared the phone's copy, Today offered Start for
// a workout already done, and a tap there began a second log of it. The notes are stored now (log-store .finished);
// finished-notes.test.ts runs each case against a real store and the real sync, across a restart.
describe('the Done ✓ notes of workouts finished on this phone', () => {
  const ME = 'user-1';
  const W = '00000000-0000-4000-8000-000000000903';
  const done = sampleLog({ workoutId: W, status: 'completed', finishedAt: '2026-11-05T09:40:00.000Z' });
  const note = finishedFrom(done, ME)!;
  const stale = [] as const; // the server's list as Today last read it: without this log

  it('never offers Start again: on the phone, after the upload cleared it, and once the server lists it', () => {
    // 1. After the restart, still on the phone.
    expect(workoutStatuses(stale, done, [note])[W]).toMatchObject({ kind: 'done', logId: done.id });
    // 2. The upload has cleared the phone's copy and Today's list is still the old one: the moment of the dip.
    expect(workoutStatuses(stale, null, [note])[W]).toEqual({ kind: 'done', logId: done.id, durationS: 40 * 60 });
    // Without the note this was undefined, which Today draws as "Start workout".
    expect(workoutStatuses(stale, null, [])[W]).toBeUndefined();
    // 3. Today's list has caught up: the note stays, and list and note name the same one log.
    const listed = [{ id: done.id, workoutId: W, status: 'completed' as const, startedAt: done.startedAt, finishedAt: done.finishedAt, lastActivityAt: done.lastActivityAt }];
    expect(notesAfterRead([note], { kind: 'planned', asked: [done.id], covered: [W], listed })).toEqual([note]);
    expect(workoutStatuses(listed, null, [note])[W]).toMatchObject({ kind: 'done', logId: done.id });
  });

  it('is the same single log in every step, so one workout, one sticker', () => {
    const ids = [workoutStatuses(stale, done, [note])[W], workoutStatuses(stale, null, [note])[W]].map((s) => (s?.kind === 'done' ? s.logId : null));
    expect(new Set(ids)).toEqual(new Set([done.id]));
  });

  it('only a note whose log has left the phone can be ended by a read', () => {
    const other = { ...note, logId: 'other', workoutId: 'w-other' };
    expect(notesOffPhone([note, other], [done])).toEqual(['other']);
    expect(notesOffPhone([note, other], [])).toEqual([done.id, 'other']);
    expect(notesOffPhone([], [done])).toEqual([]);
  });

  it('a read ends a note only when it began after the log left the phone, covers the workout, and lacks the log as completed', () => {
    const read = { kind: 'planned' as const, asked: [done.id], covered: [W], listed: [] as { id: string; status: string }[] };
    // Missing (discarded or deleted somewhere else) or listed but not completed (reopened somewhere else): ended.
    expect(notesAfterRead([note], read)).toEqual([]);
    expect(notesAfterRead([note], { ...read, listed: [{ id: done.id, status: 'in_progress' }] })).toEqual([]);
    // Listed as completed: kept.
    expect(notesAfterRead([note], { ...read, listed: [{ id: done.id, status: 'completed' }] })).toEqual([note]);
    // The read began while the log was still on the phone: its answer may be older than the upload.
    expect(notesAfterRead([note], { ...read, asked: [] })).toEqual([note]);
    // The read did not ask about this workout.
    expect(notesAfterRead([note], { ...read, covered: ['w-other'] })).toEqual([note]);
    // The swap logs' list says nothing about a planned log, and Today's list nothing about a swap log.
    expect(notesAfterRead([note], { ...read, kind: 'swap' })).toEqual([note]);
    const swapped = { ...note, workoutId: null, swap: { replacesWorkoutId: W, kind: 'own' as const, name: 'Hotel gym' } };
    expect(notesAfterRead([swapped], read)).toEqual([swapped]);
    expect(notesAfterRead([swapped], { ...read, kind: 'swap' })).toEqual([]);
    expect(notesAfterRead([swapped], { ...read, kind: 'swap', listed: [{ id: done.id, status: 'completed' }] })).toEqual([swapped]);
  });

  it('keeps one note per log, newest last, and at most FINISHED_KEPT', () => {
    const longer = { ...note, durationS: 99 };
    expect(notesWith([note], longer)).toEqual([longer]);
    const many = Array.from({ length: FINISHED_KEPT + 3 }, (_, i) => ({ ...note, logId: `l${i}` })).reduce<(typeof note)[]>((all, n) => notesWith(all, n), []);
    expect(many).toHaveLength(FINISHED_KEPT);
    expect(many.at(-1)?.logId).toBe(`l${FINISHED_KEPT + 2}`);
  });

  it('at the start: a finished log on the phone has its note, one no longer completed loses it', () => {
    const now = Date.parse('2026-11-05T10:00:00.000Z');
    expect(tidyNotes([], [done], ME, now)).toEqual([note]);
    expect(tidyNotes([note], [{ ...done, status: 'in_progress', finishedAt: null }], ME, now)).toEqual([]);
    expect(tidyNotes([note], [{ ...done, status: 'discarded' }], ME, now)).toEqual([]);
    // Left the phone (uploaded): kept until a list has it.
    expect(tidyNotes([note], [], ME, now)).toEqual([note]);
    expect(tidyNotes([note], [], 'someone-else', now)).toEqual([]);
  });
});

describe('todayReloadAfterSync', () => {
  const W = '00000000-0000-4000-8000-000000000904';
  const done = sampleLog({ workoutId: W, status: 'completed', finishedAt: '2026-11-05T09:40:00.000Z' });
  const going = sampleLog({ workoutId: W });
  const note = finishedFrom(done, 'user-1')!;

  it('reads Today again the moment a finished log leaves the phone, whatever the sync status said', () => {
    // After a restart the status starts at synced and may never pass through another value.
    expect(todayReloadAfterSync({ status: 'synced', log: done }, { status: 'synced', log: null }, [note])).toBe(true);
    expect(todayReloadAfterSync({ status: 'pending', log: done }, { status: 'synced', log: null }, [])).toBe(true);
    expect(todayReloadAfterSync({ status: 'synced', log: sampleLog({ workoutId: W, status: 'discarded' }) }, { status: 'synced', log: null }, [])).toBe(true);
  });

  it('also when it is one of those waiting behind a newer workout that leaves', () => {
    const next = sampleLog({ id: 'next', workoutId: 'w-next' });
    expect(todayReloadAfterSync({ status: 'pending', log: next, pending: [done] }, { status: 'pending', log: next, pending: [] }, [note])).toBe(true);
    // Moved from the active slot to the waiting list (a new workout started): still on the phone.
    expect(todayReloadAfterSync({ status: 'pending', log: done, pending: [] }, { status: 'pending', log: next, pending: [done] }, [note])).toBe(false);
  });

  it('waits for the log to leave rather than reading twice', () => {
    expect(todayReloadAfterSync({ status: 'pending', log: done }, { status: 'synced', log: done }, [note])).toBe(false);
  });

  it('keeps the old signal for a note whose log is not on the phone', () => {
    expect(todayReloadAfterSync({ status: 'pending', log: null }, { status: 'synced', log: null }, [note])).toBe(true);
    expect(todayReloadAfterSync({ status: 'pending', log: null }, { status: 'synced', log: null }, [])).toBe(false);
  });

  it('never reads Today for the uploads of a workout in progress', () => {
    expect(todayReloadAfterSync({ status: 'pending', log: going }, { status: 'synced', log: going }, [])).toBe(false);
    expect(todayReloadAfterSync({ status: 'synced', log: going }, { status: 'pending', log: going }, [])).toBe(false);
    expect(todayReloadAfterSync({ status: 'synced', log: null }, { status: 'synced', log: going }, [])).toBe(false);
    // In progress to finished is not "left the phone": it is still here, waiting to upload.
    expect(todayReloadAfterSync({ status: 'synced', log: going }, { status: 'pending', log: { ...going, status: 'completed' } }, [])).toBe(false);
    // Not even while a note of an earlier workout is held: a stored note can wait for days, and one read per ticked set would follow.
    const other = { ...note, logId: 'earlier' };
    expect(todayReloadAfterSync({ status: 'pending', log: going }, { status: 'synced', log: going }, [other])).toBe(false);
  });
});

describe('the fix is wired in', () => {
  const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8');

  it('the provider puts the stored notes right when it starts, before the upload can clear the log', () => {
    const src = read('use-active-log.tsx');
    const wake = src.slice(src.indexOf('const wake = async () => {'));
    const tidy = wake.indexOf('store.tidyFinished(Date.now())');
    expect(tidy).toBeGreaterThan(-1);
    expect(tidy).toBeLessThan(wake.indexOf('await sync.flushNow();'));
    // Its notes are the store's, read with the log itself: nothing about "done" lives only in memory.
    expect(src).toContain('const [s, waiting, notes] = await Promise.all([store.load(), store.loadPending(), store.loadFinished()]);');
    expect(src).not.toMatch(/setFinished\(\(f\) =>/);
  });

  it('the store writes the note in the step that stores a finished log, before the log itself', () => {
    const src = read('log-store.ts');
    const write = src.slice(src.indexOf('async function write(s: StoredLog | null)'));
    expect(write.indexOf('await noteFinished(s.log);')).toBeGreaterThan(-1);
    expect(write.indexOf('await noteFinished(s.log);')).toBeLessThan(write.indexOf('await storage.setItem(key, JSON.stringify(s));'));
  });

  it('Today reads again by that rule, looks at the waiting logs too, and judges the notes only by a read from the server', () => {
    const src = read('../app/(app)/(tabs)/today.tsx');
    expect(src).toContain('if (todayReloadAfterSync(was, lastSync.current, finished)) void load();');
    // The logs really waiting, not the lists' copy (which keeps a discarded one, so its upload would never read Today again).
    expect(src).toContain('lastSync.current = { status: syncStatus, log: active, pending };');
    // Its load goes through the one helper, with the answer that refuses the saved copy and saved logs.
    expect(src).toContain("const next = await finishedRead('planned', () => loadToday(day), todayNotesAnswer);");
    expect(src).not.toContain("was !== 'synced' && finished) void load();");
  });

  it('the swap logs are read again when a finished swap log leaves the phone, and only that read judges a swap note', () => {
    const src = read('use-workout-swap.ts');
    expect(src).toContain('if (now.left) setLeft((n) => n + 1);');
    expect(src).toContain('}, [key, refreshKey, left, readPlanned, withoutStart, finishedRead]),');
    expect(src).toContain("const logsRead = finishedRead('swap', () => fetchSwapLogs(ids), (rows) => ({ covered: ids, listed: rows }));");
    expect(src).toContain('swapsByWorkout(server, log, pending, finished)');
    // The Swap page's locked days know the notes too.
    expect(read('use-swap-week.ts')).toContain('swapsByWorkout(loaded.marks.swaps, active, pending, finished)');
  });

  it('Workouts and Preview read their logs through the same helper, the saved fallback outside it', () => {
    expect(read('../app/(app)/(tabs)/workouts.tsx')).toContain("const next = await finishedRead('planned', () => loadWeek(from, now), weekNotesAnswer);");
    const preview = read('../app/(app)/plan/[id].tsx');
    const at = preview.indexOf("void finishedRead('planned', () => fetchLogsForDays(day, day), (rows) => ({ covered: [w.doc.id], listed: rows }))");
    expect(at).toBeGreaterThan(-1);
    expect(preview.slice(at, at + 220)).toContain('.catch(() => savedLogs(w.doc.id))');
  });

  it('no screen judges the notes itself: the rule and the store call live in the helper only', () => {
    const helper = read('finished-read.ts');
    expect(helper.indexOf('o.store.finishedOffPhone()')).toBeGreaterThan(-1);
    expect(helper.indexOf('o.store.finishedOffPhone()')).toBeLessThan(helper.indexOf('await o.read()'));
    expect(helper).toContain('o.store.updateFinished((notes) => notesAfterRead(notes, read))');
    const provider = read('use-active-log.tsx');
    expect(provider).toContain('await readJudgingNotes({ store: me.store, kind, read, answer,');
    for (const file of ['use-active-log.tsx', 'use-workout-swap.ts', 'use-swap-week.ts', '../app/(app)/(tabs)/today.tsx', '../app/(app)/(tabs)/workouts.tsx', '../app/(app)/plan/[id].tsx']) {
      expect(read(file)).not.toMatch(/notesAfterRead|finishedOffPhone|forgetFinished/);
    }
  });
});

describe('within', () => {
  it('gives the value, or null on failure or after the time limit', async () => {
    expect(await within(Promise.resolve(3), 50)).toBe(3);
    expect(await within(Promise.reject(new Error('no signal')), 50)).toBeNull();
    expect(await within(new Promise(() => undefined), 10)).toBeNull();
  });
});

describe('recently finished workout (Done ✓ survives the upload)', () => {
  const W = '00000000-0000-4000-8000-000000000903';
  const finishedLog = sampleLog({
    id: 'log-9',
    workoutId: W,
    status: 'completed',
    startedAt: '2026-11-05T09:00:00.000Z',
    finishedAt: '2026-11-05T09:45:00.000Z',
  });

  it('finishedFrom keeps a finished planned log, and nothing else', () => {
    expect(finishedFrom(finishedLog, 'me')).toEqual({ logId: 'log-9', workoutId: W, swap: null, durationS: 45 * 60, finishedAt: '2026-11-05T09:45:00.000Z', owner: 'me' });
    expect(finishedFrom(sampleLog({ workoutId: W }), 'me')).toBeNull(); // in progress
    expect(finishedFrom(sampleLog({ workoutId: null, status: 'completed', finishedAt: finishedLog.finishedAt }), 'me')).toBeNull();
    // Done instead of a planned workout: remembered under the workout it replaces.
    expect(finishedFrom(sampleLog({ workoutId: null, name: 'Hotel gym', swap: { replacesWorkoutId: W, kind: 'own' }, status: 'completed', finishedAt: finishedLog.finishedAt }), 'me')).toMatchObject({
      workoutId: null,
      swap: { replacesWorkoutId: W, kind: 'own', name: 'Hotel gym' },
    });
    expect(finishedFrom(sampleLog({ workoutId: W, status: 'discarded' }), 'me')).toBeNull();
    expect(finishedFrom(null, 'me')).toBeNull();
  });

  it('shows Done ✓ after the store is cleared and before the server list has the log', () => {
    const finished = [finishedFrom(finishedLog, 'me')!];
    expect(workoutStatuses([], null, finished)[W]).toEqual({ kind: 'done', logId: 'log-9', durationS: 45 * 60 });
  });

  it('lets an in-progress phone log of the same workout win over the remembered one', () => {
    const again = sampleLog({ id: 'log-10', workoutId: W });
    expect(workoutStatuses([], again, [finishedFrom(finishedLog, 'me')!])[W]).toEqual({ kind: 'in_progress', logId: 'log-10' });
  });

});

describe('after the server replaces the phone copy (adopt or reload)', () => {
  const W = '00000000-0000-4000-8000-000000000903';
  const done = sampleLog({ id: 'log-9', workoutId: W, status: 'completed', finishedAt: '2026-11-05T09:45:00.000Z' });
  const note = finishedFrom(done, 'me')!;

  it('forgets the remembered Done ✓ when that log comes back not completed (discarded elsewhere, reopened)', () => {
    expect(notesAfterReplace([note], { ...done, status: 'discarded', finishedAt: null })).toEqual([]);
    expect(notesAfterReplace([note], { ...done, status: 'in_progress', finishedAt: null })).toEqual([]);
  });

  it('keeps it for the same log still completed, for another log, or with nothing stored', () => {
    expect(notesAfterReplace([note], done)).toEqual([note]);
    expect(notesAfterReplace([note], sampleLog({ id: 'other', status: 'discarded' }))).toEqual([note]);
    expect(notesAfterReplace([note], null)).toEqual([note]);
    expect(notesAfterReplace([], done)).toEqual([]);
  });

  it('keeps the remembered summary log in step: the newer completed copy, or forgotten when not completed', () => {
    const corrected = { ...done, revision: 9 };
    expect(keepEnded(done, corrected)).toBe(corrected);
    expect(keepEnded(done, { ...done, status: 'discarded', finishedAt: null })).toBeNull();
    expect(keepEnded(done, sampleLog({ id: 'other' }))).toBe(done);
    expect(keepEnded(done, null)).toBe(done);
    expect(keepEnded(null, done)).toBeNull();
  });
});

describe('summaryLines', () => {
  const done = sampleLog({ status: 'completed', startedAt: '2026-11-05T09:00:00.000Z', finishedAt: '2026-11-05T09:53:00.000Z' });

  it('gives duration, volume in the client units and the completed sets', () => {
    expect(summaryLines(done, 'kg')).toEqual({ duration: '53 min', volume: '480 kg lifted', sets: '1 set completed' });
    expect(summaryLines(done, 'lb').volume).toBe('1,058 lb lifted');
  });

  it('leaves the volume out when nothing weighted was lifted', () => {
    const ex = done.blocks[0].exercises[0];
    const timed = { ...done, blocks: [{ ...done.blocks[0], exercises: [{ ...ex, trackingType: 'time' as const }] }] };
    expect(summaryLines(timed, 'kg').volume).toBeNull();
  });

  it('counts the added weight of a bodyweight reps exercise', () => {
    const ex = done.blocks[0].exercises[0];
    const bodyweight = { ...done, blocks: [{ ...done.blocks[0], exercises: [{ ...ex, trackingType: 'reps' as const }] }] };
    expect(summaryLines(bodyweight, 'kg').volume).toBe('480 kg lifted');
  });
});

describe('summary lines (approved Summary board)', () => {
  const done = sampleLog({ status: 'completed', startedAt: '2026-11-05T09:00:00.000Z', finishedAt: '2026-11-05T09:46:00.000Z' });
  const ex = done.blocks[0].exercises[0];
  const open = { ...ex.sets[0], id: '00000000-0000-4000-8000-000000000099', completedAt: null, actualReps: null };
  const partial = { ...done, blocks: [{ ...done.blocks[0], exercises: [{ ...ex, sets: [...ex.sets, open] }] }] };

  it('says sets, skipped and time (the weight shows in the recap)', () => {
    expect(summaryHeadline(done)).toBe('1 of 1 set · 46 min');
    expect(summaryHeadline(partial)).toBe('1 of 2 sets · 1 skipped · 46 min');
    expect(unfinishedLines(partial)).toEqual([{ kind: 'partial', name: 'Bench press', detail: '1 of 2 sets' }]);
    const none = { ...done, blocks: [{ ...done.blocks[0], exercises: [{ ...ex, sets: [open] }] }] };
    expect(unfinishedLines(none)).toEqual([{ kind: 'skipped', name: 'Bench press' }]);
    expect(unfinishedLines(done)).toEqual([]);
  });

  it('leaves an added exercise that was never started out of skipped (the coach never planned it)', () => {
    const planned = { ...done, blocks: [{ ...done.blocks[0], exercises: [{ ...ex, plannedWorkoutExerciseId: '00000000-0000-4000-8000-000000000098' }] }] };
    const withAdded = addLogExercise(planned, { id: '00000000-0000-4000-8000-000000000097', name: 'Cable Fly', trackingType: 'weight_reps' }, makeId, NOW);
    expect(summaryHeadline(withAdded)).toBe('1 of 1 set · 46 min');
    expect(unfinishedLines(withAdded)).toEqual([]);
    const fly = withAdded.blocks[1].exercises[0];
    const started = completeSet(withAdded, fly.sets[0].id, NOW);
    expect(unfinishedLines(started)).toEqual([{ kind: 'partial', name: 'Cable Fly', detail: '1 of 3 sets' }]);
    expect(summaryHeadline(started)).toContain('2 of 4 sets · 2 skipped');
  });

  it('heads the changes box by whether there was a plan', () => {
    const planned = '00000000-0000-4000-8000-000000000900';
    expect(changesHeading({ workoutId: planned }, 0)).toBe('Changes from the plan');
    expect(changesHeading({ workoutId: planned }, 2)).toBe('Changes from the plan');
    // Not on the plan (or a swap): nothing was planned, so only skipped sets, or plain "Changes" with a swap in it.
    expect(changesHeading({ workoutId: null }, 0)).toBe('Sets you skipped');
    expect(changesHeading({ workoutId: null }, 1)).toBe('Changes');
  });

  it('repeats what the client told the coach', () => {
    expect(effortLine('Felt: Good\nKnee felt fine', 'Luca')).toBe('You told Luca: Good · “Knee felt fine”');
    expect(effortLine(null, 'Luca')).toBeNull();
    expect(effortLine('Knee felt fine', null)).toBe('You told your coach: “Knee felt fine”');
  });
});

describe('reopenFrom', () => {
  const done = sampleLog({ id: 'log-9', status: 'completed', autoFinished: true, finishedAt: NOW });

  it('reopens the copy on the phone when it is that log', () => {
    expect(reopenFrom({ log: done, lastSyncedRevision: 0 }, 'log-9')).toEqual({ kind: 'local' });
  });

  it('fetches the server copy when the phone has nothing, or only an uploaded finished log', () => {
    expect(reopenFrom(null, 'log-9')).toEqual({ kind: 'fetch' });
    const other = sampleLog({ id: 'other', status: 'completed', revision: 4 });
    expect(reopenFrom({ log: other, lastSyncedRevision: 4 }, 'log-9')).toEqual({ kind: 'fetch' });
  });

  it('is blocked by another workout in progress, or another finished one still uploading', () => {
    const going = sampleLog({ id: 'other', name: 'Lower B' });
    expect(reopenFrom({ log: going, lastSyncedRevision: 1 }, 'log-9')).toEqual({ kind: 'blocked', name: 'Lower B' });
    const waiting = sampleLog({ id: 'other', name: 'Lower B', status: 'completed', revision: 5 });
    expect(reopenFrom({ log: waiting, lastSyncedRevision: 4 }, 'log-9')).toEqual({ kind: 'blocked', name: 'Lower B' });
  });
});

describe('formatCommentTime', () => {
  it('reads the day and time in the phone time zone', () => {
    expect(formatCommentTime(new Date(2026, 10, 5, 10, 40).toISOString())).toBe('5 Nov · 10:40 AM');
    expect(formatCommentTime(new Date(2026, 0, 31, 23, 5).toISOString())).toBe('31 Jan · 11:05 PM');
  });
});

describe('final review fixes', () => {
  const W = '00000000-0000-4000-8000-000000000903';
  const lastTick = new Date(2026, 10, 5, 10, 40).toISOString();

  it('words the removed-client and lost-sets notes', () => {
    expect(goneNote('Iron Gym')).toBe('You’re no longer with Iron Gym, so this workout wasn’t saved.');
    expect(goneNote(null)).toBe('You’re no longer with your coach, so this workout wasn’t saved.');
    expect(rejectedNote('Upper A')).toBe(
      'Some sets from Upper A couldn’t be saved because the workout was already changed by your coach or on another device.',
    );
  });

  it('words the unavailable-exercise note', () => {
    expect(unavailableNote('Upper A')).toBe(
      'Upper A couldn’t be saved because one of its exercises is no longer available. Ask your coach to check it.',
    );
  });

  it('logChange: a log the sync finished automatically ends here, with its note and no timers left', () => {
    const prev = sampleLog({ name: 'Upper A' });
    const next = { ...prev, status: 'completed' as const, autoFinished: true, finishedAt: lastTick, revision: 2 };
    expect(logChange(prev, next)).toEqual({ ended: next, clearTimers: true, banner: 'We finished Upper A for you at 10:40 AM.' });
  });

  it('logChange: an adopted manual finish or discard ends with no note; a dropped log only clears the timers', () => {
    const prev = sampleLog();
    const done = { ...prev, status: 'completed' as const, finishedAt: lastTick };
    expect(logChange(prev, done)).toEqual({ ended: done, clearTimers: true, banner: null });
    const gone = { ...prev, status: 'discarded' as const };
    expect(logChange(prev, gone)).toEqual({ ended: gone, clearTimers: true, banner: null });
    expect(logChange(prev, null)).toEqual({ ended: null, clearTimers: true, banner: null });
  });

  it('logChange: nothing to do while still in progress, or when nothing was in progress', () => {
    const prev = sampleLog();
    expect(logChange(prev, { ...prev, revision: 5 })).toEqual({ ended: null, clearTimers: false, banner: null });
    const done = sampleLog({ status: 'completed', finishedAt: lastTick });
    expect(logChange(done, null)).toEqual({ ended: null, clearTimers: false, banner: null });
    expect(logChange(null, sampleLog())).toEqual({ ended: null, clearTimers: false, banner: null });
  });

  it('workoutStatuses: a finished log waiting to upload keeps its Done ✓, so it is not started twice offline', () => {
    const waiting = sampleLog({ id: 'log-p', workoutId: W, status: 'completed', finishedAt: '2026-11-05T09:40:00.000Z' });
    expect(workoutStatuses([], null, [], [waiting])[W]).toEqual({ kind: 'done', logId: 'log-p', durationS: 40 * 60 });
    // The phone's active copy still wins.
    const again = sampleLog({ id: 'log-q', workoutId: W });
    expect(workoutStatuses([], again, [], [waiting])[W]).toEqual({ kind: 'in_progress', logId: 'log-q' });
  });

  it('reopenFrom: a log still waiting in the pending list cannot be reopened yet', () => {
    const waiting = sampleLog({ id: 'log-p', name: 'Upper A', status: 'completed', autoFinished: true, finishedAt: lastTick });
    expect(reopenFrom(null, 'log-p', [{ log: waiting }])).toEqual({ kind: 'blocked', name: 'Upper A' });
    expect(reopenFrom(null, 'log-x', [{ log: waiting }])).toEqual({ kind: 'fetch' });
  });
});

describe('single active logger', () => {
  const held = {
    status: 'in_progress' as const,
    heldByOther: true,
    canReclaim: false,
    lastActivityAt: '2026-11-06T10:00:00.000Z',
    coachFirstName: null,
    handBackAsked: false,
    handBackWaitSeconds: 0,
  };

  it('parses what workout_log_logger answers, and nothing else', () => {
    expect(parseLoggerState(held)).toEqual(held);
    expect(parseLoggerState({ status: 'completed', heldByOther: false })).toEqual({
      status: 'completed',
      heldByOther: false,
      canReclaim: false,
      lastActivityAt: '',
      coachFirstName: null,
      handBackAsked: false,
      handBackWaitSeconds: 0,
    });
    expect(parseLoggerState({ status: 'in_progress', heldByOther: true, coachFirstName: ' Luca ', handBackAsked: true, handBackWaitSeconds: 61.2 })).toMatchObject({
      coachFirstName: 'Luca',
      handBackAsked: true,
      handBackWaitSeconds: 62,
    });
    expect(parseLoggerState(null)).toBeNull();
    expect(parseLoggerState({ status: 'nope', heldByOther: true })).toBeNull();
  });

  it('takes the server copy when the coach took over, handed back, or the workout ended elsewhere', () => {
    const mine = { status: 'in_progress' as const, heldByOther: false };
    expect(needsServerCopy(held, mine)).toBe(true); // coach took over
    expect(needsServerCopy({ ...held, heldByOther: false }, { ...mine, heldByOther: true })).toBe(true); // handed back
    expect(needsServerCopy({ ...held, status: 'completed' }, { ...mine, heldByOther: true })).toBe(true); // coach finished
    expect(needsServerCopy(held, { ...mine, heldByOther: true })).toBe(false); // already showing the banner
    expect(needsServerCopy({ ...held, heldByOther: false }, mine)).toBe(false); // the client logs it
    expect(needsServerCopy(held, { status: 'completed', heldByOther: false })).toBe(false); // nothing open here
    expect(needsServerCopy(null, mine)).toBe(false); // offline: keep logging
  });

  it('counts whole idle minutes, never negative', () => {
    const t = Date.parse('2026-11-06T10:00:00.000Z');
    expect(idleMinutes('2026-11-06T10:00:00.000Z', t + 25 * 60_000 + 59_000)).toBe(25);
    expect(idleMinutes('2026-11-06T10:00:00.000Z', t - 60_000)).toBe(0);
    expect(idleMinutes('bad', t)).toBe(0);
  });

  it('words the coach banner heading so it never contradicts the body', () => {
    expect(coachBannerHeading({ status: 'in_progress', canReclaim: false })).toBe('Your coach is logging this session');
    // 20+ minutes without the coach: the body offers "Continue on my phone", so the heading must not say "is logging".
    expect(coachBannerHeading({ status: 'in_progress', canReclaim: true })).toBe('Your coach stopped logging');
    expect(coachBannerHeading({ status: 'completed', canReclaim: false })).toBe('Your coach logged this session');
    expect(coachBannerHeading({ status: 'completed', canReclaim: true })).toBe('Your coach logged this session');
  });
});

describe('startFailure', () => {
  it('uses the plan note and its own step for an unstartable plan', () => {
    const e = new UnstartableWorkoutError('Upper A', 'Bench Press');
    expect(startFailure(e, 'generic')).toEqual({ message: e.message, step: 'start_unstartable' });
  });
  it('uses the generic message for anything else', () => {
    expect(startFailure(new Error('x'), 'generic')).toEqual({ message: 'generic', step: 'start_failed' });
  });
});

// Offline finish, then the app is opened again (checks/batch-join-9/phone/b4/offline-finish, 27 Dec 2026): the finished
// workout was still on the phone, but Today's done card counted from the server's older copy ("0 of 3 sets") until the
// upload went through.
describe("the copy Today's done card counts from", () => {
  const done = (over: Partial<WorkoutLogDoc> = {}) => sampleLog({ status: 'completed', finishedAt: NOW, revision: 7, ...over });

  it('is the finished workout still stored on the phone after the app is opened again (nothing else remembers it)', () => {
    const stored = done();
    expect(phoneCopy(stored.id, stored, null, [])).toBe(stored);
  });

  it('is the one just finished, or one moved aside to upload later, as before', () => {
    const just = done();
    const waiting = done({ id: 'waiting' });
    expect(phoneCopy(just.id, null, just, [waiting])).toBe(just);
    expect(phoneCopy('waiting', null, just, [waiting])).toBe(waiting);
  });

  it('is never another workout, and none when the phone has no copy', () => {
    expect(phoneCopy('asked', done({ id: 'other' }), done({ id: 'other' }), [done({ id: 'third' })])).toBeNull();
    expect(phoneCopy('asked', null, null, [])).toBeNull();
  });

  it('is the newest of the phone\'s copies; the stored one when they are equally new', () => {
    const stored = done({ revision: 9 });
    const remembered = done({ revision: 7 });
    expect(phoneCopy(stored.id, stored, remembered, [])).toBe(stored);
    expect(phoneCopy(stored.id, remembered, stored, [])).toBe(stored);
    const twin = done({ revision: 9 });
    expect(phoneCopy(stored.id, stored, twin, [])).toBe(stored);
  });

  it("the phone's copy wins over the server's: it may be newer than what has uploaded", () => {
    const phone = done({ revision: 7 });
    const server = sampleLog({ revision: 2 });
    expect(doneCardLog(phone.id, phone, server, null)).toBe(phone);
  });

  it("after the upload clears the phone's copy, the last one seen stays until the server answers", () => {
    const seen = done({ revision: 7 });
    expect(doneCardLog(seen.id, null, null, seen)).toBe(seen);
    const uploaded = done({ revision: 7 });
    expect(doneCardLog(seen.id, null, uploaded, seen)).toBe(uploaded);
  });

  // Auto-finish and coach corrections never raise the revision, so revisions cannot decide between the two.
  it("a refused upload: the server's copy wins although its revision is lower", () => {
    const seen = done({ revision: 9 });
    const servers = done({ revision: 2, blocks: [] });
    expect(doneCardLog(seen.id, null, servers, seen)).toBe(servers);
  });

  it('a coach correction at the same revision, with different sets, shows', () => {
    const seen = done({ revision: 7 });
    // The coach unticks the first set: same revision, one set fewer.
    const corrected: WorkoutLogDoc = {
      ...seen,
      blocks: seen.blocks.map((b, bi) => ({
        ...b,
        exercises: b.exercises.map((e, ei) => ({ ...e, sets: e.sets.map((x, si) => (bi + ei + si === 0 ? { ...x, completedAt: null } : x)) })),
      })),
    };
    expect(corrected.revision).toBe(seen.revision);
    expect(logSetCount(seen).done).toBeGreaterThan(0);
    const shown = doneCardLog(seen.id, null, corrected, seen);
    expect(shown).toBe(corrected);
    expect(shown && logSetCount(shown).done).toBe(logSetCount(seen).done - 1);
  });

  it("with no copy on the phone it is the server's, and never one of another workout", () => {
    const server = done();
    expect(doneCardLog(server.id, null, server, null)).toBe(server);
    expect(doneCardLog(server.id, null, null, null)).toBeNull();
    expect(doneCardLog('asked', null, done({ id: 'other' }), done({ id: 'third' }))).toBeNull();
    expect(doneCardLog('asked', done({ id: 'other' }), null, null)).toBeNull();
  });
});

// The order as the card runs it: the server's copy is dropped while the phone has one, and read again once it has none.
describe("the done card's server copy (watchServerCopy)", () => {
  const done = (over: Partial<WorkoutLogDoc> = {}) => sampleLog({ status: 'completed', finishedAt: NOW, revision: 7, ...over });
  /** A server whose answers the test sends by hand, and the card's `remote` as the calls leave it. */
  const server = () => {
    const asked: { id: string; answer: (doc: WorkoutLogDoc | null) => void; fail: () => void }[] = [];
    const sets: (WorkoutLogDoc | null)[] = [];
    const fetch = (id: string) => new Promise<WorkoutLogDoc | null>((answer, fail) => asked.push({ id, answer, fail: () => fail(new Error('offline')) }));
    return { asked, sets, fetch, set: (doc: WorkoutLogDoc | null) => void sets.push(doc) };
  };
  const settle = () => new Promise<void>((r) => setTimeout(r, 0));

  it('opened again before the upload: the old server answer never shows, the one read after the upload does', async () => {
    const s = server();
    const phone = done();
    const old = sampleLog({ revision: 2 });
    // The card is drawn before the phone's copy is loaded: it asks the server.
    const first = watchServerCopy(phone.id, null, s.fetch, s.set);
    expect(s.asked).toHaveLength(1);
    // The phone's copy arrives: the server's is dropped, and nothing more is asked.
    first();
    const second = watchServerCopy(phone.id, phone, s.fetch, s.set);
    expect(s.sets).toEqual([null]);
    expect(s.asked).toHaveLength(1);
    // The first read answers late with the copy from before the upload: ignored.
    s.asked[0].answer(old);
    await settle();
    expect(s.sets).toEqual([null]);
    expect(doneCardLog(phone.id, phone, s.sets.at(-1) ?? null, phone)).toBe(phone);
    // The upload goes through and clears the phone's copy: read again; the card keeps the last copy meanwhile.
    second();
    const third = watchServerCopy(phone.id, null, s.fetch, s.set);
    expect(s.asked).toHaveLength(2);
    expect(doneCardLog(phone.id, null, s.sets.at(-1) ?? null, phone)).toBe(phone);
    const uploaded = done();
    s.asked[1].answer(uploaded);
    await settle();
    expect(s.sets).toEqual([null, uploaded]);
    expect(doneCardLog(phone.id, null, s.sets.at(-1) ?? null, phone)).toBe(uploaded);
    third();
  });

  it("a read under way when the phone's copy comes back cannot bring its answer in later", async () => {
    const s = server();
    const phone = done();
    const stop = watchServerCopy(phone.id, null, s.fetch, s.set);
    stop();
    watchServerCopy(phone.id, phone, s.fetch, s.set)();
    const again = watchServerCopy(phone.id, null, s.fetch, s.set);
    s.asked[0].answer(sampleLog({ revision: 1 })); // the read from before
    await settle();
    expect(s.sets).toEqual([null]);
    const fresh = done({ revision: 2 }); // refused: the server's copy, lower revision
    s.asked[1].answer(fresh);
    await settle();
    expect(s.sets).toEqual([null, fresh]);
    again();
  });

  it('a failed read changes nothing, and another workout is asked for by its own id', async () => {
    const s = server();
    const stop = watchServerCopy('one', null, s.fetch, s.set);
    s.asked[0].fail();
    await settle();
    expect(s.sets).toEqual([]);
    stop();
    watchServerCopy('two', null, s.fetch, s.set);
    expect(s.asked.map((a) => a.id)).toEqual(['one', 'two']);
  });
});
