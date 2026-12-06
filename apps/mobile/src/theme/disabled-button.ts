import type { ColorToken } from '@caltracker/design-tokens';

/**
 * A disabled button's colours, in every variant and theme: the muted fill, the secondary-text label (4.5 : 1 or more on
 * the fill) and a 1 px outline in the strong border colour (3 : 1 or more against both the page and a card), so the
 * button keeps its shape. In the light refresh the fill is almost the page colour (1.01 : 1): without the outline a
 * disabled button was grey words with no edge (design review of #224). No shadow and no press (button.tsx).
 */
export function disabledButtonColors(c: Record<ColorToken, string>): { fill: string; label: string; outline: string } {
  return { fill: c.fill, label: c.text2, outline: c.borderStrong };
}

/** The outline's width, in points. */
export const DISABLED_OUTLINE_WIDTH = 1;
