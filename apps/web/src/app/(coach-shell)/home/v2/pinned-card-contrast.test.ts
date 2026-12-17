import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors, contrastRatio } from '@caltracker/design-tokens';
import { DARK_REFRESH_TOKENS } from '@/lib/dark-refresh';
import { REFRESH_TOKENS } from '@/lib/light-refresh';

// The redesigned Home's Pinned forms card (painter, P19): a plain L1 card (edge hairline, sh-md, no wash). Its words (text,
// and the secondary text2: the count and "4 sections · 28 questions") stay at least 4.5:1 on the card, in every look.
const LOOKS = {
  light: colors.light,
  'light refresh': { ...colors.light, ...REFRESH_TOKENS },
  dark: colors.dark,
  'dark refresh': { ...colors.dark, ...DARK_REFRESH_TOKENS },
};

describe.each(Object.entries(LOOKS))('Pinned forms card in %s', (_look, c) => {
  const ends = [c.card];
  it('text and text2 are at least 4.5:1 on the card', () => {
    for (const bg of ends) {
      expect(contrastRatio(c.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.text2, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('the card CSS', () => {
  const css = readFileSync(join(__dirname, 'v2.module.css'), 'utf8');
  it('is a plain L1 card: no special wash for Pinned forms', () => {
    expect(css).not.toMatch(/\.card\[data-home-section='pinned'\] \{/);
  });
  it('every section card has the edge hairline and sh-md', () => {
    const rule = css.match(/\n\.card \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('border: 1px solid var(--ct-card-edge);');
    expect(rule).toContain('box-shadow: var(--ct-shadow-md), inset 0 1px 0 var(--ct-card-highlight);');
  });
});
