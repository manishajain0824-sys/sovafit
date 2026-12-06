import { describe, expect, it } from 'vitest';
import { cardStatus, foldedSummary, isMissed, leadCardIndex } from './fold';
import type { CalendarItem } from './month-calendar';

const item = (over: Partial<CalendarItem> = {}): CalendarItem => ({ id: 'w', name: 'Knee strengthening', programName: null, logId: null, ...over });
const TODAY = '2026-12-04';
const texts = (s: { text: string }[]) => s.map((x) => x.text);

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

describe('cardStatus', () => {
  it('follows the card chips', () => {
    expect(cardStatus(item({ logId: 'l' }), TODAY, TODAY)).toBe('done');
    expect(cardStatus(item({ inProgress: true }), TODAY, TODAY)).toBe('in progress');
    // A past day's unfinished log stays Missed, as on the card.
    expect(cardStatus(item({ inProgress: true }), '2026-12-01', TODAY)).toBe('missed');
    expect(cardStatus(item({ swapped: true }), TODAY, TODAY)).toBe('swapped');
    expect(cardStatus(item(), '2026-12-08', TODAY)).toBe('to do');
  });
});

describe('leadCardIndex', () => {
  it('shows the first card that needs action, not a done one', () => {
    expect(leadCardIndex([item({ logId: 'a' }), item({ logId: 'b' }), item()], TODAY, TODAY)).toBe(2);
    expect(leadCardIndex([item({ logId: 'a' }), item({ inProgress: true }), item()], TODAY, TODAY)).toBe(1);
    expect(leadCardIndex([item({ logId: 'a' }), item(), item({ swapped: true })], '2026-12-01', TODAY)).toBe(1);
  });

  it('keeps schedule order between cards in the same state', () => {
    expect(leadCardIndex([item(), item()], TODAY, TODAY)).toBe(0);
    expect(leadCardIndex([item({ logId: 'a' }), item({ logId: 'b' })], TODAY, TODAY)).toBe(0);
    expect(leadCardIndex([], TODAY, TODAY)).toBe(-1);
  });
});

describe('foldedSummary', () => {
  it('counts the folded cards by state, most in need first', () => {
    expect(texts(foldedSummary([item({ logId: 'a' }), item(), item({ logId: 'b', addedByClient: true })], TODAY, TODAY))).toEqual(['1 to do', '2 done']);
    expect(foldedSummary([item({ logId: 'a' })], TODAY, TODAY)).toEqual([{ status: 'done', text: '1 done' }]);
  });

  it('says missed for a past day, swapped for a swap, in progress for a live log', () => {
    expect(texts(foldedSummary([item(), item({ swapped: true }), item({ logId: 'c' })], '2026-12-01', TODAY))).toEqual(['1 missed', '1 swapped', '1 done']);
    expect(texts(foldedSummary([item({ inProgress: true }), item()], TODAY, TODAY))).toEqual(['1 in progress', '1 to do']);
  });
});
