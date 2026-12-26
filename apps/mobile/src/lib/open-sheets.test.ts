import { describe, expect, it, vi } from 'vitest';
import { createOpenSheets } from './open-sheets';

describe('createOpenSheets', () => {
  it('puts aside only the sheets open now, and brings them back', () => {
    const s = createOpenSheets();
    const [first, closed, later] = [vi.fn(), vi.fn(), vi.fn()];
    s.open(first);
    s.open(closed)();
    s.putAside();
    s.open(later);
    expect(first).toHaveBeenLastCalledWith(true);
    expect(closed).not.toHaveBeenCalled();
    expect(later).not.toHaveBeenCalled();
    s.bringBack();
    expect(first).toHaveBeenLastCalledWith(false);
  });

  it('says when one opens, until nobody listens', () => {
    const s = createOpenSheets();
    const heard = vi.fn();
    const stop = s.onOpened(heard);
    s.open(vi.fn());
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    s.open(vi.fn());
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
