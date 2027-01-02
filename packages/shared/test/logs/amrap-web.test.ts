import { describe, expect, it } from 'vitest';
import { endAmrap, startAmrap, tapRound } from '../../src/logs/amrap';
import { amrapHistoryOf, amrapOnlyText, logCountFacts } from '../../src/logs/amrap-view';
import { blockTickNote, tickNote } from '../../src/logs/live';
import { finishLog } from '../../src/logs/ops';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { duplicateWorkoutDoc } from '../../src/workouts/duplicate';
import { amrapBlockOf, amrapLog, amrapWorkout, iso, T0, withAmrapState } from './amrap-fixture';

function done(lapsMs: number[]): WorkoutLogDoc {
  const { log, blockId } = amrapLog();
  let next = startAmrap(log, blockId, T0);
  for (const ms of lapsMs) next = tapRound(next, blockId, T0 + ms);
  const end = T0 + 1200 * 1000;
  return finishLog(endAmrap(next, blockId, end), iso(end + 1000));
}

describe('the website counts an AMRAP by its rounds, never as sets', () => {
  it('an AMRAP-only log is rounds, not "0 of 0 sets"', () => {
    expect(amrapOnlyText(done([60_000, 120_000]))).toBe('2 rounds');
    expect(amrapOnlyText(amrapLog().log)).toBe('AMRAP');
    expect(logCountFacts(done([60_000]))).toEqual(['1 round']);
  });

  it('a log with no AMRAP is left as it was', () => {
    const { log } = amrapLog();
    const plain: WorkoutLogDoc = { ...log, blocks: [] };
    expect(amrapOnlyText(plain)).toBeNull();
    expect(logCountFacts(plain)).toEqual(['0 sets']);
  });

  it('history lists each scored AMRAP, own reps beside the score and without a key', () => {
    const log = done([60_000]);
    const [h] = amrapHistoryOf(log);
    expect(h).toMatchObject({ logId: log.id, rounds: 1, ownReps: false, label: 'AMRAP · 20 min' });
    expect(h!.key).not.toBeNull();
    const state = amrapBlockOf(log).amrap!.state!;
    const own = withAmrapState(log, { ...state, laps: state.laps.map((l) => ({ ...l, reps: [3, 10, 15] })) }, 1);
    expect(amrapHistoryOf(own)[0]).toMatchObject({ ownReps: true, key: null, rounds: 1 });
    expect(amrapHistoryOf({ ...log, status: 'in_progress' })).toEqual([]);
  });

  it('a duplicated workout keeps the AMRAP time and name', () => {
    let n = 0;
    const doc = amrapWorkout();
    const copy = duplicateWorkoutDoc(doc, () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`);
    expect(copy.blocks.map((b) => b.amrap)).toEqual(doc.blocks.map((b) => b.amrap));
  });
});

describe('the live view row under an AMRAP exercise', () => {
  it('has no "Set 1 ticked" line: an AMRAP is not a set', () => {
    const log = done([60_000]);
    const block = amrapBlockOf(log);
    const ex = block.exercises[0]!;
    const now = Date.parse(ex.sets[0]!.completedAt!) + 60_000;
    const units = { weight: 'lb', distance: 'mi' } as const;
    expect(tickNote(ex, 0, now, units)).toContain('ticked');
    expect(blockTickNote(block, ex, 0, now, units)).toBeNull();
    expect(blockTickNote({ ...block, amrap: undefined }, ex, 0, now, units)).toContain('ticked');
  });
});
