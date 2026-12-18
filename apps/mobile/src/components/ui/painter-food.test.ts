import { describe, expect, it, vi } from 'vitest';
import { cardLevels, colors, contrastRatio } from '@caltracker/design-tokens';
import { REFRESH_EXTRA_DARK } from '../../theme/dark-refresh';
import { MACRO_COLORS } from '../../theme/macro-colors';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { dayKindChipColors, foodChipStyle, foodHeroStyle, groupListStyle, kcalCardHeroStyle, kcalCardLight, undoBarStyle } = await import('./painter-food');

const MACROS = ['protein', 'carbs', 'fat'] as const;

describe('calorie card, Light (white hero, owner 17 Dec)', () => {
  const lt = kcalCardLight('light')!;
  it('is a white hero card with the hero border and glow', () => {
    expect(lt.fill).toBe(colors.light.card);
    expect(kcalCardHeroStyle('light')).toMatchObject({ backgroundColor: colors.light.card, borderColor: cardLevels.light.heroBorder });
    expect(kcalCardHeroStyle('light')?.backgroundImage).toContain(cardLevels.light.heroGlow);
  });
  it.each(MACROS)('%s name reads at 4.5 : 1 or more on the card', (m) => {
    expect(contrastRatio(lt.macro[m], lt.fill)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(MACROS)('%s bar (graphic) is 3 : 1 or more on its track', (m) => {
    expect(contrastRatio(lt.macro[m], lt.track)).toBeGreaterThanOrEqual(3);
  });
  it('text, secondary text and the ring read on the card', () => {
    expect(contrastRatio(lt.on, lt.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lt.on2, lt.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lt.ring, lt.fill)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(lt.ring, lt.track)).toBeGreaterThanOrEqual(1.5);
  });
});

describe('calorie card, Dark (unchanged charcoal)', () => {
  it('text and secondary text read on the Dark feature card', () => {
    expect(contrastRatio(colors.dark.text, REFRESH_EXTRA_DARK.feature)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(REFRESH_EXTRA_DARK.onFeature2, REFRESH_EXTRA_DARK.feature)).toBeGreaterThanOrEqual(4.5);
  });
  it('has no Light override', () => {
    expect(kcalCardLight('dark')).toBeNull();
    expect(kcalCardHeroStyle('dark')).toBeNull();
  });
  it.each(MACROS)('%s name and bar read on the Dark feature card and track', (m) => {
    expect(contrastRatio(MACRO_COLORS.dark[m], REFRESH_EXTRA_DARK.feature)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(MACRO_COLORS.dark[m], REFRESH_EXTRA_DARK.track)).toBeGreaterThanOrEqual(3);
  });
});

describe.each(['light', 'dark'] as const)('Training / Rest chip in %s (primary, not green)', (t) => {
  const k = dayKindChipColors(t);
  it('uses primary, and the label reads on the tint', () => {
    expect(k.edge).toBe(colors[t].primary);
    expect(k.mark).toBe(colors[t].primary);
    expect(contrastRatio(k.label, k.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(k.edge, colors[t].card)).toBeGreaterThanOrEqual(3);
  });
});

describe.each(['light', 'dark'] as const)('food kit styles in %s', (t) => {
  const c = colors[t];
  it('chip: selected = filled primary with a readable label; unselected = card with the edge hairline', () => {
    const on = foodChipStyle(true, t);
    const off = foodChipStyle(false, t);
    expect(on.box).toMatchObject({ backgroundColor: c.primary, minHeight: 44 });
    expect(contrastRatio(on.text.color as string, c.primary)).toBeGreaterThanOrEqual(4.5);
    expect(off.box).toMatchObject({ backgroundColor: c.card, borderColor: cardLevels[t].edge });
    expect(contrastRatio(off.text.color as string, c.card)).toBeGreaterThanOrEqual(4.5);
  });
  it('grouped list: one L1 card without padding, hairline separators', () => {
    const g = groupListStyle(t);
    expect(g.card).toMatchObject({ padding: 0, gap: 0, backgroundColor: c.card });
    expect(g.separator.height).toBe(1);
  });
  it('undo bar: inverted, label and button readable', () => {
    const u = undoBarStyle(t);
    expect(contrastRatio(u.text.color as string, u.bar.backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(u.buttonText.color as string, u.button.backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
  });
  it('hero: hero border and the glow overlay', () => {
    expect(foodHeroStyle(t)).toMatchObject({ borderColor: cardLevels[t].heroBorder });
    expect(foodHeroStyle(t).backgroundImage).toContain(cardLevels[t].heroGlow);
  });
});
