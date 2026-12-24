import { beforeEach, describe, expect, it, vi } from 'vitest';

// The hook run by hand: a few slots for React's state, and expo-router's guard caught so a "way out" can be tried.
type Leave = (e: { data: { action: string } }) => void;
const h = vi.hoisted(() => ({ slots: [] as unknown[], at: 0, effects: [] as (() => void)[], held: false, onLeave: vi.fn<(e: { data: { action: string } }) => void>(), dispatched: [] as string[], alert: vi.fn() }));
vi.mock('react', () => ({
  useState: (first: unknown) => {
    const i = h.at++;
    if (!(i in h.slots)) h.slots[i] = first;
    return [h.slots[i], (v: unknown) => (h.slots[i] = v)];
  },
  useRef: (first: unknown) => {
    const i = h.at++;
    if (!(i in h.slots)) h.slots[i] = { current: first };
    return h.slots[i];
  },
  useCallback: (f: unknown) => f,
  useEffect: (f: () => void) => h.effects.push(f),
}));
vi.mock('expo-router', () => ({
  useNavigation: () => ({ dispatch: (a: string) => h.dispatched.push(a) }),
  usePreventRemove: (held: boolean, onLeave: Leave) => {
    h.held = held;
    h.onLeave.mockImplementation(onLeave);
  },
}));
vi.mock('react-native', () => ({ Alert: { alert: h.alert } }));
const { useDiscardGuard: runHook } = await import('./use-discard-guard');

function render(dirty: boolean, busy?: boolean) {
  h.at = 0;
  h.effects = [];
  const guard = runHook(dirty, busy);
  h.effects.forEach((f) => f());
  return guard;
}
const wayOut = () => h.onLeave({ data: { action: 'GO_BACK' } });

beforeEach(() => {
  h.slots = [];
  h.dispatched = [];
  h.alert.mockClear();
});

describe('useDiscardGuard', () => {
  it('nothing typed: the page just closes', () => {
    render(false);
    expect(h.held).toBe(false);
  });
  it('something typed: asks, and Discard closes it', () => {
    render(true);
    expect(h.held).toBe(true);
    wayOut();
    const buttons = h.alert.mock.calls[0]?.[2] as { text: string; onPress?: () => void }[];
    expect(buttons.map((b) => b.text)).toEqual(['Keep editing', 'Discard']);
    buttons[1]?.onPress?.();
    expect(h.dispatched).toEqual([]);
    render(true);
    expect(h.held).toBe(false);
    expect(h.dispatched).toEqual(['GO_BACK']);
  });
  it('while a save runs it stays open and asks nothing, changed or not', () => {
    for (const dirty of [true, false]) {
      render(dirty, true);
      expect(h.held).toBe(true);
      wayOut();
      expect(h.alert).not.toHaveBeenCalled();
    }
  });
  it('a save started before the page was held still leaves only once the guard is off', () => {
    const { leave } = render(false, false); // Save is tapped here, with nothing changed
    render(false, true);
    const go = vi.fn();
    leave(go);
    expect(go).not.toHaveBeenCalled();
    render(false, true);
    expect(h.held).toBe(false);
    expect(go).toHaveBeenCalledTimes(1);
  });
  it('words typed after a save of an unchanged page started are still asked about', () => {
    const { leave } = render(false);
    render(true); // typed while the save runs
    leave(wayOut);
    expect(h.alert).toHaveBeenCalledTimes(1);
    render(true);
    expect(h.held).toBe(true);
  });
});
