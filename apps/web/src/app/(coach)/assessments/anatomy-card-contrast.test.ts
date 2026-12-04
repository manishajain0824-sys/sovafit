import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors, contrastRatio } from '@caltracker/design-tokens';
import { REFRESH_TOKENS } from '@/lib/light-refresh';

// The redesigned Home's copper "Run an assessment" card (.heroAnatomy): a linear gradient from 52% to 22% brand into
// the photo card, with a 38% brand glow at the top right. Its lightest point is at most 1 - 0.48 × 0.62 ≈ 70% brand;
// its darkest 22%. Its words and the Start button's ring must stay readable over all of it, in every look.
const hex = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const mix = (a: string, b: string, p: number) =>
  `#${hex(a)
    .map((v, i) => Math.round(v * p + hex(b)[i]! * (1 - p)).toString(16).padStart(2, '0'))
    .join('')}`;

const LOOKS = {
  light: colors.light,
  dark: colors.dark,
  refresh: { ...colors.light, ...REFRESH_TOKENS },
};

describe.each(Object.entries(LOOKS))('Run an assessment card in %s', (_look, c) => {
  const stops = [0.22, 0.37, 0.52, 0.7].map((p) => mix(c.brand, c.photoCard, p));

  it('the lead line and the hint (on-photo) are at least 4.5:1 everywhere on the card', () => {
    for (const bg of stops) expect(contrastRatio(c.onPhoto, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('the Start button ring (on-photo) is at least 3:1 everywhere on the card', () => {
    for (const bg of stops) expect(contrastRatio(c.onPhoto, bg)).toBeGreaterThanOrEqual(3);
  });
});

describe('the card CSS', () => {
  const css = readFileSync(join(__dirname, 'assessments.module.css'), 'utf8');
  it('uses on-photo (not on-photo2) for the lead and hint, and rings Start in on-photo', () => {
    expect(css).toMatch(/\.heroAnatomy > \.heroHint, \.heroAnatomy > \.heroLead \{ color: var\(--ct-on-photo\); \}/);
    expect(css).toMatch(/\.heroAnatomy \.heroStartPicture \{ box-shadow: inset 0 0 0 1\.5px var\(--ct-on-photo\); \}/);
    expect(css).not.toMatch(/\.heroAnatomy > \.heroHint \{ color: var\(--ct-on-photo2\)/);
  });
});
