import { cardLevels, colors, contrastRatio } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';

// Painter G9 (P23) moves text onto the opaque nested fill (boxes, chips, stat tiles, day pill): it must stay readable.
describe.each(['light', 'dark'] as const)('painter G9 nested fill, %s', (t) => {
  it.each(['text', 'text2', 'error'] as const)('%s on the nested fill >= 4.5 : 1', (fg) => {
    expect(contrastRatio(colors[t][fg], cardLevels[t].nest)).toBeGreaterThanOrEqual(4.5);
  });
});
