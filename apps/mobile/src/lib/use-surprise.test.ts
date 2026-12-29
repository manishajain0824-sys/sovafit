import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AwardResult } from '@caltracker/shared';

// "Surprise!" opens only while Today is in view. The check asks the server first, which can take seconds: a client
// who has left Today meanwhile (started a workout, opened another screen) must not get the card on top of that
// screen. The award then stays in the queue and shows at Today's next look: once, never lost.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));

type Entry = { logId: string; at: string; volumeKg: number; result: AwardResult | null };
const h = vi.hoisted(() => ({
  push: vi.fn(),
  // One router for the hook's whole life, as expo-router gives it.
  router: { push: (): void => undefined },
  remove: vi.fn(() => Promise.resolve()),
  collect: vi.fn<() => Promise<Entry[]>>(),
  nextCoach: vi.fn<() => Promise<string | null>>(() => Promise.resolve(null)),
  // Today's focus, as use-focus-effect.ts drives it: `focus()` runs the effect, `blur()` its clean-up.
  focus: (): void => undefined,
  blur: (): void => undefined,
  active: null as (() => void) | null,
}));
vi.mock('expo-router', () => ({ useRouter: () => h.router }));
vi.mock('./use-focus-effect', () => ({
  useFocusEffect: (effect: () => (() => void) | void) => {
    let cleanup: (() => void) | void;
    h.focus = () => {
      cleanup = effect();
    };
    h.blur = () => {
      cleanup?.();
      cleanup = undefined;
    };
  },
}));
vi.mock('react-native', () => ({
  AppState: {
    addEventListener: (_: string, cb: (s: string) => void) => {
      h.active = () => cb('active');
      return { remove: () => void (h.active = null) };
    },
  },
}));
vi.mock('./awards', () => ({ collectPending: h.collect, pendingQueue: () => ({ remove: h.remove }) }));
vi.mock('./coach-reveal', () => ({ nextCoachReveal: h.nextCoach }));
vi.mock('./use-active-log', () => ({ useActiveLog: () => ({ log: null }) }));
vi.mock('./session', () => ({ useSession: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('./awards-logic', () => ({ surpriseCards: (a: AwardResult) => (a.drop ? [{ id: 'card' }] : []) }));

import { mount, unmount } from './fake-hooks';
import { useSurpriseReveal } from './use-surprise';

const award: AwardResult = { ladder: null, drop: 'axolotl', rare: [], landmarks: [], milestone: null, prs: [] };
const nothing: AwardResult = { ...award, drop: null };
const entry = (logId: string, result: AwardResult | null): Entry => ({ logId, at: '2026-12-28T10:00:00.000Z', volumeKg: 100, result });
const surprise = (id: string) => ({ pathname: '/log/[id]/reveal', params: { id, surprise: '1' } });
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
/** A server answer that comes when the test says so. */
function slowAnswer() {
  let answer: (entries: Entry[]) => void = () => undefined;
  h.collect.mockImplementationOnce(() => new Promise<Entry[]>((resolve) => (answer = resolve)));
  return (entries: Entry[]) => answer(entries);
}

describe('useSurpriseReveal', () => {
  beforeEach(() => {
    h.push.mockClear();
    h.router.push = h.push;
    h.remove.mockClear();
    h.collect.mockReset();
    h.collect.mockResolvedValue([]);
    h.nextCoach.mockClear();
    mount(() => useSurpriseReveal());
  });
  afterEach(() => {
    h.blur();
    unmount();
  });

  it('opens the card for a waiting award while Today is in view', async () => {
    h.collect.mockResolvedValue([entry('a', award)]);
    h.focus();
    await settle();
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.push).toHaveBeenCalledWith(surprise('a'));
    expect(h.remove).not.toHaveBeenCalled();
  });

  it('does not open the card once Today is no longer in view, and keeps the award for the next look', async () => {
    const answer = slowAnswer();
    h.focus();
    await settle();
    // The client leaves Today while the server is asked.
    h.blur();
    answer([entry('a', award)]);
    await settle();
    expect(h.push).not.toHaveBeenCalled();
    expect(h.remove).not.toHaveBeenCalled();

    // Back on Today: the award is still queued, and shows now, once.
    h.collect.mockResolvedValue([entry('a', award)]);
    h.focus();
    await settle();
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.push).toHaveBeenCalledWith(surprise('a'));
  });

  it('still forgets an award with nothing to show, in view or not', async () => {
    const answer = slowAnswer();
    h.focus();
    await settle();
    h.blur();
    answer([entry('empty', nothing), entry('a', award)]);
    await settle();
    expect(h.remove).toHaveBeenCalledTimes(1);
    expect(h.remove).toHaveBeenCalledWith('empty');
    expect(h.push).not.toHaveBeenCalled();
  });

  it('a second look while one is running opens nothing twice', async () => {
    const answer = slowAnswer();
    h.focus();
    h.active?.();
    await settle();
    expect(h.collect).toHaveBeenCalledTimes(1);
    answer([entry('a', award)]);
    await settle();
    expect(h.push).toHaveBeenCalledTimes(1);
  });
});
