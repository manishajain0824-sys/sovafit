import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REPEAT_MS, ignoreTick, repeatTap, tickWithTap } from './done-guard';

describe('ignoreTick', () => {
  it('ignores a second tap on the same row within the moment, not another row or later', () => {
    const last = { setId: 'a', at: 1000 };
    expect(ignoreTick(null, 'a', 1000)).toBe(false);
    expect(ignoreTick(last, 'a', 1000 + REPEAT_MS - 1)).toBe(true);
    expect(ignoreTick(last, 'b', 1001)).toBe(false);
    expect(ignoreTick(last, 'a', 1000 + REPEAT_MS)).toBe(false);
  });
});

describe('repeatTap (Add set, Add round and Drop set)', () => {
  it('lets the first tap through and ignores a second on the same button within the moment', () => {
    const ref = { current: null as import('./done-guard').LastDone };
    expect(repeatTap(ref, 'add:ex1', 1000)).toBe(false);
    expect(repeatTap(ref, 'add:ex1', 1000 + REPEAT_MS - 1)).toBe(true);
  });
  it('allows another button or exercise, and the same one after the moment', () => {
    const ref = { current: null as import('./done-guard').LastDone };
    repeatTap(ref, 'add:ex1', 1000);
    expect(repeatTap(ref, 'add:ex2', 1100)).toBe(false);
    expect(repeatTap(ref, 'drop:ex2', 1200)).toBe(false);
    expect(repeatTap(ref, 'drop:ex2', 1200 + REPEAT_MS)).toBe(false);
  });
  it('an ignored tap does not extend the moment', () => {
    const ref = { current: null as import('./done-guard').LastDone };
    repeatTap(ref, 'add:ex1', 1000);
    repeatTap(ref, 'add:ex1', 1400);
    expect(repeatTap(ref, 'add:ex1', 1000 + REPEAT_MS)).toBe(false);
  });
});

describe('the logging screen uses the repeat-tap guard on its four add buttons', () => {
  it('Add set, Add round, Drop set and the multi-drop each check repeatTap first', () => {
    const src = readFileSync(new URL('../app/(app)/log/[id]/index.tsx', import.meta.url), 'utf8');
    for (const key of ['`drop:', '`drops:', '`add:', '`round:']) expect(src).toContain(`repeatTap(lastAdd, ${key}`);
  });
});

describe('tickWithTap (the ✓’s touch buzz)', () => {
  type Log = { done: number; ready: boolean };
  const tick = (l: Log): Log => (l.ready ? { ...l, done: l.done + 1 } : l);
  const setUp = (shown: Log, saved: boolean) => {
    const order: string[] = [];
    const run = tickWithTap({
      shown,
      edit: tick,
      count: (l) => l.done,
      save: () => {
        order.push('save');
        return Promise.resolve(saved).then((ok) => (order.push('saved'), ok));
      },
      tap: () => void order.push('buzz'),
    });
    return { order, run };
  };

  it('buzzes with the press, before the save starts, and only once', async () => {
    const { order, run } = setUp({ done: 0, ready: true }, true);
    expect(order).toEqual(['buzz', 'save']);
    await run;
    expect(order).toEqual(['buzz', 'save', 'saved']);
  });
  it('a number typed a moment ago is not on screen yet: buzzes once it is ticked', async () => {
    const { order, run } = setUp({ done: 0, ready: false }, true);
    await run;
    expect(order).toEqual(['save', 'saved', 'buzz']);
  });
  it('a set that can’t be ticked never buzzes', async () => {
    const { order, run } = setUp({ done: 0, ready: false }, false);
    await run;
    expect(order).toEqual(['save', 'saved']);
  });
});

describe('where the buzz sits on the screens', () => {
  const read = (p: string) => readFileSync(new URL(`../app/(app)/${p}`, import.meta.url), 'utf8');
  it('both ✓ buttons (a set, a superset line) use tickWithTap', () => {
    const src = read('log/[id]/index.tsx');
    for (const at of ['onTick: (row) => {', 'onTickLine: (entries, done) => {']) {
      const from = src.indexOf(at);
      expect(from).toBeGreaterThan(-1);
      const indent = src.slice(src.lastIndexOf('\n', from), from);
      const body = src.slice(from, src.indexOf(`${indent}},`, from));
      expect(body).toContain('tickNow(');
      expect(body).not.toContain('tapHaptic');
    }
  });
  it('a day buzzes when it is picked up, not when it can’t be moved', () => {
    const src = read('(tabs)/workouts.tsx');
    const pick = src.slice(src.indexOf('const lift = ('), src.indexOf('pickUp(date);'));
    expect(pick.indexOf('dragBlock(')).toBeGreaterThan(-1);
    expect(pick.indexOf('tapHaptic()')).toBeGreaterThan(pick.indexOf('dragBlock('));
    expect(src).toContain('() => lift(d.date)'); // the day's press and hold goes through it
    expect(src).not.toContain('() => pickUp(d.date)');
  });
});
