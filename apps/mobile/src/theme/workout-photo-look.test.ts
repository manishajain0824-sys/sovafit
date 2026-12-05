import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ PlatformColor: vi.fn(), DynamicColorIOS: vi.fn(), Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios } }));

const { dayCardColor, dayCardPhoto, DONE_TEXT_EDGE, DONE_TITLE_EDGE, doneRowPhoto, heroCardColor, heroCardPhoto, photoFade, photoTitleGlow, photoVeil } = await import('./theme');

describe('workout card photos', () => {
  it('fades from the card colour (opaque) to clear', () => {
    expect(photoFade('#292522', dayCardPhoto.dark)).toBe(
      'linear-gradient(90deg, rgba(41, 37, 34, 1) 0%, rgba(41, 37, 34, 1) 48.6%, rgba(41, 37, 34, 0.6) 56.9%, rgba(41, 37, 34, 0.2) 63.9%, rgba(41, 37, 34, 0) 70.8%, rgba(41, 37, 34, 0) 100%)',
    );
    expect(photoVeil('#FFFFFF', dayCardPhoto.light)).toBe(
      'radial-gradient(ellipse farthest-corner at 0% 0%, rgba(255, 255, 255, 0.6) 0%, rgba(255, 255, 255, 0.6) 60%, rgba(255, 255, 255, 0) 85%)',
    );
    expect(photoTitleGlow('#131211').textShadowColor).toBe('rgba(19, 18, 17, 0.9)');
    for (const look of [dayCardPhoto.dark, dayCardPhoto.light, heroCardPhoto, doneRowPhoto.dark, doneRowPhoto.light]) {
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

  it("keeps Today's done row sets line and View log on the solid card colour, the title over the veil", () => {
    for (const look of [doneRowPhoto.dark, doneRowPhoto.light]) {
      // Opaque out to the text column's edge, clear well inside the photo box (the right 45%).
      const lastOpaque = Math.max(...look.fade.filter(([, a]) => a === 1).map(([at]) => at));
      expect(lastOpaque).toBeGreaterThanOrEqual(Math.round(DONE_TEXT_EDGE * 100));
      const clearAt = Math.min(...look.fade.filter(([, a]) => a === 0).map(([at]) => at));
      expect(clearAt).toBeLessThanOrEqual(80);
      expect(100 - parseFloat(look.width)).toBeLessThanOrEqual(Math.round(DONE_TEXT_EDGE * 100));
      // The title runs further, over the Workouts card's veil; a small card.
      expect(DONE_TITLE_EDGE).toBeGreaterThan(DONE_TEXT_EDGE);
      expect(DONE_TITLE_EDGE).toBeLessThan(clearAt / 100);
      expect(look.compact).toBe(true);
    }
    expect(photoFade('#292522', doneRowPhoto.dark)).toBe(
      'linear-gradient(90deg, rgba(41, 37, 34, 1) 0%, rgba(41, 37, 34, 1) 62%, rgba(41, 37, 34, 0.6) 68%, rgba(41, 37, 34, 0.2) 74%, rgba(41, 37, 34, 0) 80%, rgba(41, 37, 34, 0) 100%)',
    );
    expect(doneRowPhoto.light.opacity).toBe(dayCardPhoto.light.opacity);
    expect(doneRowPhoto.dark.veil).toBe(dayCardPhoto.dark.veil);
    expect(doneRowPhoto.light.veil).toBe(dayCardPhoto.light.veil);
  });
});
