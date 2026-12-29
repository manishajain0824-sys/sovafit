import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { amrapClock, startAmrap, tapRound, type WorkoutLogDoc } from '@caltracker/shared';
import { mount, unmount } from './fake-hooks';
import { amrapSampleLog } from './log-fixtures';
import { useAmrap, type AmrapActions } from './use-amrap';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));

const app = vi.hoisted(() => ({ state: 'active', listeners: new Set<(s: string) => void>() }));
vi.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return app.state;
    },
    addEventListener: (_: string, cb: (s: string) => void) => {
      app.listeners.add(cb);
      return { remove: () => app.listeners.delete(cb) };
    },
  },
}));

/** The provider, as far as this hook uses it: `amrap` applies the change to the "stored" log, as one save. */
const active = vi.hoisted(() => ({
  log: null as WorkoutLogDoc | null,
  saves: [] as { activity: boolean }[],
  /** When set, a change waits here (a slow store) until the test runs it. */
  slow: false,
  queue: [] as (() => void)[],
}));
vi.mock('./use-active-log', () => ({
  useActiveLog: () => ({
    log: active.log,
    amrap: (fn: (l: WorkoutLogDoc) => WorkoutLogDoc, activity = true) => {
      const run = () => {
        const next = fn(active.log!);
        if (next !== active.log) {
          active.log = next;
          active.saves.push({ activity });
        }
        return active.log;
      };
      if (active.slow) return new Promise((res) => active.queue.push(() => res(run())));
      return Promise.resolve(run());
    },
  }),
}));

const S = 1000;
const MIN = 60 * S;
const T0 = Date.parse('2026-11-05T09:00:00.000Z');
const block = (l: WorkoutLogDoc) => l.blocks.find((b) => b.amrap)!;
let mono = 0;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0 + 4 * MIN);
  mono = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => mono);
  app.state = 'active';
  app.listeners.clear();
  active.saves = [];
  active.slow = false;
  active.queue = [];
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function runningLog() {
  const { log, blockId } = amrapSampleLog();
  active.log = tapRound(startAmrap(log, blockId, T0), blockId, T0 + MIN);
  return blockId;
}

/** Moves both clocks on by `ms` (the phone's clock also by `jump`), and runs the timers due. */
function pass(ms: number, jump = 0) {
  mono += ms;
  vi.setSystemTime(Date.now() + jump);
  vi.advanceTimersByTime(ms);
}

describe('useAmrap', () => {
  it('a tap is stamped when the finger lifts, not when a slow store runs it', async () => {
    const blockId = runningLog();
    const h = mount(() => useAmrap(blockId));
    const tapAt = Date.now();
    active.slow = true;
    const p = (h.result() as AmrapActions).tap();
    pass(5 * S);
    active.queue.splice(0).forEach((f) => f());
    await p;
    const laps = block(active.log!).amrap!.state!.laps;
    expect(laps.at(-1)!.ms).toBe(tapAt - T0);
  });

  it('Edit = pause, reps, then the start after the countdown: three saves, each one change', async () => {
    const blockId = runningLog();
    const h = mount(() => useAmrap(blockId));
    const a = () => h.result() as AmrapActions;
    await a().beginEdit();
    h.rerender();
    expect(amrapClock(block(active.log!), 'in_progress', Date.now()).phase).toBe('paused');
    await a().setReps([3, 10, 15]);
    // The 3-2-1: nothing saved until the clock really starts.
    pass(3 * S);
    await a().startAfterCountdown();
    expect(active.saves).toEqual([{ activity: true }, { activity: true }, { activity: true }]);
    expect(block(active.log!).amrap!.state!.roundReps).toEqual([3, 10, 15]);
    expect(amrapClock(block(active.log!), 'in_progress', Date.now()).phase).toBe('running');
    // Edit over a paused clock changes nothing (no save).
    await a().pause();
    await a().beginEdit();
    expect(active.saves).toHaveLength(4);
  });

  it('the clock check fixes a phone clock put forward while in the foreground (not activity), and saves nothing otherwise', () => {
    const blockId = runningLog();
    mount(() => useAmrap(blockId));
    pass(S);
    pass(S);
    expect(active.saves).toEqual([]);
    // The phone's clock jumps an hour forward: the AMRAP keeps running from its true time.
    pass(S, 60 * MIN);
    expect(active.saves).toEqual([{ activity: false }]);
    const c = amrapClock(block(active.log!), 'in_progress', Date.now());
    expect(c.phase).toBe('running');
    expect(c.passedMs).toBe(4 * MIN + 3 * S);
  });

  it('locked past full time = ended at the real end: back in the foreground, a new baseline, nothing fixed from the gap', () => {
    const blockId = runningLog();
    const h = mount(() => useAmrap(blockId));
    pass(S);
    app.state = 'background';
    app.listeners.forEach((cb) => cb('background'));
    // Locked for 30 min (the monotonic clock may stop while asleep).
    vi.setSystemTime(Date.now() + 30 * MIN);
    vi.advanceTimersByTime(5 * S);
    expect(active.saves).toEqual([]);
    app.state = 'active';
    app.listeners.forEach((cb) => cb('active'));
    h.rerender();
    pass(S);
    expect(active.saves).toEqual([{ activity: false }]);
    expect(block(active.log!).amrap!.state!.endedAt).toBe(T0 + 20 * MIN);
    expect(block(active.log!).amrap!.rounds).toBe(1);
  });

  it('time up in the foreground ends it at its real end, also after the screen drew past 0:00', () => {
    const blockId = runningLog();
    const h = mount(() => useAmrap(blockId));
    vi.setSystemTime(T0 + 20 * MIN + 500);
    h.rerender();
    pass(S);
    expect(block(active.log!).amrap!.state!.endedAt).toBe(T0 + 20 * MIN);
  });
});
