import { describe, expect, it } from 'vitest';
import { status } from '@caltracker/design-tokens';
import { recapColors } from './theme';

// Owner 11 Dec: increase = green, unchanged = blue, lower = muted red, in both themes.
describe('recap delta colours', () => {
  it.each(['light', 'dark'] as const)('%s: up green, same blue, down muted red', (scheme) => {
    const c = recapColors(scheme);
    expect([c.upBg, c.upText]).toEqual([status[scheme].done.bg, status[scheme].done.fg]);
    expect([c.sameBg, c.sameText]).toEqual([status[scheme].up.bg, status[scheme].up.fg]);
    expect([c.downBg, c.downText]).toEqual([status[scheme].down.bg, status[scheme].down.fg]);
  });
});
