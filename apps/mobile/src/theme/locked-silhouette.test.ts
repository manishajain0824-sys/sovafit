import { colors, contrastRatio } from '@caltracker/design-tokens';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./dynamic-color', () => ({ dynamicColor: (light: string) => light }));

describe('locked sticker silhouettes', () => {
  it('stand out at least 3 : 1 against the page and cards in both themes', async () => {
    const { LOCKED_SILHOUETTE_TOKEN } = await import('./theme');
    for (const theme of ['light', 'dark'] as const) {
      const fill = colors[theme][LOCKED_SILHOUETTE_TOKEN];
      expect(contrastRatio(fill, colors[theme].bg)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(fill, colors[theme].card)).toBeGreaterThanOrEqual(3);
    }
  });
});
