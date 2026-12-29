import { startAmrap, tapRound, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { amrapLog, amrapWorkout, iso, T0 } from '../../../../packages/shared/test/logs/amrap-fixture';
import { summaryHeadline, unfinishedLines } from './active-log-logic';
import { coachCardModel } from './coach-watch';
import { finishModel } from './log-flow-model';
import { linesHeading, type ExerciseLine } from './preview-history';
import { workoutFacts } from './today-logic';
import { historyRow, type HistoryLog } from './workout-history';
import { planLineParts, planMeta, planTotals } from './workouts-plan';

// Screen review, 29 Dec 2026: an AMRAP is not a set anywhere a set count is shown (not drawn).

const MIN = 60_000;
const finished = (log: WorkoutLogDoc): WorkoutLogDoc => ({ ...log, status: 'completed', finishedAt: iso(T0 + MIN) });

/** One round of the AMRAP tapped; `withStraight` adds an unticked bench set before it. */
function oneRound(withStraight = false): WorkoutLogDoc {
  const { log, blockId } = amrapLog({ withStraight });
  return tapRound(startAmrap(log, blockId, T0), blockId, T0 + MIN);
}

/** Saved with 0 rounds: only 3 pull-ups done. */
function zeroRounds(): WorkoutLogDoc {
  const { log } = amrapLog();
  return finished({
    ...log,
    blocks: log.blocks.map((b) => ({
      ...b,
      amrap: b.amrap ? { ...b.amrap, rounds: 0 } : b.amrap,
      exercises: b.exercises.map((e, i) => (i === 0 ? { ...e, sets: e.sets.map((s) => ({ ...s, actualReps: 3, completedAt: iso(T0 + MIN) })) } : e)),
    })),
  });
}

describe('the summary line', () => {
  it('AMRAP only: the time alone, no "1 of 1 set"', () => {
    expect(summaryHeadline(finished(oneRound()))).toBe('1 min');
  });

  it('mixed: only the normal sets', () => {
    expect(summaryHeadline(finished(oneRound(true)))).toMatch(/^0 of 1 set · 1 skipped · /);
  });
});

describe('the finish sheet', () => {
  it('AMRAP only: no count, and it can still be finished', () => {
    expect(finishModel(oneRound())).toMatchObject({ headline: '', unticked: null, noneDone: false });
  });

  it('mixed: counts the normal sets', () => {
    expect(finishModel(oneRound(true))).toMatchObject({ headline: '0 of 1 done', unticked: '1 unticked won’t count', noneDone: false });
  });
});

describe('plan, Today, History and the coach card', () => {
  const only = planTotals(amrapWorkout());

  it('say no set count for an AMRAP-only workout', () => {
    expect(planMeta(only, true)).toBe('3 exercises');
    expect(workoutFacts(only.exercises, only.sets)).toEqual(['3 exercises']);
    expect(planMeta(planTotals(amrapWorkout({ withStraight: true })), true)).toBe('4 exercises · 1 set');
  });

  it('History leaves the count out', () => {
    const log = { id: 'l', name: 'Cindy day', finishedAt: iso(T0), durationS: 60, loggedByCoach: false, loggedBy: 'me', sets: { done: 0, total: 0 } } as unknown as HistoryLog;
    expect(JSON.stringify(historyRow(log, 'kg', null, 'UTC'))).not.toMatch(/0 of 0/);
  });

  it('the coach card shows what is next alone', () => {
    const { log } = amrapLog();
    expect(coachCardModel(log).line).not.toMatch(/\bsets?\b|^\s*·/);
  });
});

describe('Changes from the plan', () => {
  it('calls no exercise of a counted AMRAP skipped, at 0 rounds too', () => {
    expect(unfinishedLines(zeroRounds())).toEqual([]);
    expect(unfinishedLines(finished(oneRound(true))).map((l) => l.name)).toEqual(['Bench press']);
  });

  it('still lists an AMRAP nothing was done in', () => {
    expect(unfinishedLines(finished(amrapLog().log)).map((l) => l.kind)).toEqual(['skipped', 'skipped', 'skipped']);
  });
});

describe('the plan preview of an AMRAP block', () => {
  const e = { ...amrapWorkout().blocks[0].exercises[0], trackingType: 'weight_reps' as const };

  it('shows reps only, never "weight your pick"', () => {
    expect(planLineParts(e, 'kg', { amrap: true })).toEqual([{ kind: 'work', text: '5 reps' }]);
    expect(planLineParts(e, 'kg')[0].text).toContain('weight your pick');
  });
});

describe('the History heading (drawing 29 Dec, B)', () => {
  const line = (amrap: boolean) => ({ amrap }) as unknown as ExerciseLine;

  it('"By exercise" once an AMRAP row is listed, "Top set by exercise" otherwise', () => {
    expect(linesHeading([line(false), line(true)])).toBe('By exercise');
    expect(linesHeading([line(false)])).toBe('Top set by exercise');
  });
});
