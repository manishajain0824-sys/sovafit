// swapWorkoutDays keeps the server's error code so the screen can say why (Luis #50, review of #349).
import { describe, expect, it, vi } from 'vitest';

interface Answer {
  error: null | { code: string; message: string };
  data: unknown;
}
const { answer } = vi.hoisted((): { answer: Answer } => ({ answer: { error: null, data: null } }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('./me', () => ({ myUserId: () => Promise.resolve('u1') }));
vi.mock('./log-api', () => ({ fetchLog: () => Promise.resolve(null) }));
vi.mock('./workouts-api', () => ({ fetchMyCoachName: () => Promise.resolve(null), fetchWorkoutDetail: () => Promise.resolve(null) }));
vi.mock('./supabase', () => ({ supabase: { rpc: () => Promise.resolve({ data: answer.data, error: answer.error }) } }));

import { swapWorkoutDays } from './workout-swap-api';
import { daySwapFailure } from './day-swap-logic';

describe('swapWorkoutDays', () => {
  it('resolves when the server accepts', async () => {
    answer.error = null;
    await expect(swapWorkoutDays('2026-12-11', '2026-12-12')).resolves.toBeUndefined();
  });

  // The server returns only the coach's workouts, so a trade of days that hold only client-added ones moves them and returns none.
  it('a trade that returns no rows is a success', async () => {
    answer.error = null;
    answer.data = [];
    await expect(swapWorkoutDays('2026-12-26', '2026-12-27')).resolves.toBeUndefined();
  });

  it.each([
    ['42501', /coach has turned off/],
    ['22023', /already started or finished/],
    ['PT429', /paused/],
  ])('keeps code %s on the error, and the screen words it', async (code, words) => {
    answer.error = { code, message: code === 'PT429' ? 'client_paused' : 'refused' };
    const e = await swapWorkoutDays('2026-12-11', '2026-12-12').catch((x: unknown) => x);
    expect((e as { code?: string }).code).toBe(code);
    expect(daySwapFailure(e, false)).toMatch(words);
  });
});
