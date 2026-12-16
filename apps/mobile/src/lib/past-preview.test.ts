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
});
