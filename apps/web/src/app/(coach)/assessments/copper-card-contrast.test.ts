import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors, contrastRatio } from '@caltracker/design-tokens';
import { DARK_REFRESH_TOKENS } from '@/lib/dark-refresh';
import { REFRESH_TOKENS } from '@/lib/light-refresh';

// The redesigned Home's copper "Run an assessment" card (.heroCopper, compact 4 Dec 2026): one plain linear gradient
// from 36% brand into the photo card (its lightest end) to 18% (its darkest; was 52% / 22% before the dual theme: Warm Sand on 52% #E27D3D is only 3.6 : 1), no glow, no picture. Its words must stay
// readable over all of it, in every look (Light, Dark, and each refresh).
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
  const ends = { lightest: mix(c.brand, c.photoCard, 0.36), darkest: mix(c.brand, c.photoCard, 0.18) };
  const stops = [0.18, 0.22, 0.27, 0.32, 0.36].map((p) => mix(c.brand, c.photoCard, p));

  it('the title and the caption (on-photo) are at least 4.5:1 everywhere on the card, both ends included', () => {
    for (const bg of [...stops, ends.lightest, ends.darkest]) expect(contrastRatio(c.onPhoto, bg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the card CSS', () => {
  const css = readFileSync(join(__dirname, 'assessments.module.css'), 'utf8');
  const card = css.match(/\.heroCopper \{[^}]*\}/)?.[0] ?? '';
  it('is the plain 52% → 22% gradient (no picture, no glow) with its caption in on-photo', () => {
    expect(card).toContain('linear-gradient(135deg, color-mix(in srgb, var(--ct-brand) 36%, var(--ct-photo-card)) 0%, color-mix(in srgb, var(--ct-brand) 18%, var(--ct-photo-card)) 100%)');
    expect(card).not.toMatch(/radial-gradient|url\(/);
    expect(css).toMatch(/\.heroCopper > \.heroLead \{[^}]*color: var\(--ct-on-photo\);/);
    // The caption wraps on narrow phones; it is never cut off.
    expect(css.match(/\.heroCopper > \.heroLead \{[^}]*\}/)?.[0]).not.toMatch(/nowrap|ellipsis|overflow/);
    expect(css).not.toMatch(/anatomy/i);
  });
});
