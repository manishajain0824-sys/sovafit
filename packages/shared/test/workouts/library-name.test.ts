import { describe, expect, it } from 'vitest';
import { clientCopyName, libraryNameKey, libraryNameTaken, loggedCopyName } from '../../src/workouts/library-name';

describe('Save to Library names', () => {
  it('compares names ignoring case and extra spaces', () => {
    expect(libraryNameKey('  Monday   Upper ')).toBe('monday upper');
    expect(libraryNameTaken('monday upper', ['Legs', 'Monday Upper'])).toBe(true);
    expect(libraryNameTaken('Monday Upper 2', ['Monday Upper'])).toBe(false);
    expect(libraryNameTaken('Anything', [])).toBe(false);
  });

  it('offers "<name> (<first name>, <day>)" on a clash, like a program day copy', () => {
    expect(clientCopyName('Monday Upper', 'Vera', '2026-11-20')).toBe('Monday Upper (Vera, Fri 20 Nov)');
    expect(clientCopyName('  Monday Upper ', ' ', '2026-11-20')).toBe('Monday Upper (Fri 20 Nov)');
  });

  it('shortens a long name so the result fits 100 characters', () => {
    const long = `${'Upper body push and pull '.repeat(5)}day`;
    const out = clientCopyName(long, 'Vera', '2026-11-20');
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out.endsWith(' (Vera, Fri 20 Nov)')).toBe(true);
  });
});

describe('loggedCopyName', () => {
  it('says the copy is what was done', () => {
    expect(loggedCopyName('Monday Upper', 'Vera', '2026-12-07')).toBe('Monday Upper (Vera, Mon 7 Dec, as done)');
    expect(loggedCopyName('Monday Upper', ' ', '2026-12-07')).toBe('Monday Upper (Mon 7 Dec, as done)');
    expect(loggedCopyName('x'.repeat(100), 'Vera', '2026-12-07')).toHaveLength(100);
  });
});
