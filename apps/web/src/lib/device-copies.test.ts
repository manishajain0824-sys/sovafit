// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDeviceCopies, dropExpiredWork, unsentWork } from './device-copies';
import { keep, kept, ME, OTHER, planned, sets } from './device-copies-fixtures.test-data';
import { workoutDraftKey, writeWorkoutDraft } from './workout-draft';

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe('unsentWork', () => {
  it('sees a live session with sets that are not on the server, and a planned workout with unsaved changes', () => {
    expect(unsentWork(ME)).toBe('none');
    sets(ME);
    expect(unsentWork(ME)).toBe('some');
    localStorage.clear();
    planned(ME);
    expect(unsentWork(ME)).toBe('some');
  });

  it("never counts another coach's work, an expired copy, or messages", () => {
    sets(OTHER);
    planned(OTHER);
    sets(ME, Date.now() - 3 * DAY);
    planned(ME, Date.now() - 31 * DAY);
    sessionStorage.setItem(`ct-message-draft:${ME}:c1`, 'hello');
    expect(unsentWork(ME)).toBe('none');
  });

  it('never counts a live session the server already has', () => {
    sets(ME);
    const key = localStorage.key(0)!;
    const d = JSON.parse(localStorage.getItem(key)!) as { base: { revision: number }; doc: { revision: number } };
    localStorage.setItem(key, JSON.stringify({ ...d, doc: { ...d.doc, revision: d.base.revision } }));
    expect(unsentWork(ME)).toBe('none');
  });

  it('says maybe when the browser refuses to tell', () => {
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new Error('blocked');
    });
    sets(ME);
    expect(unsentWork(ME)).toBe('maybe');
  });
});

describe('clearDeviceCopies', () => {
  it("clears all four kinds of this coach, and leaves another coach's and the device's own settings", () => {
    keep(ME);
    keep(OTHER);
    localStorage.setItem('ct-theme', 'dark');
    clearDeviceCopies(ME);
    expect(kept(ME)).toEqual([]);
    expect(kept(OTHER)).toEqual(['message', 'page', 'planned', 'sets']);
    expect(localStorage.getItem('ct-theme')).toBe('dark');
  });

  it('nobody was asked: two days from the sign-out, also for work typed weeks ago; a second sign-out gives no new two', () => {
    const now = Date.now();
    planned(ME, now - 20 * DAY);
    clearDeviceCopies(ME, { keepUnsentWork: true });
    dropExpiredWork(now);
    expect(kept(ME)).toEqual(['planned']);
    vi.spyOn(Date, 'now').mockReturnValue(now + 1.5 * DAY);
    clearDeviceCopies(ME, { keepUnsentWork: true });
    dropExpiredWork(now + 1.9 * DAY);
    expect(kept(ME)).toEqual(['planned']);
    dropExpiredWork(now + 2 * DAY + 60_000);
    expect(kept(ME)).toEqual([]);
  });

  it('nobody was asked: the 30 days from typing still end it first', () => {
    const now = Date.now();
    planned(ME, now - 29.5 * DAY);
    clearDeviceCopies(ME, { keepUnsentWork: true });
    dropExpiredWork(now + DAY);
    expect(kept(ME)).toEqual([]);
  });

  it('nobody was asked, storage full: one copy that cannot be marked does not stop the next', () => {
    writeWorkoutDraft(workoutDraftKey(ME, 'big'), { userId: ME, savedAt: Date.now(), base: 'b', doc: { name: 'Big' } });
    planned(ME);
    const real = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem')!.value as (this: Storage, k: string, v: string) => void;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.endsWith(':big')) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, k, v);
    });
    clearDeviceCopies(ME, { keepUnsentWork: true });
    dropExpiredWork(Date.now() + 3 * DAY);
    expect(Object.keys(localStorage)).toEqual([workoutDraftKey(ME, 'big')]);
  });

  it("a live session's copy that can't be read: counted as may and cleared for its coach, never another's", () => {
    const raw = (userId: string) => JSON.stringify({ v: 1, userId, savedAt: Date.now() });
    localStorage.setItem('caltracker:session-draft:l1:mine', raw(ME));
    localStorage.setItem('caltracker:session-draft:l1:theirs', raw(OTHER));
    localStorage.setItem('caltracker:session-draft:l1:nobody', '{"v":2,"us');
    expect(unsentWork(ME)).toBe('maybe');
    clearDeviceCopies(ME);
    expect(Object.keys(localStorage)).toEqual(['caltracker:session-draft:l1:theirs']);
    expect(unsentWork(ME)).toBe('none');
    dropExpiredWork(Date.now() + DAY);
    expect(localStorage.length).toBe(1);
    dropExpiredWork(Date.now() + 3 * DAY);
    expect(localStorage.length).toBe(0);
  });

  it('nobody was asked: the unsent work stays, two days at most', () => {
    keep(ME);
    clearDeviceCopies(ME, { keepUnsentWork: true });
    expect(kept(ME)).toEqual(['planned', 'sets']);
    expect(unsentWork(ME)).toBe('some');
    dropExpiredWork(Date.now() + DAY);
    expect(kept(ME)).toEqual(['planned', 'sets']);
    dropExpiredWork(Date.now() + 2 * DAY + 60_000);
    expect(kept(ME)).toEqual([]);
  });

  it('a copy the browser will not remove does not keep the others, and nothing is thrown', () => {
    keep(ME);
    const real = Object.getOwnPropertyDescriptor(Storage.prototype, 'removeItem')!.value as (this: Storage, k: string) => void;
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, k: string) {
      if (k.startsWith('ct-message-draft:')) throw new Error('no');
      real.call(this, k);
    });
    clearDeviceCopies(ME);
    expect(kept(ME)).toEqual(['message']);
  });
});

it('dropExpiredWork leaves a planned workout of a session that only ran out its 30 days', () => {
  planned(ME);
  dropExpiredWork(Date.now() + 29 * DAY);
  expect(kept(ME)).toEqual(['planned']);
  dropExpiredWork(Date.now() + 31 * DAY);
  expect(kept(ME)).toEqual([]);
});
