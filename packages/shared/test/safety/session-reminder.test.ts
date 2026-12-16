import { describe, expect, it } from 'vitest';
import { sessionReminders } from '../../src/safety/session-reminder';

const knee = { region: 'knee', type: 'pain', status: 'open' } as const;
const squat = { name: 'Barbell Squat', primaryMuscles: ['quadriceps'] };
const curl = { name: 'Barbell Curl', primaryMuscles: ['biceps'] };
const kinds = (...a: Parameters<typeof sessionReminders>) => sessionReminders(...a).map((r) => r.kind);

describe('sessionReminders', () => {
  it('flags an exercise that works the flagged area', () => {
    expect(sessionReminders(squat, [knee])).toEqual([{ kind: 'same_area', flag: knee }]);
  });
  it('is quiet for a recognised exercise elsewhere, a resolved flag or a limitation', () => {
    expect(kinds(curl, [knee])).toEqual([]);
    expect(kinds(squat, [{ ...knee, status: 'resolved' }])).toEqual([]);
    expect(kinds(squat, [{ ...knee, type: 'limitation' }])).toEqual([]);
  });
  it('says not checked for an unrecognised exercise or unread muscles, never nothing', () => {
    expect(kinds({ name: 'Mystery Drill', primaryMuscles: [] }, [knee])).toEqual(['not_checked']);
    expect(kinds(curl, [knee], false)).toEqual(['not_checked']);
    expect(kinds(squat, [knee], false)).toEqual(['same_area']);
  });
});
