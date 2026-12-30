// The client recipe page's cards, as drawn (Luis, 29 Dec 2026; feedback/2026-12-29-shopping-everywhere/drawing-v10/g.py).
// Pure functions from the design tokens, so Light and Dark are unit-tested without a renderer.
import { accentLarge, accentSmall, cardLevels, colors, mixHex, shadow, shadowEdge, withAlpha, type ThemeName } from '@caltracker/design-tokens';
import type { ViewStyle } from 'react-native';
import { leftEdgeLine } from './painter-style';

/** Hero and nutrition cards: corner radius and accent outline. */
const BIG_RADIUS = 22;
const OUTLINE = 1.5;

export function recipePageLook(scheme: ThemeName) {
  const c = colors[scheme];
  const dark = scheme === 'dark';
  const tint = (alpha: number) => mixHex(c.card, c.primary, alpha);
  const big: ViewStyle = { backgroundColor: c.card, borderRadius: BIG_RADIUS, borderWidth: OUTLINE, borderColor: accentLarge[scheme].border, gap: 0 };
  // "Add to shopping list" and, once added, "On your list": the same shape and shadow, tinted or plain.
  const listAction: ViewStyle = { minHeight: 50, borderRadius: 16, borderWidth: OUTLINE, borderColor: accentLarge[scheme].border, backgroundColor: tint(0.13), boxShadow: `0px 4px 12px ${withAlpha(c.primary, 0.14)}` };
  return {
    listAction,
    listActionDone: { ...listAction, backgroundColor: c.card, borderColor: c.controlEdge },
    hero: { ...big, paddingVertical: 16, paddingLeft: 20, paddingRight: 18, backgroundImage: `linear-gradient(135deg, ${tint(0.15)} 0%, ${c.card} 42%)`, boxShadow: `0px 8px 22px ${withAlpha(c.primary, 0.15)}` },
    nutrition: {
      ...big,
      paddingTop: 10,
      paddingBottom: 16,
      paddingLeft: 20,
      paddingRight: 18,
      backgroundImage: `linear-gradient(135deg, ${tint(dark ? 0.24 : 0.22)} 0%, ${tint(0.05)} 45%, ${c.card} 100%)`,
      boxShadow: `0px 10px 26px ${withAlpha(c.primary, 0.2)}`,
    },
    /** The nutrition card's curved left line: 4 px, inside its outline. */
    nutritionLine: leftEdgeLine(BIG_RADIUS - OUTLINE, 4, accentSmall[scheme].line),
    macro: {
      protein: { backgroundColor: dark ? c.primary : c.primaryPressed },
      carbs: { backgroundColor: dark ? mixHex(c.text, c.primary, 0.45) : c.photoPrimary },
      fat: dark ? { backgroundColor: mixHex(c.text, c.primary, 0.08) } : { backgroundColor: shadowEdge.light, borderWidth: 1, borderColor: c.controlEdge },
    } satisfies Record<'protein' | 'carbs' | 'fat', ViewStyle>,
    /** The empty part of a macro's bar. */
    track: dark ? withAlpha(c.text, 0.16) : c.track,
    /** "Servings to prepare": a list-row card (its curved line comes from the kit) with a soft wash from that side. */
    servings: { borderRadius: 18, paddingVertical: 12, paddingLeft: 20, paddingRight: 14, backgroundImage: `linear-gradient(90deg, ${tint(0.12)} 0%, ${c.card} 45%)`, boxShadow: shadow.md[scheme] },
    stepper: { flexDirection: 'row', alignItems: 'center', padding: 5, borderRadius: 26, backgroundColor: c.fill, borderWidth: 1, borderColor: c.divider },
    stepButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.card, borderWidth: 1, borderColor: cardLevels[scheme].edge, alignItems: 'center', justifyContent: 'center', boxShadow: shadow.sm[scheme] },
    /** The page fades out above the button at the foot. */
    fade: `linear-gradient(180deg, ${withAlpha(c.bg, 0)} 0%, ${c.bg} 100%)`,
  } as const satisfies Record<string, unknown>;
}
