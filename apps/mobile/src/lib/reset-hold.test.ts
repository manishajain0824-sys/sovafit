import { describe, expect, it, vi } from 'vitest';
import { holdSessionForReset, onResetReleased, resetHeld } from './reset-hold';

describe('reset hold', () => {
  it('holds until the hold is ended, then tells the session provider once', () => {
    const seen = vi.fn();
    const off = onResetReleased(seen);
    expect(resetHeld()).toBe(false);
    const end = holdSessionForReset();
    expect(resetHeld()).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    end();
    end(); // ending twice does nothing
    expect(resetHeld()).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });

  it('stays held until the last of two holds ends', () => {
    const seen = vi.fn();
    const off = onResetReleased(seen);
    const a = holdSessionForReset();
    const b = holdSessionForReset();
    a();
    expect(resetHeld()).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    b();
    expect(resetHeld()).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });

  it('stops telling a provider that unsubscribed', () => {
    const seen = vi.fn();
    onResetReleased(seen)();
    holdSessionForReset()();
    expect(seen).not.toHaveBeenCalled();
  });
});
