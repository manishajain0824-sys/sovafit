import { describe, expect, it } from 'vitest';
import { WorkoutDoc } from '@caltracker/shared';
import { sampleLog } from './log-fixtures';
import { plannedFromLog } from './past-preview';

describe('plannedFromLog', () => {
  const log = sampleLog({ status: 'completed', finishedAt: '2026-11-05T09:40:00.000Z', notes: 'Keep it slow' });
  const planned = plannedFromLog(log, 'UTC');

  it('is a valid planned workout carrying the log name, notes, exercises and targets (not what was done)', () => {
    const doc = WorkoutDoc.parse(planned.doc);
    expect(doc.name).toBe('Upper A');
    expect(doc.notes).toBe('Keep it slow');
    const set = doc.blocks[0].exercises[0].sets[0];
    expect(set).toMatchObject({ targetRepsMin: 8, targetRepsMax: 10, targetWeightKg: 60, restSeconds: 90 });
  });

  it('sits on the day it was finished, with no program', () => {
    expect(planned.scheduledOn).toBe('2026-11-05');
    expect(planned.programName).toBeNull();
    expect(planned.programDay).toBeNull();
  });

  it('shows only what doing it again copies: exercises done and still usable, and their sections', () => {
    const block = log.blocks[0]!;
    const done = block.exercises[0]!;
    const undone = { ...done, id: 'e-undone', exerciseId: 'x-undone', sets: done.sets.map((s) => ({ ...s, completedAt: null })) };
    const gone = { ...done, id: 'e-gone', exerciseId: 'x-gone' };
    const past = {
      ...log,
      sections: [{ id: 'main', name: 'Main' }, { id: 'finisher', name: 'Finisher' }],
      blocks: [
        { ...block, sectionId: 'main', kind: 'superset' as const, exercises: [done, undone] },
        { ...block, id: 'b-finisher', sectionId: 'finisher', exercises: [undone, gone] },
      ],
    };
    const { doc } = plannedFromLog(past, 'UTC', (id) => id !== 'x-gone');
    expect(doc.blocks.map((b) => [b.kind, b.exercises.map((e) => e.id)])).toEqual([['straight', [done.id]]]);
    expect(doc.sections.map((s) => s.name)).toEqual(['Main']);
  });
});
