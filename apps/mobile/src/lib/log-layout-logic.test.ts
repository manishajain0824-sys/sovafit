import { describe, expect, it } from 'vitest';
import { LOG_COLUMN_TABLET, LOG_SPLIT_MAX_WIDTH, PHONE_LOG_LAYOUT, lastColumnWidth, logColumns, logLayoutFor, noteCard } from './log-layout-logic';

describe('logLayoutFor', () => {
  it('keeps the phone layout as it was on every iPhone (the app is upright-only on iPhone)', () => {
    for (const [w, h] of [
      [375, 667],
      [390, 844],
      [440, 956],
    ] as const) {
      expect(logLayoutFor(w, h)).toEqual({ ...PHONE_LOG_LAYOUT, columns: logColumns(PHONE_LOG_LAYOUT, w) });
    }
    expect(PHONE_LOG_LAYOUT).toMatchObject({ split: false, maxWidth: 480, column: 480, box: 54, number: 24, name: 24, demo: 64, slimDemo: 48 });
  });

  it('uses the phone layout in a narrow iPad Split View or Slide Over window', () => {
    expect(logLayoutFor(375, 1180).tablet).toBe(false);
    expect(logLayoutFor(504, 834)).toMatchObject({ tablet: false, box: 54, maxWidth: 480 });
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
    expect(noteCard({ notes: [{ text: 'Go a bit heavier today' }, { text: 'Slow on the way down' }], last: 'Last: 55 lb × 10', lastLoaded: true })).toEqual({
      notes: [{ text: 'Go a bit heavier today' }, { text: 'Slow on the way down' }],
      lastTime: 'Last time: 55 lb × 10',
    });
  });

  it('says "first time" only once last results loaded with no history, and drops blank notes', () => {
    expect(noteCard({ notes: [{ text: null }, { text: '  ' }], last: null, lastLoaded: true })).toEqual({ notes: [], lastTime: 'Last time: first time' });
  });

  it('never claims "first time" while last results load or after they failed (offline)', () => {
    // Loading and failed look the same here: not loaded, so no last-time line at all.
    expect(noteCard({ notes: [], last: null, lastLoaded: false })).toBeNull();
    expect(noteCard({ notes: [{ text: 'Slow down' }], last: null, lastLoaded: false })).toEqual({ notes: [{ text: 'Slow down' }], lastTime: null });
  });

  it('covers every last-results state', () => {
    const line = (last: string | null, lastLoaded: boolean) => noteCard({ notes: [{ text: 'n' }], last, lastLoaded })?.lastTime ?? null;
    expect(line(null, false)).toBeNull(); // loading
    expect(line(null, false)).toBeNull(); // failed: stays not loaded
    expect(line(null, true)).toBe('Last time: first time'); // loaded, no history
    expect(line('Last: 15 lb × 10', true)).toBe('Last time: 15 lb × 10'); // loaded, with a result
  });

  it('on a superset: each exercise’s note with its number and name, no last-time line', () => {
    const card = noteCard({ notes: [{ text: null }, { text: 'Toes up', exerciseIndex: 1, name: 'Calf Raise' }], last: null, lastLoaded: true, showLast: false });
    expect(card).toEqual({ notes: [{ text: 'Toes up', exerciseIndex: 1, name: 'Calf Raise' }], lastTime: null });
    expect(noteCard({ notes: [{ text: null, exerciseIndex: 0, name: 'Leg Extensions' }], last: null, lastLoaded: true, showLast: false })).toBeNull();
  });
});

describe('columns and the LAST TIME column', () => {
  it('carries its columns, matching logColumns', () => {
    const l = logLayoutFor(1210, 834);
    expect(l.columns).toEqual(logColumns(l, 1210));
    expect(logLayoutFor(834, 1210).columns.left).toBe(720);
    expect(logLayoutFor(390, 844).columns.inner).toBe(358);
  });

  it('keeps the phone’s 66 pt at any text size, grows on iPad with the text', () => {
    const phone = logLayoutFor(390, 844);
    expect(lastColumnWidth(phone, 1.3, 1.27)).toBe(66);
    const pad = logLayoutFor(834, 1210);
    expect(lastColumnWidth(pad, 1, 1.27)).toBe(88);
    expect(lastColumnWidth(pad, 1.2, 1.27)).toBe(106);
    expect(lastColumnWidth(pad, 2, 1.27)).toBe(112);
  });
});
