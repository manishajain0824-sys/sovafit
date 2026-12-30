import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The phone tells the server it can run an AMRAP: profiles.workout_level = 1, written once (the app can't read it).
const h = vi.hoisted(() => ({ map: new Map<string, string>(), update: vi.fn(), eq: vi.fn(), from: vi.fn() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (k: string) => Promise.resolve(h.map.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void h.map.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void h.map.delete(k)),
  },
}));
vi.mock('./supabase', () => ({ supabase: { from: h.from } }));
vi.mock('./me', () => ({ isSignedInAs: () => true }));

import { sendWorkoutLevel } from './awards';

describe('sendWorkoutLevel', () => {
  beforeEach(() => {
    h.map.clear();
    h.eq.mockReset().mockResolvedValue({ error: null });
    h.update.mockReset().mockReturnValue({ eq: h.eq });
    h.from.mockReset().mockReturnValue({ update: h.update });
  });

  it('writes level 1 on the own profile, once', async () => {
    await sendWorkoutLevel('u1');
    await sendWorkoutLevel('u1');
    expect(h.from.mock.calls).toEqual([['profiles']]);
    expect(h.update.mock.calls).toEqual([[{ workout_level: 1 }]]);
    expect(h.eq.mock.calls).toEqual([['id', 'u1']]);
  });

  it('is sent again after an error or with no signal', async () => {
    h.eq.mockResolvedValueOnce({ error: { message: 'denied' } }).mockRejectedValueOnce(new TypeError('Network request failed'));
    await sendWorkoutLevel('u1');
    await sendWorkoutLevel('u1');
    await sendWorkoutLevel('u1');
    await sendWorkoutLevel('u1');
    expect(h.update).toHaveBeenCalledTimes(3);
  });

  it('is kept per account', async () => {
    await sendWorkoutLevel('u1');
    await sendWorkoutLevel('u2');
    expect(h.update).toHaveBeenCalledTimes(2);
  });

  it('goes with the time zone, at sign-in and on return to the app', () => {
    const session = readFileSync(new URL('./session.tsx', import.meta.url), 'utf8');
    expect(session.match(/void syncTimeZone\(userId\);\s+void sendWorkoutLevel\(userId\);/g)).toHaveLength(2);
  });
});
