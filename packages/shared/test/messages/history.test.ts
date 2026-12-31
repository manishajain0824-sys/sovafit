import { describe, expect, it } from 'vitest';
import { catchUpHistory, earlierHistory, liveHistory, startHistory } from '../../src/messages/history';

const msg = (n: number, over: { editedAt?: string } = {}) => ({ id: `m${n}`, createdAt: new Date(Date.UTC(2026, 11, 26, 10, n)).toISOString(), ...over });
const page = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(from + i));
const ids = (h: { messages: { id: string }[] }) => h.messages.map((m) => Number(m.id.slice(1)));

describe('startHistory', () => {
  it('has earlier messages only after a full page', () => {
    expect(startHistory(page(1, 3), 3).hasMore).toBe(true);
    expect(startHistory(page(1, 2), 3).hasMore).toBe(false);
  });
});

describe('catchUpHistory', () => {
  it('joins a latest page that reaches what was paged', () => {
    const h = catchUpHistory(startHistory(page(1, 2), 3), page(2, 4), 3);
    expect(ids(h)).toEqual([1, 2, 3, 4]);
    expect([h.hasMore, h.resets]).toEqual([false, 0]);
  });

  it('starts again from a full page that does not reach it, so earlier pages continue from there', () => {
    const h = catchUpHistory(startHistory(page(1, 3), 3), page(7, 9), 3);
    expect(ids(h)).toEqual([7, 8, 9]);
    expect([h.hasMore, h.resets]).toEqual([true, 1]);
  });

  it('does not count a message only heard live as reaching it, and keeps one newer than the page', () => {
    const heard = liveHistory(liveHistory(startHistory(page(1, 3), 3), msg(9)), msg(10));
    expect(ids(catchUpHistory(heard, page(7, 9), 3))).toEqual([7, 8, 9, 10]);
  });

  it('keeps what is held when a short page does not overlap', () => {
    expect(ids(catchUpHistory(startHistory(page(1, 2), 3), page(3, 4), 3))).toEqual([1, 2, 3, 4]);
  });
});

describe('earlierHistory', () => {
  it('adds the page and ends on a short one', () => {
    const h = earlierHistory(startHistory(page(4, 6), 3), page(3, 4), 3, 0);
    expect(ids(h)).toEqual([3, 4, 5, 6]);
    expect(h.hasMore).toBe(false);
  });

  it('drops a page asked for before a fresh start', () => {
    const h = catchUpHistory(startHistory(page(4, 6), 3), page(10, 12), 3);
    expect(earlierHistory(h, page(1, 2), 3, 0)).toBe(h);
  });
});

describe('liveHistory', () => {
  const h = startHistory(page(4, 6), 3);

  it('leaves out a change to a message older than the ones held while there are earlier ones', () => {
    expect(liveHistory(h, msg(1, { editedAt: msg(30).createdAt }))).toBe(h);
    expect(ids(liveHistory(startHistory(page(4, 5), 3), msg(1)))).toEqual([1, 4, 5]);
  });

  it('adds a new message and changes a held one', () => {
    expect(ids(liveHistory(h, msg(7)))).toEqual([4, 5, 6, 7]);
    expect(liveHistory(h, msg(5, { editedAt: msg(30).createdAt })).messages[1]).toHaveProperty('editedAt');
  });
});
