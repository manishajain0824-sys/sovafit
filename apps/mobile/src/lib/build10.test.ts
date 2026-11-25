// Build 10: watching the coach from the server's copy (LG5), weight per side on the phone (LG3), and the build 9
// review follow-ups (Undo stacking, the reminder after Undo).
import { REMINDER_DELAY_MS, WorkoutDoc, completeSetWith, startLogFromWorkout, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { reminderAfterUndo } from './active-log-logic';
import {
  adoptAfterReclaim,
  coachCardEnded,
  coachCardModel,
  coachHeldLog,
  coachLoggingTitle,
  coachWatchSource,
  followCoach,
  loggedByLabel,
  nextServerCopy,
  type ServerCopy,
} from './coach-watch';
import {
  buildPage,
  buildSections,
  exerciseLabelOfSet,
  historyLines,
  markAll,
  markAllPlan,
  newlyTicked,
  placeOfSet,
  setRows,
  stackMarkAllUndo,
  startGroups,
  undoMarkAllStack,
} from './log-flow-model';
import { planLineParts, lastTimeLine, weightUnitNote } from './workouts-plan';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = '2026-11-21T10:00:00.000Z';
const at = (min: number) => new Date(Date.parse(NOW) + min * 60_000).toISOString();
const LB = 0.45359237;

const set = (over: Record<string, unknown> = {}) => ({
  id: uuid(),
  setType: 'normal',
  targetRepsMin: 12,
  targetRepsMax: 12,
  targetWeightKg: 60 * LB,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 90,
  note: null,
  ...over,
});
const exercise = (name: string, sets: unknown[], over: Record<string, unknown> = {}) => ({
  id: uuid(),
  exerciseId: uuid(),
  exerciseName: name,
  trackingType: 'weight_reps',
  note: null,
  sets,
  ...over,
});

/** Pat - Lower, cut down: Hanging Leg Raise; superset B (Leg Press per side + Calf Press); Barbell Squat. */
function lowerWorkout(): WorkoutDoc {
  return WorkoutDoc.parse({
    id: uuid(),
    name: 'Pat - Lower',
    notes: null,
    sections: [],
    blocks: [
      { id: uuid(), sectionId: null, kind: 'straight', exercises: [exercise('Hanging Leg Raise', [set({ targetWeightKg: null }), set({ targetWeightKg: null })], { trackingType: 'reps' })] },
      {
        id: uuid(),
        sectionId: null,
        kind: 'superset',
        exercises: [
          exercise('Leg Press', [set({ targetWeightKg: 45 * LB }), set(), set()], { weightPerSide: true }),
          exercise('Calf Press on Leg Press', [set(), set(), set()]),
        ],
      },
      { id: uuid(), sectionId: null, kind: 'straight', exercises: [exercise('Barbell Squat', [set(), set()])] },
    ],
  });
}
const lowerLog = (): WorkoutLogDoc => startLogFromWorkout(lowerWorkout(), uuid, NOW);
const setsOf = (log: WorkoutLogDoc, bi: number, ei = 0) => log.blocks[bi].exercises[ei].sets;
const tick = (log: WorkoutLogDoc, setId: string, iso: string) => completeSetWith(log, setId, { reps: 12, weightKg: 20, durationS: null, distanceM: null }, iso);

describe('LG5: which pages the client watches', () => {
  const log = lowerLog();
  const known = { known: true, byCoach: true, status: 'in_progress' as const };
  const ok = (l: WorkoutLogDoc | null): ServerCopy => ({ kind: 'ok', log: l, stale: false });

  it('watches the phone’s own copy when the coach took over the workout open here', () => {
    expect(coachWatchSource(known, log, { kind: 'idle' }, log.id)).toBe('local');
  });
  it('watches the server’s copy when the coach started it on his iPad (no copy on this phone)', () => {
    expect(coachWatchSource(known, null, ok(log), log.id)).toBe('server');
  });
  it('waits for the server’s copy, and for the first answer on who holds it, instead of guessing', () => {
    expect(coachWatchSource(known, null, { kind: 'loading' }, log.id)).toBe('loading');
    expect(coachWatchSource(known, null, { kind: 'idle' }, log.id)).toBe('loading');
    expect(coachWatchSource({ known: false, byCoach: false, status: null }, null, { kind: 'idle' }, log.id)).toBe('loading');
  });
  it('shows the full banner once finished, or when the server’s copy can’t be read', () => {
    expect(coachWatchSource({ ...known, status: 'completed' }, null, ok(log), log.id)).toBe('banner');
    expect(coachWatchSource(known, null, { kind: 'failed' }, log.id)).toBe('banner');
    expect(coachWatchSource(known, null, ok(null), log.id)).toBe('banner');
    expect(coachWatchSource(known, null, ok({ ...log, status: 'completed' }), log.id)).toBe('banner');
  });
  it('is the client’s own logging when nobody else holds it', () => {
    expect(coachWatchSource({ known: true, byCoach: false, status: 'in_progress' }, log, { kind: 'idle' }, log.id)).toBe('own');
    expect(coachWatchSource({ known: true, byCoach: false, status: null }, null, { kind: 'idle' }, log.id)).toBe('own');
    // The phone's own copy: no waiting on the server to log.
    expect(coachWatchSource({ known: false, byCoach: false, status: null }, log, { kind: 'idle' }, log.id)).toBe('own');
  });
});

describe('LG5: the server copy as reads come back', () => {
  const log = lowerLog();
  it('takes each newer read and never goes back to an older one landing late', () => {
    const v2 = { ...log, revision: 2 };
    const v3 = { ...log, revision: 3 };
    const shown = nextServerCopy({ kind: 'loading' }, v3);
    expect(shown).toEqual({ kind: 'ok', log: v3, stale: false });
    expect(nextServerCopy(shown, v2)).toBe(shown);
    expect(nextServerCopy(shown, { ...log, revision: 4 })).toEqual({ kind: 'ok', log: { ...log, revision: 4 }, stale: false });
  });
  it('keeps what is shown when a read fails (marked stale), and says failed when nothing was shown', () => {
    const shown = nextServerCopy({ kind: 'loading' }, log);
    expect(nextServerCopy(shown, undefined)).toEqual({ kind: 'ok', log, stale: true });
    expect(nextServerCopy({ kind: 'loading' }, undefined)).toEqual({ kind: 'failed' });
    // Back online: fresh again.
    expect(nextServerCopy({ kind: 'ok', log, stale: true }, log)).toEqual({ kind: 'ok', log, stale: false });
  });
});

describe('LG5: the watch jumps to the coach and follows him', () => {
  it('jumps to the exercise with his newest tick, and again on each new tick', () => {
    let log = lowerLog();
    const sections = buildSections(log);
    expect(followCoach(log, null)).toBeNull(); // nothing ticked yet: stays where it opened
    const legPress = setsOf(log, 1, 0)[0].id;
    log = tick(log, legPress, at(1));
    const first = followCoach(log, null);
    expect(first).toBe(legPress);
    expect(placeOfSet(log, sections, legPress)).toEqual({ section: 0, page: 1 });
    // Nothing new: no jump (the client may look around between ticks).
    expect(followCoach(log, first)).toBeNull();
    const squat = setsOf(log, 2)[0].id;
    log = tick(log, squat, at(2));
    expect(followCoach(log, first)).toBe(squat);
    expect(placeOfSet(log, sections, squat)).toEqual({ section: 0, page: 2 });
  });
  it('finds no page for a set that is gone', () => {
    const log = lowerLog();
    expect(placeOfSet(log, buildSections(log), 'gone')).toBeNull();
  });
});

describe('LG5: Today’s card while the coach logs', () => {
  const me = 'client-1';
  it('finds the coach’s in-progress log among today’s server logs (logged_by not the client)', () => {
    const logs = [
      { id: 'a', status: 'completed' as const, loggedBy: 'coach-1' },
      { id: 'b', status: 'in_progress' as const, loggedBy: me },
      { id: 'c', status: 'in_progress' as const, loggedBy: 'coach-1' },
    ];
    expect(coachHeldLog(logs, me)?.id).toBe('c');
    expect(coachHeldLog(logs.slice(0, 2), me)).toBeNull();
    // An old cached row without logged_by is never taken for the coach's.
    expect(coachHeldLog([{ id: 'd', status: 'in_progress' as const }], me)).toBeNull();
    expect(coachHeldLog(logs, null)).toBeNull();
  });
  it('says "2 of 10 sets · now: A1 Leg Press" from the coach’s copy', () => {
    let log = lowerLog();
    expect(coachCardModel(log).line).toBe('0 of 10 sets · next: Hanging Leg Raise');
    log = tick(log, setsOf(log, 0)[0].id, at(1));
    log = tick(log, setsOf(log, 1, 0)[0].id, at(2));
    const m = coachCardModel(log);
    expect(m.line).toBe('2 of 10 sets · now: A1 Leg Press');
    expect(m.done).toBe(2);
    expect(exerciseLabelOfSet(log, setsOf(log, 2)[0].id)).toBe('Barbell Squat');
  });
  it('names the coach, or says "Your coach" without a name; "Logged by Luca" on the summary', () => {
    expect(coachLoggingTitle('Luca')).toBe('Luca is logging for you');
    expect(coachLoggingTitle(null)).toBe('Your coach is logging for you');
    expect(loggedByLabel('Luca')).toBe('Logged by Luca');
    expect(loggedByLabel(null)).toBe('Logged by coach');
  });
});

describe('LG3: weight per side on the phone', () => {
  const log = lowerLog();
  const legPress = log.blocks[1].exercises[0];
  const calf = log.blocks[1].exercises[1];
  const lastTime = [{ setType: 'normal' as const, actualReps: 10, actualWeightKg: 55 * LB, actualDurationS: null, actualDistanceM: null }];

  it('says "LB EACH" over the weight and "lb each" in the boxes (per dumbbell), never a total', () => {
    const row = setRows(legPress, 'lb', [])[0];
    expect(row.cells.map((c) => c.heading)).toEqual(['LB EACH', 'REPS']);
    expect(row.cells[0].unit).toBe('lb each');
    expect(row.cells[0].placeholder).toBe('45');
    expect(setRows(calf, 'lb', [])[0].cells.map((c) => c.heading)).toEqual(['LB', 'REPS']);
  });
  it('wins over Each side on the weight (the reps still say EACH)', () => {
    const both = { ...legPress, eachSide: true };
    expect(setRows(both, 'kg', [])[0].cells.map((c) => c.heading)).toEqual(['KG EACH', 'REPS EACH']);
  });
  it('reads every weight line "each" (per dumbbell, build 13): last time, the start list and history; no badge', () => {
    const page = buildPage(log, buildSections(log)[0].pages[1], 'lb', { [legPress.exerciseId]: { finishedAt: NOW, sets: lastTime } });
    if (page.kind !== 'superset') throw new Error('superset expected');
    expect(page.exercises[0].lastLine).toBe('Last: 55 lb each × 10');
    // No "Weight per side" badge any more: the weights say "each" themselves (build 13).
    expect(page.exercises[0].badges).not.toContain('Weight per side');
    const groups = startGroups(log, buildSections(log)[0], 'lb');
    const superset = groups[1];
    if (superset.kind !== 'superset') throw new Error('superset expected');
    expect(superset.items[0].summary).toBe('45 lb each × 12, 60 lb each × 12, 60 lb each × 12');
    expect(superset.items[1].summary).toBe('60 lb × 12, 60 lb × 12, 60 lb × 12');
    expect(historyLines(legPress, lastTime, 'lb')).toEqual(['1 · 55 lb each × 10']);
  });
  it('says "each" once beside the name on the preview; every set and last time keep "lb"', () => {
    const w = lowerWorkout();
    const lp = w.blocks[1].exercises[0];
    expect(planLineParts(lp, 'lb').map((p) => p.text)).toEqual(['45 lb × 12, 60 lb × 12, 60 lb × 12']);
    expect(weightUnitNote(lp)).toBe('each');
    const squat = { ...w.blocks[2].exercises[0], weightPerSide: true };
    expect(planLineParts(squat, 'lb').map((p) => p.text)).toEqual(['2 × 12 at 60 lb']);
    expect(lastTimeLine(lp, { [lp.exerciseId]: { finishedAt: NOW, sets: lastTime } }, 'lb')).toBe('Last time: 55 lb × 10');
  });
  it('pre-fills an lb plan viewed in kg rounded to 0.5 kg (45 lb -> 20.5), and lb view keeps 45', () => {
    expect(setRows(legPress, 'kg', [])[0].cells[0].placeholder).toBe('20.5');
    expect(setRows(legPress, 'kg', [])[0].values.weightKg).toBe(20.5);
    expect(setRows(legPress, 'lb', [])[0].cells[0].placeholder).toBe('45');
  });
  it('ignores Weight per side on an exercise that measures no weight (shared rule)', () => {
    const raise = { ...log.blocks[0].exercises[0], weightPerSide: true };
    expect(setRows(raise, 'lb', [])[0].cells.map((c) => c.heading)).toEqual(['REPS']);
  });
});

describe('Mark all Undo: a second Mark all within 5 s keeps the first Undo', () => {
  it('joins both into one bar, and Undo takes back both', () => {
    const start = lowerLog();
    const squatId = start.blocks[2].exercises[0].id;
    const legId = start.blocks[1].exercises.map((e) => e.id);
    const before1 = start;
    const after1 = markAll(before1, [squatId], {}, at(1));
    const first = stackMarkAllUndo(null, { before: before1, after: after1, ticked: newlyTicked(before1, after1) }, markAllPlan(before1, [squatId], {}), 1);
    expect(first.message).toBe('2 sets ticked');
    const before2 = after1;
    const after2 = markAll(before2, legId, {}, at(2));
    const both = stackMarkAllUndo(first, { before: before2, after: after2, ticked: newlyTicked(before2, after2) }, markAllPlan(before2, legId, {}), 2);
    expect(both.id).toBe(2);
    expect(both.edits).toHaveLength(2);
    expect(both.message).toBe('8 sets ticked');
    const undone = undoMarkAllStack(after2, both, at(3));
    const ticked = (l: WorkoutLogDoc) => l.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets)).filter((s) => s.completedAt !== null).length;
    expect(ticked(after2)).toBe(8);
    expect(ticked(undone)).toBe(0);
  });
  it('starts a new bar once the last one has gone', () => {
    const start = lowerLog();
    const id = start.blocks[2].exercises[0].id;
    const after = markAll(start, [id], {}, at(1));
    const bar = stackMarkAllUndo(null, { before: start, after, ticked: newlyTicked(start, after) }, markAllPlan(start, [id], {}), 7);
    expect(bar.edits).toHaveLength(1);
    expect(bar.id).toBe(7);
  });
});

describe('the reminder after Undo of Mark all', () => {
  it('is cancelled when no tick is left', () => {
    expect(reminderAfterUndo(lowerLog(), Date.parse(NOW))).toEqual({ kind: 'cancel' });
  });
  it('goes back to 20 min after the newest tick left', () => {
    const log = lowerLog();
    const l = tick(log, setsOf(log, 0)[0].id, at(0));
    const r = reminderAfterUndo(l, Date.parse(at(5)));
    expect(r).toEqual({ kind: 'schedule', seconds: REMINDER_DELAY_MS / 1000 - 5 * 60 });
  });
  it('is cancelled when that time has already passed', () => {
    const log = lowerLog();
    const l = tick(log, setsOf(log, 0)[0].id, at(0));
    expect(reminderAfterUndo(l, Date.parse(at(25)))).toEqual({ kind: 'cancel' });
  });
});

describe('review fixes: reclaim from the server watch, and the Today card', () => {
  const log = lowerLog();
  it('takes the reclaimed log onto a phone that had no copy, as synced, so the client carries on logging', () => {
    expect(adoptAfterReclaim(null, log)).toEqual({ log, lastSyncedRevision: log.revision });
    // A finished workout already uploaded doesn't stand in the way.
    const old = { log: { ...lowerLog(), status: 'completed' as const, revision: 4 }, lastSyncedRevision: 4 };
    expect(adoptAfterReclaim(old, log)?.log.id).toBe(log.id);
  });
  it('never replaces another open workout, a finished one still uploading, or a newer copy of the same log', () => {
    const other = { log: lowerLog(), lastSyncedRevision: 0 };
    expect(adoptAfterReclaim(other, log)).toBe(other);
    const uploading = { log: { ...lowerLog(), status: 'completed' as const, revision: 5 }, lastSyncedRevision: 3 };
    expect(adoptAfterReclaim(uploading, log)).toBe(uploading);
    const newer = { log: { ...log, revision: log.revision + 2 }, lastSyncedRevision: 0 };
    expect(adoptAfterReclaim(newer, log)).toBe(newer);
    // Nothing to adopt when the server's log isn't open any more.
    expect(adoptAfterReclaim(null, { ...log, status: 'completed' })).toBeNull();
    expect(adoptAfterReclaim(null, null)).toBeNull();
  });
  it('ends Today’s coach card when the client holds the log again (hand back, reclaim) or it stops being in progress', () => {
    const me = 'client-1';
    expect(coachCardEnded({ loggedBy: 'coach-1', status: 'in_progress' }, me)).toBe(false);
    expect(coachCardEnded({ loggedBy: me, status: 'in_progress' }, me)).toBe(true);
    expect(coachCardEnded({ loggedBy: 'coach-1', status: 'completed' }, me)).toBe(true);
    expect(coachCardEnded(null, me)).toBe(true);
    // Offline: the card stays as it is until the next read.
    expect(coachCardEnded(undefined, me)).toBe(false);
  });
});
