import { describe, expect, it } from 'vitest';
import {
  DRAG_START,
  dragOffset,
  isHorizontalDrag,
  keyTarget,
  nextAction,
  nextLabel,
  settleStep,
} from './follow-steps';

const NAMES = ['Assess', 'Program', 'Track', 'Adapt', 'Grow'];

describe('keyTarget', () => {
  it('moves with the arrows and wraps round', () => {
    expect(keyTarget('ArrowRight', 0, 5)).toBe(1);
    expect(keyTarget('ArrowRight', 4, 5)).toBe(0);
    expect(keyTarget('ArrowLeft', 0, 5)).toBe(4);
    expect(keyTarget('ArrowLeft', 3, 5)).toBe(2);
  });
  it('Home and End jump to the ends; other keys do nothing', () => {
    expect(keyTarget('Home', 3, 5)).toBe(0);
    expect(keyTarget('End', 1, 5)).toBe(4);
    expect(keyTarget('Tab', 1, 5)).toBeNull();
    expect(keyTarget('Enter', 1, 5)).toBeNull();
  });
});

describe('nextLabel and nextAction', () => {
  it('names the next step, then offers Start again on the last', () => {
    expect(nextLabel(0, NAMES)).toBe('Next: Program');
    expect(nextLabel(3, NAMES)).toBe('Next: Grow');
    expect(nextLabel(4, NAMES)).toBe('Start again');
  });
  it('Next goes forward; Start again goes to the first step and clears the ticks', () => {
    expect(nextAction(1, 5)).toEqual({ step: 2, reset: false });
    expect(nextAction(4, 5)).toEqual({ step: 0, reset: true });
  });
});

describe('isHorizontalDrag', () => {
  it('needs a few pixels and more across than down', () => {
    expect(isHorizontalDrag(DRAG_START - 1, 0)).toBe(false);
    expect(isHorizontalDrag(-20, 5)).toBe(true);
    expect(isHorizontalDrag(20, 25)).toBe(false);
  });
});

describe('dragOffset', () => {
  it('follows the finger, but pulls back at the first and last step', () => {
    expect(dragOffset(100, 2, 5)).toBe(100);
    expect(dragOffset(100, 0, 5)).toBe(25);
    expect(dragOffset(-100, 4, 5)).toBe(-25);
    expect(dragOffset(-100, 0, 5)).toBe(-100);
  });
});

describe('settleStep', () => {
  const base = { width: 300, current: 2, count: 5, elapsedMs: 600 };
  it('a small nudge stays', () => {
    expect(settleStep({ ...base, dx: -30 })).toBe(2);
    expect(settleStep({ ...base, dx: 50 })).toBe(2);
  });
  it('a long drag moves one step; left is forward', () => {
    expect(settleStep({ ...base, dx: -100 })).toBe(3);
    expect(settleStep({ ...base, dx: 100 })).toBe(1);
  });
  it('a quick flick moves one step even when short', () => {
    expect(settleStep({ ...base, dx: -40, elapsedMs: 100 })).toBe(3);
  });
  it('never leaves the ends', () => {
    expect(settleStep({ ...base, current: 0, dx: 200 })).toBe(0);
    expect(settleStep({ ...base, current: 4, dx: -200 })).toBe(4);
  });
  it('a cancelled gesture stays', () => {
    expect(settleStep({ ...base, dx: -200, cancelled: true })).toBe(2);
  });
});
