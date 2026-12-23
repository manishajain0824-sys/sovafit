import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REPEAT_MS, ignoreTick, repeatTap } from './done-guard';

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
