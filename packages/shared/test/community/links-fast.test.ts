import { describe, expect, it } from 'vitest';
import { clampLines, splitLinks } from '../../src';

describe('regex-free trimming stays linear', () => {
  it('splitLinks trims trailing punctuation, fast on long runs', () => {
    expect(splitLinks('see https://a.com/x?!.')).toEqual([
      { kind: 'text', text: 'see ' },
      { kind: 'link', text: 'https://a.com/x', href: 'https://a.com/x' },
      { kind: 'text', text: '?!.' },
    ]);
    const started = Date.now();
    splitLinks(`https://a.com/${'!'.repeat(100_000)}x`);
    expect(Date.now() - started).toBeLessThan(1000);
  });
  it('clampLines drops a dangling comma and is fast on long whitespace', () => {
    expect(clampLines(['one two three,', 'x', 'y', 'z', 'w'], 1, ' more')?.endsWith(',')).toBe(false);
    const started = Date.now();
    clampLines(['a', ` ${' '.repeat(100_000)}b`, 'c', 'd', 'e', 'f']);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
