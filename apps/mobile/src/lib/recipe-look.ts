// Colours the shared-recipe screens take from the drawings. Pure, from the design tokens only.
import { accentLarge, hexAlpha, mixHex, shadowEdge, type ColorToken, type ThemeName } from '@caltracker/design-tokens';

type Colors = Record<ColorToken, string>;

/** Protein, carbs and fat on a recipe's calories card: slate shades in Light, orange to cream in Dark. */
export function macroCardColors(scheme: ThemeName, c: Colors) {
  if (scheme === 'dark') {
    return { protein: c.primary, carbs: mixHex(c.text, c.primary, 0.45), fat: mixHex(c.text, c.primary, 0.08), fatEdge: null, track: hexAlpha(c.text, 0.16) };
  }
  // Pale fat needs its outline to read on the white card.
  return { protein: c.primaryPressed, carbs: c.photoPrimary, fat: shadowEdge.light, fatEdge: c.controlEdge, track: c.track };
}

/** The soft accent tint: `amount` of the accent mixed into the card, inside the large accent border. */
export function accentTint(scheme: ThemeName, c: Colors, amount: number) {
  return { backgroundColor: mixHex(c.card, c.primary, amount), borderColor: accentLarge[scheme].border, borderWidth: 1.5 };
}
