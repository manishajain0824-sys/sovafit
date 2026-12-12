import { describe, expect, it } from 'vitest';
import type { LogSetDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import {
  averageRpe,
  nextUp,
  pickProgramRun,
  programPosition,
  programStatCards,
  programTakeaways,
  programWeekOf,
  programWeeks,
  type ProgramRun,
} from '../../src/progression/program-progress';
import { fixtureWorkout, uuid } from './fixture';

const run: ProgramRun = { programName: 'Lower', startDate: '2026-11-30', weeks: 12, endDate: null, cancelledOn: null };

const ids: Record<string, string> = {};

/** A finished log on `finished` with one weight-and-reps exercise (`name`) and the given sets. */
function log(finished: string, name: string, sets: Array<Partial<LogSetDoc>>): WorkoutLogDoc {
  const l = startLogFromWorkout(fixtureWorkout(), uuid, finished);
  const ex = l.blocks[0]!.exercises[0]!;
  const done = {
    ...ex,
    exerciseName: name,
    exerciseId: ids[name] ?? (ids[name] = uuid()),
    trackingType: 'weight_reps' as const,
    sets: sets.map((s) => ({ ...ex.sets[0]!, id: uuid(), setType: 'normal' as const, completedAt: finished, ...s })),
  };
  l.blocks = [{ ...l.blocks[0]!, exercises: [done] }];
  l.status = 'completed';
  l.finishedAt = finished;
  return l;
}
const s = (reps: number, kg: number, over: Partial<LogSetDoc> = {}) => ({ actualReps: reps, actualWeightKg: kg, ...over });

describe('program position', () => {
  it('numbers weeks from the start date and clamps for the card', () => {
    expect(programWeekOf(run, '2026-11-29')).toBe(0);
    expect(programWeekOf(run, '2026-11-30')).toBe(1);
    expect(programWeekOf(run, '2026-12-06')).toBe(1);
    expect(programWeekOf(run, '2026-12-07')).toBe(2);
    expect(programPosition(run, '2026-12-11')).toEqual({ week: 2, weeks: 12, weeksDone: 2, percent: 17 });
    expect(programPosition(run, '2027-06-01').week).toBe(12);
    expect(programPosition(run, '2026-11-01').week).toBe(1);
  });

  it('picks the running assignment: started, not over, not cancelled, newest start first', () => {
    const old: ProgramRun = { ...run, programName: 'Old', startDate: '2026-09-01', weeks: 4 };
    const cancelled: ProgramRun = { ...run, programName: 'Cancelled', cancelledOn: '2026-12-10' };
    const later: ProgramRun = { ...run, programName: 'Later', startDate: '2026-12-20' };
    expect(pickProgramRun([old, cancelled, later], '2026-12-11')).toBeNull();
    expect(pickProgramRun([old, run, later], '2026-12-11')?.programName).toBe('Lower');
    expect(pickProgramRun([{ ...run, cancelledOn: '2026-12-20' }], '2026-12-11')?.programName).toBe('Lower');
    expect(pickProgramRun([], '2026-12-11')).toBeNull();
  });
});

describe('programWeeks and stat cards', () => {
  const logs = [
    log('2026-12-01T10:00:00.000Z', 'Back Squat', [s(10, 100), s(10, 100), s(5, 40, { setType: 'warmup' })]),
    log('2026-12-08T10:00:00.000Z', 'Back Squat', [s(12, 110), s(10, 100), s(8, 100, { completedAt: null })]),
    log('2026-12-09T10:00:00.000Z', 'Bench', [s(8, 60)]),
    log('2026-10-01T10:00:00.000Z', 'Back Squat', [s(10, 500)]),
  ];
  const pw = programWeeks(run, logs, 'UTC');

  it('totals volume, ticked sets and workouts per week, ignoring logs outside the run', () => {
    expect(pw.totals[0]).toMatchObject({ week: 1, sets: 3, workouts: 1, rpe: null });
    expect(pw.totals[0]!.volumeKg).toBeCloseTo(2000 + 200, 5);
    expect(pw.totals[1]).toMatchObject({ week: 2, sets: 3, workouts: 2 });
    expect(pw.totals[1]!.volumeKg).toBeCloseTo(1320 + 1000 + 480, 5);
    expect(pw.totals[2]).toMatchObject({ sets: 0, workouts: 0 });
  });

  it('keeps each exercise\'s top working set per week (no warm-ups, no unticked sets)', () => {
    const squat = pw.exercises.find((e) => e.name === 'Back Squat')!;
    expect(squat.weeks).toEqual([
      { week: 1, weightKg: 100, reps: 10 },
      { week: 2, weightKg: 110, reps: 12 },
    ]);
    expect(pw.exercises[0]!.name).toBe('Back Squat');
  });

  it('compares with week 1 and has no delta on week 1 or without week-1 numbers', () => {
    const [vol, sets, rpe] = programStatCards(pw.totals, 2, 'kg');
    expect(vol!.delta).toEqual({ tone: 'up', text: '↑ +27%' });
    expect(vol!.versus).toBe('vs. Week 1 (2,200 kg)');
    expect(sets!.delta).toEqual({ tone: 'same', text: '0%' });
    expect(rpe).toEqual({ label: 'Avg. Intensity (RPE)', value: '—', delta: null, versus: 'No RPE logged yet' });
    expect(programStatCards(pw.totals, 1, 'kg')[0]!.delta).toBeNull();
    expect(programStatCards(pw.totals, 3, 'kg')[0]).toMatchObject({ value: '—', delta: { tone: 'down', text: '↓ −100%' } });
    expect(programStatCards([{ week: 1, volumeKg: 0, sets: 0, workouts: 0, rpe: null }, { week: 2, volumeKg: 5, sets: 1, workouts: 1, rpe: null }], 2, 'kg')[0]!.delta).toBeNull();
  });

  it('shows an RPE card with a delta once an RPE source fills the week totals', () => {
    const totals = pw.totals.map((t) => (t.week <= 2 ? { ...t, rpe: t.week === 1 ? 7.8 : 8.2 } : t));
    const rpe = programStatCards(totals, 2, 'kg')[2]!;
    expect(rpe).toMatchObject({ value: '8.2 / 10', delta: { tone: 'up', text: '↑ +0.4' }, versus: 'vs. Week 1 (7.8)' });
  });

  it('has no RPE source yet', () => {
    expect(averageRpe(logs)).toBeNull();
  });

  it('writes the takeaways and Next Up', () => {
    expect(programTakeaways(pw, 2, 'kg').map((t) => t.text)).toEqual([
      'Back Squat: +10 kg and +2 reps.',
      'Overall training volume up 27%.',
      'No RPE logged yet, so intensity is not tracked.',
    ]);
    expect(programTakeaways(pw, 1, 'kg').map((t) => t.text)[1]).toMatch(/No RPE/);
    expect(nextUp(2, 12).title).toBe('Week 3');
    expect(nextUp(12, 12).title).toBe('Final week');
  });
});
