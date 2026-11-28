import { describe, expect, it } from 'vitest';
import { LOG_COLUMN_TABLET, LOG_SPLIT_MAX_WIDTH, PHONE_LOG_LAYOUT, logColumns, logLayoutFor, noteCard } from './log-layout-logic';

describe('logLayoutFor', () => {
  it('keeps the phone layout as it was on every iPhone (the app is upright-only on iPhone)', () => {
    for (const [w, h] of [
      [375, 667],
      [390, 844],
      [440, 956],
    ] as const) {
      expect(logLayoutFor(w, h)).toBe(PHONE_LOG_LAYOUT);
    }
    expect(PHONE_LOG_LAYOUT).toMatchObject({ split: false, maxWidth: 480, column: 480, box: 54, number: 24, name: 24, demo: 64, slimDemo: 48 });
  });

  it('uses the phone layout in a narrow iPad Split View or Slide Over window', () => {
    expect(logLayoutFor(375, 1180)).toBe(PHONE_LOG_LAYOUT);
    expect(logLayoutFor(504, 834)).toBe(PHONE_LOG_LAYOUT);
  });

  it('gives an upright iPad one wider centred column with bigger boxes', () => {
    const l = logLayoutFor(834, 1210);
    expect(l).toMatchObject({ tablet: true, split: false, maxWidth: LOG_COLUMN_TABLET });
    expect(l.box).toBeGreaterThan(PHONE_LOG_LAYOUT.box);
    expect(l.number).toBeGreaterThan(PHONE_LOG_LAYOUT.number);
  });

  it('splits into two columns on an iPad held sideways', () => {
    expect(logLayoutFor(1210, 834)).toMatchObject({ split: true, maxWidth: LOG_SPLIT_MAX_WIDTH, column: LOG_COLUMN_TABLET });
    expect(logLayoutFor(1180, 820).split).toBe(true);
    expect(logLayoutFor(1376, 1032).split).toBe(true);
  });

  it('stays one column when a sideways window is too narrow for two (a Split View half)', () => {
    expect(logLayoutFor(694, 834)).toMatchObject({ tablet: true, split: false });
    expect(logLayoutFor(1024, 1366).split).toBe(false);
  });
});

describe('logColumns', () => {
  it('is the one column on a phone and an upright iPad', () => {
    expect(logColumns(PHONE_LOG_LAYOUT, 390)).toEqual({ inner: 358, left: 358, right: 358 });
    expect(logColumns(logLayoutFor(834, 1210), 834)).toEqual({ inner: 720, left: 720, right: 720 });
  });

  it('gives the sets the wider column on a sideways iPad, both inside the page', () => {
    const l = logLayoutFor(1210, 834);
    const c = logColumns(l, 1210);
    expect(c.inner).toBe(LOG_SPLIT_MAX_WIDTH);
    expect(c.left + l.columnGap + c.right).toBe(c.inner);
    expect(c.right).toBeGreaterThan(c.left);
    expect(c.right).toBeGreaterThanOrEqual(600);
  });
});

describe('noteCard', () => {
  it('holds the coach notes and the last time', () => {
    expect(noteCard({ workoutNote: 'Go a bit heavier today', exerciseNote: 'Slow on the way down', lastLine: 'Last: 55 lb × 10' })).toEqual({
      notes: ['Go a bit heavier today', 'Slow on the way down'],
      lastTime: 'Last time: 55 lb × 10',
    });
  });

  it('shows only the last time without a coach note, and nothing without either', () => {
    expect(noteCard({ workoutNote: null, exerciseNote: '  ', lastLine: 'Last: 10 reps' })).toEqual({ notes: [], lastTime: 'Last time: 10 reps' });
    expect(noteCard({ workoutNote: null, exerciseNote: null, lastLine: null })).toBeNull();
  });

  it('works without a last time', () => {
    expect(noteCard({ workoutNote: null, exerciseNote: 'Knee over the 2nd toe', lastLine: null })).toEqual({ notes: ['Knee over the 2nd toe'], lastTime: null });
  });
});
