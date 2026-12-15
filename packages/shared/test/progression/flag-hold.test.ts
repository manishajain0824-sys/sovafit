import { describe, expect, it } from 'vitest';
import { flagHoldHint } from '../../src/progression/flag-hold';
import { CONTRAINDICATIONS, type ContraindicationRow } from '../../src/safety/contraindications';
import { nextSuggestion, type Prescription, type ProgressionSession } from '../../src/progression/progression';

const squat = { name: 'Barbell Squat', primaryMuscles: ['quadriceps'] };
const curl = { name: 'Barbell Curl', primaryMuscles: ['biceps'] };
const knee = { region: 'knee', side: 'L', type: 'pain', status: 'open', note: '' } as const;

describe('flag hold', () => {
  it.each([
    ['open knee pain, squat', squat, [knee], 'Weight held. Open Left knee pain: check this exercise with Vera'],
    ['open knee injury, squat', squat, [{ ...knee, type: 'injury' as const }], 'Weight held. Open Left knee injury: check this exercise with Vera'],
    ['open knee pain, curl', curl, [knee], null],
    ['resolved', squat, [{ ...knee, status: 'resolved' as const }], null],
    ['limitation', squat, [{ ...knee, type: 'limitation' as const }], null],
    ['General flag', squat, [{ ...knee, region: null }], null],
    ['no flags, unknown exercise', { name: 'Something New' }, [], null],
    ['unknown exercise', { name: 'Something New' }, [knee], 'Weight held. Open Left knee pain and this exercise is not checked: check it with Vera'],
  ])('%s', (_, exercise, flags, hint) => {
    expect(flagHoldHint(exercise, flags, 'Vera')).toBe(hint);
  });

  /** Changes one table row for the length of a check. */
  const withRow = (id: string, change: Partial<ContraindicationRow>, check: () => void) => {
    const row = CONTRAINDICATIONS.find((r) => r.id === id)!;
    const before = { ...row };
    Object.assign(row, change);
    try {
      check();
    } finally {
      Object.assign(row, before);
    }
  };
  const calfRaise = { name: 'Standing Calf Raises', primaryMuscles: ['calves'] };
  const ankle = { ...knee, region: 'ankle' } as const;
  const held = 'Weight held. Open Left ankle pain: check this exercise with Vera';

  it('holds on a "watch" row and on an "avoid" row', () => {
    expect(flagHoldHint(calfRaise, [ankle], 'Vera')).toBe(held);
    withRow('ankle', { level: 'avoid' }, () => expect(flagHoldHint(calfRaise, [ankle], 'Vera')).toBe(held));
  });

  it('holds as "not checked" when only an unsigned row matches', () => {
    withRow('ankle', { signedOff: false }, () =>
      expect(flagHoldHint(calfRaise, [ankle], 'Vera')).toBe('Weight held. Open Left ankle pain and this exercise is not checked: check it with Vera'),
    );
  });

  const session = (reps: number, kg: number): ProgressionSession => ({ sets: [{ setType: 'normal', completed: true, reps, weightKg: kg }] });
  const plan: Prescription = { trackingType: 'weight_reps', sets: [{ setType: 'normal', repsMin: 8, repsMax: 10, weightKg: null }] };

  it('turns an "up" into a hold, and leaves a "down" alone', () => {
    const up = [session(10, 60)];
    expect(nextSuggestion(up, plan, 'lower', 'kg')).toMatchObject({ change: 'up' });
    expect(nextSuggestion(up, plan, 'lower', 'kg', true)).toBeNull();
    expect(nextSuggestion([session(6, 60), session(6, 60)], plan, 'lower', 'kg', true)).toMatchObject({ change: 'down' });
  });
});
