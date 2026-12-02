import { describe, expect, it } from 'vitest';
import { nextScale, splitsWord } from './fit-name';

describe('exercise names never split a word', () => {
  it('finds a mid-word break', () => {
    expect(splitsWord('Dumbbell Bench Press', [{ text: 'Dumbbel' }, { text: 'l Bench Press' }])).toBe(true);
  });
  it('whole-word breaks are fine (the space may end the line)', () => {
    expect(splitsWord('Dumbbell Bench Press', [{ text: 'Dumbbell ' }, { text: 'Bench Press' }])).toBe(false);
    expect(splitsWord('Close-Grip Front Lat Pulldown', [{ text: 'Close-' }, { text: 'Grip Front Lat ' }, { text: 'Pulldown' }])).toBe(false);
    expect(splitsWord('Squat', [{ text: 'Squat' }])).toBe(false);
  });
  it('shrinks in 8% steps down to the floor, then stops', () => {
    expect(nextScale(1, 0.7)).toBe(0.92);
    expect(nextScale(0.74, 0.7)).toBe(0.7);
    expect(nextScale(0.7, 0.7)).toBeNull();
  });
});
