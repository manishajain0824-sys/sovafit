import { describe, expect, it } from 'vitest';
import { STEP_MIN_MS, STEP_MS } from './logger-v2-transition';
import { dragShift, howToCount, mainButtonTitle, moveMs, releasedStep, stepShift, stepSpoken } from './recipe-steps';

describe('the Recipe Editor steps', () => {
  it('names the step the main button goes to, and saves on the last', () => {
    expect(mainButtonTitle(1, false)).toBe('Next: Ingredients');
    expect(mainButtonTitle(2, false)).toBe('Next: Instructions');
    expect(mainButtonTitle(3, false)).toBe('Save recipe');
    expect(mainButtonTitle(3, true)).toBe('Saving…');
  });
  it('reads each step aloud, done ones as done', () => {
    expect(stepSpoken(1, 2)).toBe('Step 1 of 3, Details, done');
    expect(stepSpoken(2, 2)).toBe('Step 2 of 3, Ingredients');
  });
  it('a clear swipe moves exactly one step and stops at both ends', () => {
    expect(releasedStep(1, -120, 5, -0.2)).toBe(2);
    expect(releasedStep(2, 120, 5, 0.2)).toBe(1);
    expect(releasedStep(1, 120, 5, 0.2)).toBe(1);
    expect(releasedStep(3, -300, 5, -2)).toBe(3);
  });
  it('a short or mostly vertical move stays on the step', () => {
    expect(releasedStep(2, -20, 2, -0.1)).toBe(2);
    expect(releasedStep(2, -80, 90, -1)).toBe(2);
  });
  it('the pages follow the finger, and hardly move where there is no step', () => {
    expect(stepShift(1, 390)).toBe(0);
    expect(stepShift(3, 390)).toBe(-780);
    expect(dragShift(2, 390, -100)).toBe(-490);
    expect(dragShift(1, 390, 100)).toBeLessThan(50);
    expect(dragShift(3, 390, -100)).toBeGreaterThan(-830);
  });
  it('the rest of a swipe is quicker than a whole move, never too quick', () => {
    expect(moveMs(0, -390, 390)).toBe(STEP_MS);
    expect(moveMs(-350, -390, 390)).toBe(STEP_MIN_MS);
    expect(moveMs(0, -780, 390)).toBe(STEP_MS);
    expect(moveMs(0, 0, 0)).toBe(STEP_MIN_MS);
  });
});

describe('the Instructions count', () => {
  it('shows what is used of 4,000', () => {
    expect(howToCount('')).toEqual({ shown: '0/4,000', spoken: '0 of 4,000 characters used' });
    expect(howToCount('x'.repeat(176)).shown).toBe('176/4,000');
    expect(howToCount('x'.repeat(4000)).shown).toBe('4,000/4,000');
  });
});
