import { describe, expect, it } from 'vitest';
import { withVersion } from './avatar-version';

describe('withVersion', () => {
  it('adds the profile change time so a replaced photo is fetched again', () => {
    expect(withVersion('https://x/a.webp?token=t', '2026-11-23T10:00:00Z')).toBe(`https://x/a.webp?token=t&v=${Date.parse('2026-11-23T10:00:00Z')}`);
    expect(withVersion('https://x/a.webp', null)).toBe('https://x/a.webp?v=0');
    expect(withVersion('https://x/a.webp', 'not a date')).toBe('https://x/a.webp?v=0');
  });
});
