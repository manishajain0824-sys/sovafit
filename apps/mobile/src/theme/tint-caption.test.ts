import { describe, expect, it, vi } from 'vitest';
import { colors, contrastRatio } from '@caltracker/design-tokens';

vi.mock('react-native', () => ({ PlatformColor: vi.fn(), DynamicColorIOS: vi.fn(), Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios } }));
const { PLANNED_DARK } = await import('./theme');

// The caption on a green link card (Connect Apple Health) reads at 4.5 : 1 or more in both themes (review of #174).
describe('tint caption', () => {
  it('passes on successBg in light and dark', () => {
    expect(contrastRatio(colors.light.text2, colors.light.successBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(PLANNED_DARK, colors.dark.successBg)).toBeGreaterThanOrEqual(4.5);
  });
});

// The caption on the peach "Notifications are off" banner (celebrateBg) reads at 4.5 : 1 or more in both themes (review of #205).
describe('tint caption on the peach banner', () => {
  it('passes on celebrateBg in light and dark', () => {
    expect(contrastRatio(colors.light.text2, colors.light.celebrateBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(PLANNED_DARK, colors.dark.celebrateBg)).toBeGreaterThanOrEqual(4.5);
  });
});
