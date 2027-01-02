import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const kb = vi.hoisted(() => ({
  visible: false,
  listeners: [] as { event: string; fn: () => void; removed: boolean }[],
  dismiss: vi.fn(),
}));

vi.mock('react-native', () => ({
  Keyboard: {
    isVisible: () => kb.visible,
    dismiss: kb.dismiss,
    addListener: (event: string, fn: () => void) => {
      const l = { event, fn, removed: false };
      kb.listeners.push(l);
      return { remove: () => (l.removed = true) };
    },
  },
}));

import { afterKeyboard } from './after-keyboard';

beforeEach(() => {
  kb.visible = false;
  kb.listeners = [];
  kb.dismiss.mockClear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('afterKeyboard', () => {
  it('runs at once when the keyboard is down', () => {
    const fn = vi.fn();
    afterKeyboard(fn);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(kb.dismiss).not.toHaveBeenCalled();
  });

  it('puts the keyboard down first and runs once it has gone', () => {
    kb.visible = true;
    const fn = vi.fn();
    afterKeyboard(fn);
    expect(kb.dismiss).toHaveBeenCalledTimes(1);
    expect(fn).not.toHaveBeenCalled();
    kb.listeners[0].fn();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(kb.listeners[0].removed).toBe(true);
    vi.runAllTimers();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('still runs when the hide event never comes', () => {
    kb.visible = true;
    const fn = vi.fn();
    afterKeyboard(fn);
    vi.advanceTimersByTime(600);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(kb.listeners[0].removed).toBe(true);
  });
});
