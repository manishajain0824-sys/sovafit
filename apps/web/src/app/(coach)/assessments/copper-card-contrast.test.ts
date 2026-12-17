import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors, contrastRatio } from '@caltracker/design-tokens';
import { DARK_REFRESH_TOKENS } from '@/lib/dark-refresh';
import { REFRESH_TOKENS } from '@/lib/light-refresh';

// The redesigned Home's "Run an assessment" card (.heroCopper), in the painter look (P19, rule 27): the page's one hero. The card
// fill with the faint glow in its top-left corner (the glow at its strongest, where the title sits). Its words (text, and the
// caption in text2) must stay readable over all of it, in every look.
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

describe.each(Object.entries(LOOKS))('Run an assessment card in %s', (_look, c) => {
  // The hero glow is at most 22% of the primary (rule 27); measure at that peak and on the plain card.
  const stops = [c.card, mix(c.primary, c.card, 0.22)];
  it('the title (text) and the caption (text2) are at least 4.5:1 over the whole card, the glow peak included', () => {
    for (const bg of stops) {
      expect(contrastRatio(c.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.text2, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('the card CSS', () => {
  const css = readFileSync(join(__dirname, 'assessments.module.css'), 'utf8');
  const card = css.match(/\.heroCopper \{[^}]*\}/)?.[0] ?? '';
  it('is the painter hero: accent border, top-left glow on the card fill, sh-lg, page text colour', () => {
    expect(card).toContain('border: 1px solid var(--ct-hero-border)');
    expect(card).toContain('radial-gradient(240px 100px at 0 0, var(--ct-hero-glow), transparent 72%), var(--ct-card)');
    expect(card).toContain('var(--ct-shadow-lg)');
    expect(card).toContain('color: var(--ct-text);');
    expect(card).not.toMatch(/url\(|on-photo|photo-card/);
  });
  it('keeps its caption in text2 and wraps it on narrow phones; it is never cut off', () => {
    expect(css).toMatch(/\.heroCopper > \.heroLead \{[^}]*color: var\(--ct-text2\);/);
    expect(css.match(/\.heroCopper > \.heroLead \{[^}]*\}/)?.[0]).not.toMatch(/nowrap|ellipsis|overflow/);
    expect(css).not.toMatch(/anatomy/i);
  });
});
