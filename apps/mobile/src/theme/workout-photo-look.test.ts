import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ PlatformColor: vi.fn(), DynamicColorIOS: vi.fn(), Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios } }));

const { dayCardColor, dayCardPhoto, heroCardColor, heroCardPhoto, photoFade } = await import('./theme');

describe('workout card photos', () => {
  it('fades from the card colour (opaque) to clear', () => {
    expect(photoFade('#292522', dayCardPhoto.dark)).toBe(
      'linear-gradient(90deg, rgba(41, 37, 34, 1) 0%, rgba(41, 37, 34, 1) 10%, rgba(41, 37, 34, 0.75) 50%, rgba(41, 37, 34, 0.1) 75%, rgba(41, 37, 34, 0) 100%)',
    );
    for (const look of [dayCardPhoto.dark, dayCardPhoto.light, heroCardPhoto]) {
      expect(look.fade[0]).toEqual([0, 1]);
      expect(look.fade[look.fade.length - 1]).toEqual([100, 0]);
    }
  });

  it('fades into the colour the card is actually drawn in', () => {
    const t = (scheme: 'light' | 'dark', refresh = false, darkRefresh = false) => ({ scheme, refresh, darkRefresh });
    expect(dayCardColor(t('light', true), false)).toBe('#FFFFFF');
    expect(dayCardColor(t('light', true), true)).toBe('#FFFCF7');
    expect(dayCardColor(t('dark', false, true), false)).toBe('#292522');
    expect(dayCardColor(t('dark', false, true), true)).toBe('#201E1C');
    expect(dayCardColor(t('light'), false)).toBe(dayCardColor(t('light'), true));
    expect(heroCardColor(false, false)).toBe('#131211');
    expect(heroCardColor(true, false)).toBe('#191A19');
    expect(heroCardColor(false, true)).toBe('#292522');
  });
});
