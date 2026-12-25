import { describe, expect, it } from 'vitest';
import { pillsBelow } from './pills-fit';

describe('pillsBelow', () => {
  const base = { header: 300, title: 40, markAll: 70, gap: 8 };
  it('beside when they fit with Mark all', () => expect(pillsBelow({ ...base, pills: 120 })).toBe(false));
  it('below when they do not', () => expect(pillsBelow({ ...base, pills: 200 })).toBe(true));
  it('fits exactly: beside', () => expect(pillsBelow({ ...base, pills: 300 - 40 - 70 - 3 * 8 })).toBe(false));
  it('one point over, counting all three gaps: below', () => expect(pillsBelow({ ...base, pills: 300 - 40 - 70 - 3 * 8 + 1 })).toBe(true));
  it('without Mark all there are two gaps', () => expect(pillsBelow({ ...base, markAll: 0, pills: 300 - 40 - 2 * 8 })).toBe(false));
  it('not measured yet: beside', () => expect(pillsBelow({ ...base, header: 0, pills: 500 })).toBe(false));
  it('no pills: nothing to move', () => expect(pillsBelow({ ...base, pills: 0 })).toBe(false));
});
