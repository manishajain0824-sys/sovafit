import { describe, expect, it, vi } from 'vitest';
import { accentLarge, cardLevels, colors, mixHex, shadowEdge, withAlpha } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { recipePageLook } = await import('./painter-recipe');

// The recipe page as drawn (Luis, 29 Dec 2026: feedback/2026-12-29-shopping-everywhere/drawing-v10/g.py).
describe('the recipe page look', () => {
  const light = recipePageLook('light');
  const dark = recipePageLook('dark');
  const c = colors.light;
  const d = colors.dark;

  it('macro colours, Light: the slate palette, fat with an outline', () => {
    expect(light.macro.protein).toEqual({ backgroundColor: c.primaryPressed });
    expect(light.macro.carbs).toEqual({ backgroundColor: c.photoPrimary });
    expect(light.macro.fat).toEqual({ backgroundColor: shadowEdge.light, borderWidth: 1, borderColor: c.controlEdge });
    expect(light.track).toBe(c.track);
  });

  it('macro colours, Dark: copper, peach, cream, on a track of text 16%', () => {
    expect(dark.macro.protein).toEqual({ backgroundColor: d.primary });
    expect(dark.macro.carbs).toEqual({ backgroundColor: mixHex(d.text, d.primary, 0.45) });
    expect(dark.macro.fat).toEqual({ backgroundColor: mixHex(d.text, d.primary, 0.08) });
    expect(dark.track).toBe(withAlpha(d.text, 0.16));
  });

  it('hero card: accent outline, soft gradient from the top left, accent shadow', () => {
    expect(light.hero).toMatchObject({ borderRadius: 22, borderWidth: 1.5, borderColor: accentLarge.light.border, paddingLeft: 20, paddingRight: 18, paddingVertical: 16 });
    expect(light.hero.backgroundImage).toBe(`linear-gradient(135deg, ${mixHex(c.card, c.primary, 0.15)} 0%, ${c.card} 42%)`);
    expect(light.hero.boxShadow).toBe(`0px 8px 22px ${withAlpha(c.primary, 0.15)}`);
  });

  it('nutrition card: stronger tint in the corner (22% Light, 24% Dark) and a 4 px accent line', () => {
    expect(light.nutrition.backgroundImage).toBe(`linear-gradient(135deg, ${mixHex(c.card, c.primary, 0.22)} 0%, ${mixHex(c.card, c.primary, 0.05)} 45%, ${c.card} 100%)`);
    expect(dark.nutrition.backgroundImage).toBe(`linear-gradient(135deg, ${mixHex(d.card, d.primary, 0.24)} 0%, ${mixHex(d.card, d.primary, 0.05)} 45%, ${d.card} 100%)`);
    expect(light.nutrition).toMatchObject({ borderRadius: 22, borderWidth: 1.5, paddingLeft: 20, boxShadow: `0px 10px 26px ${withAlpha(c.primary, 0.2)}` });
    expect(light.nutritionLine.line).toMatchObject({ borderLeftWidth: 4, borderColor: c.primary });
  });

  it('servings card and its stepper pill', () => {
    expect(light.servings).toMatchObject({ borderRadius: 18, paddingLeft: 20, paddingRight: 14, paddingVertical: 12, backgroundImage: `linear-gradient(90deg, ${mixHex(c.card, c.primary, 0.12)} 0%, ${c.card} 45%)` });
    expect(light.stepper).toMatchObject({ borderRadius: 26, padding: 5, backgroundColor: c.fill, borderWidth: 1, borderColor: c.divider });
    expect(light.stepButton).toMatchObject({ width: 40, height: 40, borderRadius: 20, backgroundColor: c.card, borderColor: cardLevels.light.edge });
  });

  it('the fade over the foot of the page goes from clear to the page colour', () => {
    expect(light.fade).toBe(`linear-gradient(180deg, ${withAlpha(c.bg, 0)} 0%, ${c.bg} 100%)`);
  });

  it('the shopping list button: tinted with an accent outline; "On your list" is a plain card with the field edge', () => {
    expect(light.listAction).toEqual({ minHeight: 50, borderRadius: 16, borderWidth: 1.5, borderColor: accentLarge.light.border, backgroundColor: mixHex(c.card, c.primary, 0.13), boxShadow: `0px 4px 12px ${withAlpha(c.primary, 0.14)}` });
    expect(light.listActionDone).toEqual({ ...light.listAction, backgroundColor: c.card, borderColor: c.controlEdge });
    expect(dark.listAction.backgroundColor).toBe(mixHex(d.card, d.primary, 0.13));
    expect(dark.listActionDone.backgroundColor).toBe(d.card);
  });
});
