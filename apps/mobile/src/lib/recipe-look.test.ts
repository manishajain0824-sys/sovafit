// Colours of the sharing screens as drawn (share-recipe drawing v3; macro tokens: shopping-everywhere APPROVED.md).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { colors, hexAlpha, mixHex, shadowEdge } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { accentTint, macroCardColors } from './recipe-look';

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('the calories card on a shared recipe', () => {
  it('Light uses slate shades only, with an outline on fat', () => {
    expect(macroCardColors('light', colors.light)).toEqual({ protein: colors.light.primaryPressed, carbs: colors.light.photoPrimary, fat: shadowEdge.light, fatEdge: colors.light.controlEdge, track: colors.light.track });
  });

  it('Dark is orange, peach and cream on a faint track', () => {
    expect(macroCardColors('dark', colors.dark)).toEqual({
      protein: colors.dark.primary,
      carbs: mixHex(colors.dark.text, colors.dark.primary, 0.45),
      fat: mixHex(colors.dark.text, colors.dark.primary, 0.08),
      fatEdge: null,
      track: hexAlpha(colors.dark.text, 0.16),
    });
  });

  it('is what the card draws, not the Food tab colours', () => {
    const card = src('components/food/macro-card.tsx');
    expect(card).toContain('macroCardColors(scheme, colors)');
    expect(card).not.toContain('macroColor');
  });
});

describe('the soft accent tint on sharing', () => {
  it('mixes the accent into the card, with the large accent border', () => {
    expect(accentTint('light', colors.light, 0.12)).toEqual({ backgroundColor: mixHex(colors.light.card, colors.light.primary, 0.12), borderColor: mixHex(colors.light.divider, colors.light.primary, 0.55), borderWidth: 1.5 });
  });

  it('is on the share row, the update button and the sheet note, with accent icons', () => {
    const row = src('components/food/recipe-share-row.tsx');
    expect(row).toContain('accentTint(scheme, colors, 0.12)');
    expect(row).toContain('accentTint(scheme, colors, 0.13)');
    expect(row).toContain('<ShareIcon size={18} color={colors.primary} />');
    expect(row).toContain('<RefreshIcon size={18} color={colors.primary} />');
    expect(row).toContain('<RefreshIcon size={16} color={colors.primary} />');
    expect(row).toContain('<ChevronIcon size={18} color={colors.primary} />');
    const sheet = src('components/food/recipe-share-sheet.tsx');
    expect(sheet).toContain('accentTint(scheme, colors, 0.11)');
    expect(sheet).toContain('<PeopleIcon size={20} color={colors.primary} />');
  });
});

describe('the toast once its words wrap', () => {
  it('is a card with normal corners at large text, so no word is cut by the oval', () => {
    const toast = src('components/ui/toast.tsx');
    expect(toast).toContain('const large = useLargeText();');
    expect(toast).toContain('borderRadius: large ? radius.card : radius.pill');
  });
});
