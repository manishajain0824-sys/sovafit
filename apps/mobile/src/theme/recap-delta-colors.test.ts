import { describe, expect, it } from 'vitest';
import { status } from '@caltracker/design-tokens';
import { recapColors } from './theme';

// Owner 12 Dec (dual theme): increase = sage, unchanged = neutral (blue "up" dropped), lower = neutral too (owner 14 Dec: no red cues for clients), in both themes.
describe('recap delta colours', () => {
  it.each(['light', 'dark'] as const)('%s: up sage, same neutral, down neutral (no red for clients)', (scheme) => {
    const c = recapColors(scheme);
    expect([c.upBg, c.upText]).toEqual([status[scheme].done.bg, status[scheme].done.fg]);
    expect([c.sameBg, c.sameText]).toEqual([status[scheme].same.bg, status[scheme].same.fg]);
    expect([c.downBg, c.downText]).toEqual([status[scheme].same.bg, status[scheme].same.fg]);
  });
});
