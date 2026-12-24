import { describe, expect, it } from 'vitest';
import { doneSummary } from './calendar-item';

describe('doneSummary', () => {
  it('says how many exercises and how long', () => {
    expect(doneSummary(4, 24 * 60)).toBe('4 exercises · 24 min');
    expect(doneSummary(1, 60 * 60)).toBe('1 exercise · 1 h');
  });
  it('leaves out what is not known', () => {
    expect(doneSummary(0, 24 * 60)).toBe('24 min');
    expect(doneSummary(4, undefined)).toBe('4 exercises');
  });
});
