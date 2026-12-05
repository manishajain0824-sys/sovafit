import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@caltracker/design-tokens';
import { commentColors } from './comment-colors';
import { REFRESH_LIGHT } from './light-refresh';
import { REFRESH_DARK } from './dark-refresh';

// Text drawn on the reply/edit highlight: React, Reply, the time, "2 replies", "Replying to" (secondary text) and the name/body (ink).
describe('comment highlight contrast (WCAG)', () => {
  it.each([
    ['light', REFRESH_LIGHT],
    ['dark', REFRESH_DARK],
  ] as const)('secondary text, ink and the @name reach 4.5 : 1 on the %s highlight', (scheme, theme) => {
    const c = commentColors(scheme);
    expect(contrastRatio(theme.text2, c.highlight)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme.text, c.highlight)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.accent, c.highlight)).toBeGreaterThanOrEqual(4.5);
  });
});
