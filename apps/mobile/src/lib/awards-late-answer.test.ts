import { FunctionsHttpError } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AwardResult } from '@caltracker/shared';

// The reveal keeps asking award-workout for up to 30 s while the finished workout is still uploading (requestAward's
// own retry loop), also after the client has moved on. Today's look can get the answer first, show it as "Surprise!"
// and the client can put the card away while that loop is between two asks. The loop's late answer must not put the
// shown award back in the queue: the same card would open a second time.
const h = vi.hoisted(() => {
  const map = new Map<string, string>();
  return { map, invoke: vi.fn() };
});
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (k: string) => Promise.resolve(h.map.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void h.map.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void h.map.delete(k)),
  },
}));
vi.mock('./supabase', () => ({ supabase: { functions: { invoke: h.invoke } } }));
vi.mock('./me', () => ({ isSignedInAs: () => true }));

import { AWARD_WAIT_MS, collectPending, pendingQueue, requestAward } from './awards';

const award: AwardResult = { ladder: null, drop: 'axolotl', rare: [], landmarks: [], milestone: null, prs: [] };
/** award-workout's answer while the finished workout has not reached the server. */
const notUploadedYet = () => ({ data: null, error: new FunctionsHttpError(new Response('{}', { status: 404 })) });

describe("the reveal's late answer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.map.clear();
    h.invoke.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not queue again an award that "Surprise!" has shown and the client has put away', async () => {
    h.invoke.mockImplementation(() => Promise.resolve(notUploadedYet()));
    const shownOnReveal = requestAward('a', 'u1', 100);
    await vi.advanceTimersByTimeAsync(AWARD_WAIT_MS + 100);
    // Too slow for the reveal: nothing shown there, the workout waits in the queue without an answer.
    expect(await shownOnReveal).toBeNull();
    expect(await pendingQueue('u1').list()).toMatchObject([{ logId: 'a', result: null }]);

    // The upload lands. Today looks (use-surprise.ts), gets the award and opens the card...
    h.invoke.mockImplementation(() => Promise.resolve({ data: award, error: null }));
    expect(await collectPending('u1')).toMatchObject([{ logId: 'a', result: award }]);
    // ...and the client taps Continue (reveal.tsx finish()) before the reveal's loop asks again.
    await pendingQueue('u1').remove('a');

    // The loop's next ask gets the same award.
    await vi.advanceTimersByTimeAsync(2000);
    expect(await pendingQueue('u1').list()).toEqual([]);
  });

  it('still keeps a late answer for a workout that is waiting unanswered', async () => {
    h.invoke.mockImplementation(() => Promise.resolve(notUploadedYet()));
    const shownOnReveal = requestAward('a', 'u1', 100);
    await vi.advanceTimersByTimeAsync(AWARD_WAIT_MS + 100);
    expect(await shownOnReveal).toBeNull();

    h.invoke.mockImplementation(() => Promise.resolve({ data: award, error: null }));
    await vi.advanceTimersByTimeAsync(2000);
    expect(await pendingQueue('u1').list()).toMatchObject([{ logId: 'a', result: award }]);
  });
});
