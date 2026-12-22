import { describe, expect, it, vi } from 'vitest';
import { colors, contrastRatio } from '@caltracker/design-tokens';

vi.mock('react-native', () => ({ PlatformColor: vi.fn(), DynamicColorIOS: vi.fn(), Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios } }));
const { stickerCardColors: C, revealGhostBorder } = await import('./theme');

// The sticker card keeps one fixed look in Light and Dark (it is the saved picture), so its pairs are checked once.
describe('sticker card contrast (WCAG)', () => {
  it('every word reads at 4.5 : 1 or more on its ground', () => {
    expect(contrastRatio(C.text, C.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(C.textSoft, C.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(C.text, C.pill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(C.accent, C.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(C.ink, C.rim)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(C.ink, C.gold)).toBeGreaterThanOrEqual(4.5);
  });
  it('the pill, the rule and the rim stand out from the card', () => {
    // 1.3 : 1 on purpose: the pill and the card are MJ's picture colours, and the pill is decoration (its text is checked above), not text.
    expect(contrastRatio(C.pill, C.card)).toBeGreaterThanOrEqual(1.3);
    expect(contrastRatio(C.line, C.card)).toBeGreaterThanOrEqual(2);
    expect(contrastRatio(C.rim, C.card)).toBeGreaterThanOrEqual(4.5);
  });
  it('the card stands apart from both theme pages and the dark reveal', () => {
    expect(contrastRatio(C.card, colors.light.bg)).toBeGreaterThanOrEqual(2);
    expect(contrastRatio(C.card, colors.dark.bg)).toBeGreaterThanOrEqual(1.3);
  });
  it('the reveal’s outlined button edge is 3 : 1 on the dark screen', () => {
    expect(contrastRatio(revealGhostBorder, colors.dark.bg)).toBeGreaterThanOrEqual(3);
  });
});
