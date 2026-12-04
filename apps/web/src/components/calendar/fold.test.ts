import { describe, expect, it } from 'vitest';
import { foldedSummary, isMissed } from './fold';
import type { CalendarItem } from './month-calendar';

const item = (over: Partial<CalendarItem> = {}): CalendarItem => ({ id: 'w', name: 'Knee strengthening', programName: null, logId: null, ...over });
const TODAY = '2026-12-04';

describe('isMissed', () => {
  it('is a planned workout whose day has passed with no finished log', () => {
    expect(isMissed(item(), '2026-12-02', TODAY)).toBe(true);
    expect(isMissed(item(), TODAY, TODAY)).toBe(false);
    expect(isMissed(item({ logId: 'l' }), '2026-12-02', TODAY)).toBe(false);
    expect(isMissed(item({ swapped: true }), '2026-12-02', TODAY)).toBe(false);
    expect(isMissed(item({ swappedFor: 'B' }), '2026-12-02', TODAY)).toBe(false);
    // Before the viewer's today is known, nothing is called missed.
    expect(isMissed(item(), '2026-12-02', null)).toBe(false);
  });
});

describe('foldedSummary', () => {
  it('counts the folded cards by state, done first', () => {
    expect(foldedSummary([item({ logId: 'a' }), item(), item({ logId: 'b', addedByClient: true })], TODAY, TODAY)).toEqual(['2 done', '1 to do']);
  });

  it('says missed for a past day, and swapped for a swap', () => {
    expect(foldedSummary([item(), item({ swapped: true }), item({ logId: 'c' })], '2026-12-01', TODAY)).toEqual(['1 done', '1 missed', '1 swapped']);
  });

  it('is one state for one card', () => {
    expect(foldedSummary([item({ logId: 'c', addedByClient: true })], '2026-12-02', TODAY)).toEqual(['1 done']);
    expect(foldedSummary([item()], '2026-12-08', TODAY)).toEqual(['1 to do']);
  });
});
