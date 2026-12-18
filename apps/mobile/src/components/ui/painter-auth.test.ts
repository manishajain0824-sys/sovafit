import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cardLevels, colors, contrastRatio, shadow } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { AUTH_FIRST_ERROR_AT, AUTH_TITLE_GAP, authCardStyle, authGlowAt, authPlainCardStyle, authCentredLeadStyle, authErrorColor, authGlowPeak, authLeadStrongStyle, authLeadStyle, authNoteStyle, authSpinnerColor, authTitleStyle } = await import('./painter-auth');

const themes = ['light', 'dark'] as const;
const src = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8');

describe.each(themes)('auth card and text in %s', (t) => {
  const c = colors[t];
  const surfaces = { card: c.card, glowPeak: authGlowPeak(t) };

  it('card is the hero: accent border, shadow.lg, 20 x 18 padding, 14 gap', () => {
    expect(authCardStyle(t)).toMatchObject({ backgroundColor: c.card, borderColor: cardLevels[t].heroBorder, boxShadow: shadow.lg[t], paddingVertical: 20, paddingHorizontal: 18, gap: 14 });
    expect(AUTH_TITLE_GAP).toBe(6);
  });

  it('title is the serif page title in the text colour; note and leads are 13/600 text2', () => {
    expect(authTitleStyle(t)).toMatchObject({ fontFamily: 'serif-700', fontSize: 30, lineHeight: 33, color: c.text });
    for (const s of [authNoteStyle(t), authLeadStyle(t), authCentredLeadStyle(t)]) expect(s).toMatchObject({ fontSize: 13, lineHeight: 18, color: c.text2 });
    expect(authCentredLeadStyle(t).textAlign).toBe('center');
    expect(authLeadStrongStyle(t)).toMatchObject({ fontSize: 13, color: c.text });
  });

  it('large text wraps: no style truncates or fixes a height', () => {
    for (const s of [authTitleStyle(t), authNoteStyle(t), authLeadStyle(t), authLeadStrongStyle(t), authCentredLeadStyle(t)]) {
      expect(s).not.toHaveProperty('height');
      expect(s).not.toHaveProperty('maxHeight');
    }
    expect(authCardStyle(t)).not.toHaveProperty('height');
  });

  it('glow peak is the card under the full corner glow (lighter than the card in Dark, darker in Light)', () => {
    expect(authGlowPeak(t)).not.toBe(c.card);
    expect(authGlowPeak(t)).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });

  it('error text >= 4.5 : 1 on the card, and where the first error can sit under the glow', () => {
    expect(authErrorColor(t)).toBe(c.error);
    expect(contrastRatio(authErrorColor(t), c.card)).toBeGreaterThanOrEqual(4.5);
    const { x, y } = AUTH_FIRST_ERROR_AT;
    expect(y).toBeGreaterThanOrEqual(60);
    // Every point of the error row from there on (right along the row, and lower down) is at most this bright.
    for (const [dx, dy] of [[0, 0], [0, 18], [40, 0], [200, 0]]) expect(contrastRatio(authErrorColor(t), authGlowAt(t, x + dx, y + dy))).toBeGreaterThanOrEqual(4.5);
  });

  it('plain card (error first row) is L1 with no glow, same padding', () => {
    expect(authPlainCardStyle(t)).toMatchObject({ backgroundColor: c.card, borderColor: cardLevels[t].edge, paddingVertical: 20, paddingHorizontal: 18, gap: 14 });
    expect(contrastRatio(authErrorColor(t), c.card)).toBeGreaterThanOrEqual(4.5);
  });

  it('glow fades out: none past the ellipse stop', () => {
    expect(authGlowAt(t, 240, 100)).toBe(c.card);
    expect(authGlowAt(t, 0, 0)).toBe(authGlowPeak(t));
  });

  it.each(Object.entries(surfaces))('notice and lead text (text2) >= 4.5 : 1 on %s', (_, bg) => {
    expect(contrastRatio(authLeadStyle(t).color as string, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(authNoteStyle(t).color as string, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.entries(surfaces))('title and strong lead (text) >= 4.5 : 1 on %s', (_, bg) => {
    expect(contrastRatio(authTitleStyle(t).color as string, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(authLeadStrongStyle(t).color as string, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('spinner is primary and >= 3 : 1 on the card and the page', () => {
    expect(authSpinnerColor(t)).toBe(c.primary);
    expect(contrastRatio(authSpinnerColor(t), c.card)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(authSpinnerColor(t), c.bg)).toBeGreaterThanOrEqual(3);
  });
});

describe('auth screens keep their wiring', () => {
  it('ErrorText draws palette.error (the token the contrast tests check)', () => {
    expect(src('components/ui/text-field.tsx')).toMatch(/fieldError: \{ color: palette\.error/);
  });
  it('no auth screen truncates text', () => {
    for (const f of ['components/auth-shell.tsx', 'app/(auth)/sign-in.tsx', 'app/(auth)/forgot-password.tsx', 'app/auth/confirmed.tsx', 'app/invite/[token].tsx']) {
      expect(src(f)).not.toMatch(/numberOfLines|ellipsizeMode/);
    }
  });
  it('the form card is the hero card; the confirmed failure card (error first) is L1', () => {
    expect(src('components/auth-shell.tsx')).toMatch(/<Card variant="hero" style=\{authCardStyle\(scheme\)\}>/);
    expect(src('app/auth/confirmed.tsx')).toMatch(/<Card variant="l1" style=\{authPlainCardStyle\(scheme\)\}>/);
  });
});
