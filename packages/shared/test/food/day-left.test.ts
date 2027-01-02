import { describe, expect, it } from 'vitest';
import { dayLeft, leftList } from '../../src/food/day-left';

const goal = { kcal: 1718, protein: 163, carbs: 190, fat: 57 };
const planned = { kcal: 826, protein: 42, carbs: 138, fat: 36 };
const salmon = { kcal: 490, protein: 42, carbs: 40, fat: 18 };
const none = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

describe('dayLeft', () => {
  it('counts goal minus planned minus picks, in whole numbers', () => {
    const r = dayLeft(goal, planned, none)!;
    expect(r.items.map((i) => [i.key, i.left, i.status])).toEqual([
      ['kcal', 892, 'ok'],
      ['protein', 121, 'ok'],
      ['carbs', 52, 'ok'],
      ['fat', 21, 'ok'],
    ]);
    expect(r.close).toEqual([]);
    expect(r.over).toEqual([]);
    expect(r.usedShare).toBeCloseTo(826 / 1718);
  });

  it('is close at 10% or less left', () => {
    const r = dayLeft(goal, planned, salmon)!;
    expect(r.close.map((i) => i.key)).toEqual(['carbs', 'fat']);
    expect(r.over).toEqual([]);
  });

  it('treats exactly 10% and exactly 0 left as close, just above 10% as ok', () => {
    const g = { kcal: 1000, protein: null, carbs: null, fat: null };
    const at = (kcal: number) => dayLeft(g, { ...none, kcal }, none)!.items[0]!.status;
    expect(at(899)).toBe('ok');
    expect(at(900)).toBe('close');
    expect(at(1000)).toBe('close');
    expect(at(1001)).toBe('over');
  });

  it('names what is over and fills the bar', () => {
    const two = { kcal: 980, protein: 84, carbs: 80, fat: 36 };
    const r = dayLeft(goal, planned, two)!;
    expect(r.over.map((i) => [i.key, i.left])).toEqual([['kcal', -88], ['carbs', -28], ['fat', -15]]);
    expect(r.usedShare).toBe(1);
  });

  it('skips a gram goal that is not set', () => {
    const r = dayLeft({ kcal: 2000, protein: 0, carbs: null, fat: null }, planned, none)!;
    expect(r.items.map((i) => i.key)).toEqual(['kcal']);
  });

  it('gives nothing without a calorie goal', () => {
    expect(dayLeft(null, planned, none)).toBeNull();
    expect(dayLeft({ kcal: null, protein: 100, carbs: null, fat: null }, planned, none)).toBeNull();
  });
});

describe('leftList', () => {
  it('lists amounts in words', () => {
    const two = { kcal: 980, protein: 84, carbs: 80, fat: 36 };
    expect(leftList(dayLeft(goal, planned, two)!.over)).toBe('88 kcal, 28 g carbs and 15 g fat');
    expect(leftList(dayLeft(goal, planned, salmon)!.close)).toBe('12 g carbs and 3 g fat');
    expect(leftList(dayLeft(goal, planned, none)!.items.slice(0, 1))).toBe('892 kcal');
  });
});
