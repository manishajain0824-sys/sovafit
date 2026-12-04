import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors, contrastRatio } from '@caltracker/design-tokens';
import { DARK_REFRESH_TOKENS } from '@/lib/dark-refresh';
import { REFRESH_TOKENS } from '@/lib/light-refresh';

// The redesigned Home's Pinned forms card (4 Dec 2026): a quiet wash from 12% brand into the card colour down to the
// plain card. Its words (text, and the secondary text2: the count and "4 sections · 28 questions") stay at least 4.5:1
// at both ends, in every look.
const hex = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const mix = (a: string, b: string, p: number) =>
  `#${hex(a)
    .map((v, i) => Math.round(v * p + hex(b)[i]! * (1 - p)).toString(16).padStart(2, '0'))
    .join('')}`;

const LOOKS = {
  light: colors.light,
  'light refresh': { ...colors.light, ...REFRESH_TOKENS },
  dark: colors.dark,
  'dark refresh': { ...colors.dark, ...DARK_REFRESH_TOKENS },
};

describe.each(Object.entries(LOOKS))('Pinned forms card in %s', (_look, c) => {
  const ends = [mix(c.brand, c.card, 0.12), c.card];
  it('text and text2 are at least 4.5:1 at both ends of the wash', () => {
    for (const bg of ends) {
      expect(contrastRatio(c.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.text2, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('the card CSS', () => {
  it('is the 12% wash, fainter than the Run an assessment card', () => {
    const css = readFileSync(join(__dirname, 'v2.module.css'), 'utf8');
    const rule = css.match(/\.card\[data-home-section='pinned'\] \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('background: linear-gradient(135deg, color-mix(in srgb, var(--ct-brand) 12%, var(--ct-card)) 0%, var(--ct-card) 70%);');
  });
  it('keeps its edge in the standard looks (a divider hairline; the refresh looks keep their own lift)', () => {
    const css = readFileSync(join(__dirname, 'v2.module.css'), 'utf8');
    const rule = css.match(/\.card\[data-home-section='pinned'\] \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('box-shadow: var(--ctx-lift, inset 0 0 0 1px var(--ct-divider));');
  });
});
