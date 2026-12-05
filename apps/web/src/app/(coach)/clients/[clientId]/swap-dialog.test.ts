import { describe, expect, it, vi } from 'vitest';

vi.mock('./actions', () => ({ swapChoices: vi.fn() }));

import { canSwap } from './swap-dialog';

// "Swap…" is offered only for a planned workout nobody has started (the database refuses the rest too).
describe('canSwap', () => {
  it('offers it for a planned workout not started', () => {
    expect(canSwap({ logId: null })).toBe(true);
    expect(canSwap({})).toBe(true);
  });
  it('not for a done one, one in progress, one the client added, or one the client did something else instead of', () => {
    expect(canSwap({ logId: 'log' })).toBe(false);
    expect(canSwap({ logId: null, inProgress: true })).toBe(false);
    expect(canSwap({ logId: 'log', addedByClient: true })).toBe(false);
    expect(canSwap({ logId: null, swapped: true })).toBe(false);
  });
});
