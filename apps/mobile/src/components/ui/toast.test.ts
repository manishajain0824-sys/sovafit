import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real Toast, rendered with the fake hook runtime (no renderer): its state, effects, timer and fades run.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('../../lib/fake-hooks')).hooks }));

type Timing = { toValue: number; duration: number; started: boolean; stopped: boolean; done?: (r: { finished: boolean }) => void };
const timings: Timing[] = [];
const announce = vi.fn();
const motion = vi.hoisted(() => ({ reduce: false }));
vi.mock('react-native', () => {
  class Value {
    value: number;
    constructor(v: number) {
      this.value = v;
    }
    setValue(v: number) {
      this.value = v;
    }
  }
  return {
    AccessibilityInfo: { announceForAccessibility: (m: string) => void announce(m) },
    Animated: {
      Value,
      View: 'Animated.View',
      timing: (_v: unknown, c: { toValue: number; duration: number }) => {
        const t: Timing = { toValue: c.toValue, duration: c.duration, started: false, stopped: false };
        timings.push(t);
        return {
          start: (done?: (r: { finished: boolean }) => void) => {
            t.started = true;
            t.done = done;
          },
          stop: () => {
            t.stopped = true;
          },
        };
      },
    },
    StyleSheet: { create: (s: unknown) => s },
    Text: 'Text',
    View: 'View',
  };
});
vi.mock('@/theme/theme', () => ({ palette: { ink: 'ink' }, white: 'white' }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => false }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), space: { 2: 8, 4: 16 }, radius: { pill: 999 } }) }));
vi.mock('./button', () => ({ useReduceMotion: () => motion.reduce }));

const { mount, unmount } = await import('../../lib/fake-hooks');
const { Toast, TOAST_MS } = await import('./toast');

type El = { type: unknown; props: { testID?: string; pointerEvents?: string; children?: unknown } } | null;
let message: string | null = null;
const onHide = vi.fn(() => {
  message = null;
});
const show = () => mount(() => Toast({ message, onHide, testID: 'toast' }));
const words = (el: El) => JSON.stringify((el as { props: { children: { props: { children: unknown } } } }).props.children.props.children);

beforeEach(() => {
  vi.useFakeTimers();
  timings.length = 0;
  announce.mockClear();
  onHide.mockClear();
  motion.reduce = false;
  message = null;
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
});

describe('Toast (audit D1)', () => {
  it('fades in, is read out, lets taps through, and asks to hide after TOAST_MS', () => {
    message = 'Saved to Photos';
    const view = show();
    const el = view.result() as El;
    expect(el?.props.testID).toBe('toast');
    expect(el?.props.pointerEvents).toBe('none');
    expect(words(el)).toContain('Saved to Photos');
    expect(announce).toHaveBeenCalledWith('Saved to Photos');
    expect(timings.at(-1)).toMatchObject({ toValue: 1, duration: 180, started: true });
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(onHide).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('once cleared, stays drawn while it fades out over 150 ms, then goes', () => {
    message = 'Saved to Photos';
    const view = show();
    vi.advanceTimersByTime(TOAST_MS);
    view.rerender();
    const fading = view.result() as El;
    expect(fading).not.toBeNull();
    expect(words(fading)).toContain('Saved to Photos');
    // Not announced or tappable-by-test while leaving.
    expect(fading?.props.testID).toBeUndefined();
    const out = timings.at(-1)!;
    expect(out).toMatchObject({ toValue: 0, duration: 150, started: true });
    out.done?.({ finished: true });
    expect(view.result()).toBeNull();
  });

  it('Reduce Motion: no fade in or out, it just appears and goes', () => {
    motion.reduce = true;
    message = 'Saved to Photos';
    const view = show();
    expect(view.result()).not.toBeNull();
    expect(timings).toHaveLength(0);
    vi.advanceTimersByTime(TOAST_MS);
    view.rerender();
    expect(view.result()).toBeNull();
    expect(timings).toHaveLength(0);
  });

  it('a new message while fading out stops the fade and shows the new one', () => {
    message = 'One';
    const view = show();
    vi.advanceTimersByTime(TOAST_MS);
    view.rerender();
    const out = timings.at(-1)!;
    message = 'Two';
    view.rerender();
    expect(out.stopped).toBe(true);
    expect(words(view.result() as El)).toContain('Two');
    expect(announce).toHaveBeenLastCalledWith('Two');
  });
});
