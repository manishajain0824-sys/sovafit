import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LET_GO_MS, createDiscardGuards, discardGuards } from './discard-guards';

const tick = () => vi.advanceTimersByTimeAsync(0);
const watch = (p: Promise<void>) => {
  const w = { done: false };
  void p.then(() => (w.done = true));
  return w;
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('createDiscardGuards', () => {
  it('is done once every open page has stopped asking, or has closed', async () => {
    const guards = createDiscardGuards();
    let stopped!: () => void;
    guards.add((done) => (stopped = done ?? stopped));
    const close = guards.add(() => undefined);
    const all = watch(guards.letAllGo());
    await tick();
    expect(all.done).toBe(false);
    stopped();
    await tick();
    expect(all.done).toBe(false);
    close();
    await tick();
    expect(all.done).toBe(true);
  });

  it('never waits for long, and at once when no page asks', async () => {
    const guards = createDiscardGuards();
    const none = watch(guards.letAllGo());
    await tick();
    expect(none.done).toBe(true);
    guards.add(() => undefined);
    const stuck = watch(guards.letAllGo());
    await vi.advanceTimersByTimeAsync(LET_GO_MS - 1);
    expect(stuck.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(stuck.done).toBe(true);
  });
});

// No renderer in this app: a very small stand-in for React's hooks draws the guard again after each change.
const hooks = vi.hoisted(() => {
  type Cell = { value?: unknown; deps?: unknown[] };
  const h = { cells: [] as Cell[], at: 0, effects: [] as (() => void)[], changed: false };
  const cell = (init: Cell) => (h.cells[h.at++] ??= init);
  return {
    draw<T>(f: () => T): T {
      let out: T;
      do {
        Object.assign(h, { at: 0, effects: [], changed: false });
        out = f();
        h.effects.forEach((e) => e());
      } while (h.changed);
      return out;
    },
    unmount: () => (h.cells = []),
    react: {
      useState(initial: unknown) {
        const c = cell({ value: initial });
        return [
          c.value,
          (v: unknown) => {
            c.value = typeof v === 'function' ? (v as (p: unknown) => unknown)(c.value) : v;
            h.changed = true;
          },
        ];
      },
      useRef: (initial: unknown) => cell({ value: { current: initial } }).value,
      useCallback: (f: unknown) => f,
      useEffect(f: () => void, deps: unknown[]) {
        const c = cell({});
        if (c.deps && deps.every((d, i) => d === c.deps?.[i])) return;
        c.deps = deps;
        h.effects.push(f);
      },
    },
  };
});
type Page = { holds: boolean; onLeave?: (e: { data: { action: unknown } }) => void };
const page = vi.hoisted(() => Object.assign({ holds: false } as Page, { dispatch: vi.fn(), alert: vi.fn() }));
vi.mock('react', async (original) => ({ ...(await original<object>()), ...hooks.react }));
vi.mock('react-native', () => ({ Alert: { alert: page.alert } }));
vi.mock('expo-router', () => ({
  useNavigation: () => ({ dispatch: page.dispatch }),
  usePreventRemove: (on: boolean, ask: Page['onLeave']) => Object.assign(page, { holds: on, onLeave: ask }),
}));
const { useDiscardGuard } = await import('./use-discard-guard');

describe('useDiscardGuard', () => {
  beforeEach(() => {
    hooks.unmount();
    vi.clearAllMocks();
  });

  it('asks while there is typing, and stops when the app itself has to close the page', async () => {
    const draw = () => hooks.draw(() => useDiscardGuard(true));
    draw();
    expect(page.holds).toBe(true);
    const all = watch(discardGuards.letAllGo());
    await tick();
    expect(all.done).toBe(false); // not before it was drawn again without the question
    draw();
    expect(page.holds).toBe(false);
    await tick();
    expect(all.done).toBe(true);
    expect(page.alert).not.toHaveBeenCalled();
    discardGuards.holdAgain(); // the page stayed open after all
    draw();
    expect(page.holds).toBe(true);
  });

  it('a page whose save is running is not made to let go, and still asks about its typing if the save fails', async () => {
    let busy = true;
    const draw = () => hooks.draw(() => useDiscardGuard(true, busy));
    draw();
    const all = watch(discardGuards.letAllGo());
    await tick();
    draw();
    expect(page.holds).toBe(true);
    await vi.advanceTimersByTimeAsync(LET_GO_MS);
    expect(all.done).toBe(true); // the trip is not held up for long
    busy = false; // the save failed: the page stays, with the typing
    draw();
    expect(page.holds).toBe(true);
    page.onLeave?.({ data: { action: 'back' } });
    expect(page.alert).toHaveBeenCalledWith('Discard changes?', undefined, expect.any(Array));
  });

  it('still asks on every other way out, and Discard then lets it go', () => {
    const draw = () => hooks.draw(() => useDiscardGuard(true));
    draw();
    page.onLeave?.({ data: { action: 'back' } });
    expect(page.alert).toHaveBeenCalledWith('Discard changes?', undefined, expect.any(Array));
    const buttons = page.alert.mock.lastCall?.[2] as { text: string; onPress?: () => void }[];
    buttons.find((b) => b.text === 'Discard')?.onPress?.();
    draw();
    expect(page.holds).toBe(false);
    expect(page.dispatch).toHaveBeenCalledExactlyOnceWith('back');
  });
});
