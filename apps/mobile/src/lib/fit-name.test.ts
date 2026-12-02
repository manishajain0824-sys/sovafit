import { describe, expect, it } from 'vitest';
import { fitKey, nextScale, splitsWord } from './fit-name';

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
  it('slashes, brackets and dashes are legal breaks too', () => {
    expect(splitsWord('Wide/Neutral Grip Row', [{ text: 'Wide/' }, { text: 'Neutral Grip Row' }])).toBe(false);
    expect(splitsWord('Curl (Hammer Grip)', [{ text: 'Curl' }, { text: '(Hammer Grip)' }])).toBe(false);
    expect(splitsWord('Row (Cable) Wide', [{ text: 'Row (Cable)' }, { text: ' Wide' }])).toBe(false);
    expect(splitsWord('Push–Pull Combo', [{ text: 'Push–' }, { text: 'Pull Combo' }])).toBe(false);
    // Still a split inside a word next to them.
    expect(splitsWord('Wide/Neutral', [{ text: 'Wide/Neu' }, { text: 'tral' }])).toBe(true);
  });
  it('the fit resets with the name, size, lines or the system text size', () => {
    const k = fitKey('Squat', 18, 3, 1);
    expect(fitKey('Squat', 18, 3, 1)).toBe(k);
    for (const other of [fitKey('Deadlift', 18, 3, 1), fitKey('Squat', 16.5, 3, 1), fitKey('Squat', 18, 2, 1), fitKey('Squat', 18, 3, 1.3)]) expect(other).not.toBe(k);
  });
});
