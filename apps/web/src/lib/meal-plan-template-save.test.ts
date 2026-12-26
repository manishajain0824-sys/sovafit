import { describe, expect, it } from 'vitest';
import { DEFAULT_WEEK_INPUTS, dayTargetsForSave, dayTargetsValid, inputsFromSaved } from './meal-plan-week';
describe('a template with Daily calories empty', () => {
  it('sends a valid day_targets with daily_kcal null, so Save stays on', () => {
    const t = dayTargetsForSave({ clientCount: 0, inputs: DEFAULT_WEEK_INPUTS, dailyKcal: null, clientHasGoal: false, matchesHers: false, belowMinimumOpen: false, hadSavedInputs: false });
    expect(t).toMatchObject({ daily_kcal: null });
    expect(dayTargetsValid(t)).toBe(true);
  });
  it('reopens with Daily calories empty (daily_kcal null), no NaN', () => {
    const saved = inputsFromSaved({ pattern: 'zigzag', high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: null });
    expect(saved?.dailyText).toBeNull();
    expect(saved?.inputs.pattern).toBe('zigzag');
  });
});
