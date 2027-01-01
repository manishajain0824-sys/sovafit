import { describe, expect, it } from 'vitest';
import { goalAt, goalErrors, goalOf, goalTyped, settleGoal, type GoalDraft } from './daily-calories-draft';

const saved = { calories: 1550, protein: 155, carbs: 138, fat: 42 };
const type = (d: GoalDraft | null, key: Parameters<typeof goalTyped>[2], ...texts: string[]) => texts.reduce<GoalDraft | null>((x, t) => goalTyped(x, saved, key, t), d);

describe('the daily calories being edited', () => {
  it('starts as the saved numbers and is nothing again when it returns to them', () => {
    expect(goalOf(null, saved)).toEqual(saved);
    const up = goalAt(null, saved, 1650);
    expect(goalOf(up, saved)).toEqual({ calories: 1650, protein: 155, carbs: 153, fat: 47 });
    expect(up?.text).toEqual({ calories: '1650', protein: '155', carbs: '153', fat: '47' });
    expect(goalAt(up, saved, 1550)).toBeNull();
  });
  it('typed calories share the change; half-typed numbers do not wear the grams down', () => {
    expect(goalOf(type(null, 'calories', '1', '16', '165', '1650'), saved)).toEqual(goalOf(goalAt(null, saved, 1650), saved));
    expect(type(null, 'calories', '155', '1550')).toBeNull();
  });
  it('typed grams move the calories, and the level then keeps the typed proportion', () => {
    const d = type(null, 'protein', '16', '165');
    expect(goalOf(d, saved)).toEqual({ calories: 1590, protein: 165, carbs: 138, fat: 42 });
    expect(type(d, 'protein', '155')).toBeNull();
    expect(goalOf(goalAt(d, saved, 1690), saved).protein).toBe(165);
    expect(goalOf(goalAt(goalAt(d, saved, 1690), saved, 1590), saved)).toEqual(goalOf(d, saved));
  });
  it('an unreadable or too large number is an error, and the last good number stays', () => {
    const d = type(null, 'calories', '1650', '');
    expect(goalErrors(d).calories).toBe('Calories can be 0 to 10,000.');
    expect(goalOf(d, saved).calories).toBe(1650);
    expect(goalErrors(type(null, 'fat', '1001')).fat).toBe('Fat can be 0 to 1,000 g.');
    expect(goalErrors(type(null, 'calories', '1650.5')).calories).toBeTruthy();
    expect(goalErrors(null)).toEqual({});
    expect(settleGoal(d, saved)?.text.calories).toBe('1650');
    expect(settleGoal(type(null, 'calories', ''), saved)).toBeNull();
  });
  it('keeps a typed number for the ends of the level, so a drag away does not change its scale', () => {
    const d = type(null, 'calories', '3000');
    expect(d?.typed).toBe(3000);
    expect(goalAt(d, saved, 2000)?.typed).toBe(3000);
  });
});
