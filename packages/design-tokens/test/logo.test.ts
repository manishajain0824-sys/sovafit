import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LOGO_FAVICON_PIXELS,
  LOGO_LOCKUP,
  LOGO_MARK,
  LOGO_TINY_MARK,
  LOGO_WORD_PARTS,
  colors,
  contrastRatio,
  logoLockupSvg,
  logoMarkSvg,
  logoTinyMarkSvg,
  logoUid,
} from '../src/index';

const asset = (name: string) => readFileSync(join(__dirname, '../assets', name), 'utf8');

describe('logo: the Sova owl', () => {
  it('the master app icon and the lockups are drawn from src/logo.ts (scripts/generate-logo.ts writes the assets)', () => {
    for (const name of ['logo-mark.svg', 'logo-mark-flat.svg', 'logo-mark-light.svg', 'logo-mark-mono.svg', 'logo-lockup.svg', 'logo-lockup-dark.svg']) {
      const svg = asset(name);
      for (const d of [LOGO_MARK.brows, LOGO_MARK.sShield, LOGO_MARK.swash, LOGO_MARK.a]) expect(svg, name).toContain(`d="${d}"`);
    }
    for (const name of ['logo-mark-tiny.svg', 'logo-lockup-small.svg', 'logo-lockup-dark-small.svg']) {
      const svg = asset(name);
      for (const d of [LOGO_TINY_MARK.swash, LOGO_TINY_MARK.tuft, LOGO_TINY_MARK.beak]) expect(svg, name).toContain(`d="${d}"`);
    }
    for (const name of ['logo-lockup.svg', 'logo-lockup-small.svg']) {
      for (const p of LOGO_WORD_PARTS) if (p.kind === 'path') expect(asset(name)).toContain(`d="${p.d}"`);
    }
  });

  it('is named Sovafit for screen readers', () => {
    expect(asset('logo-mark.svg')).toContain('aria-label="Sovafit"');
    expect(asset('logo-lockup.svg')).toContain('aria-label="Sovafit"');
  });

  it('cuts the eyes under the brows and the right brow under the S, with ids from the given prefix', () => {
    const svg = logoMarkSvg({ fill: '#000', uid: 'x' });
    expect(svg).toContain('<mask id="x-eyecut"');
    expect(svg).toContain('<mask id="x-browcut"');
    expect(svg).toContain('mask="url(#x-eyecut)"');
    expect(svg).toContain('mask="url(#x-browcut)"');
    expect(svg).toContain(`stroke-width="${2 * LOGO_MARK.gap}"`);
  });

  it('draws every part in the one given paint (single-colour logo)', () => {
    const paints = (s: string) =>
      new Set([...s.replace(/<mask[\s\S]*?<\/mask>/g, '').matchAll(/(?:fill|stroke)="([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== 'none'));
    expect(paints(logoMarkSvg({ fill: 'currentColor' }))).toEqual(new Set(['currentColor']));
    expect(paints(logoTinyMarkSvg('currentColor'))).toEqual(new Set(['currentColor']));
  });

  it('the tiny owl has no masks or ids (safe to repeat on a page)', () => {
    expect(logoTinyMarkSvg('#000')).not.toMatch(/id=|mask/);
  });

  it('turns any string into a safe id prefix', () => {
    expect(logoUid(':r1:')).toBe('sovar1');
    expect(logoUid('«R2»')).toBe('sovaR2');
  });

  it('lays the lockup out like the approved round-4 lockups (owl 90 tall, wordmark after 22 units of air)', () => {
    // owl optically centred on the word: its point 14 below the baseline, the box still 102 tall with the word at the same x
    expect(LOGO_LOCKUP.full.viewBox).toBe('-6 -42 351.61 102');
    expect(LOGO_LOCKUP.full.mark).toBe('translate(-29.525 -54.275) scale(0.10563)');
    expect(LOGO_LOCKUP.full.word).toBe('translate(95.363 0)');
    expect(LOGO_LOCKUP.small.height).toBe(102);
    expect(logoLockupSvg({ cut: 'small', mark: '#B8734F', word: '#F3E9DE' })).not.toContain('mask');
  });

  it('the hand-pixelled favicons are square, whole-pixel grids', () => {
    for (const size of [16, 32] as const) {
      const { rows } = LOGO_FAVICON_PIXELS[size];
      expect(rows).toHaveLength(size);
      for (const row of rows) expect(row).toMatch(new RegExp(`^[#.]{${size}}$`));
    }
  });

  it('draws the owl readably on the page in both themes (≥ 3 : 1)', () => {
    for (const theme of ['light', 'dark'] as const) {
      expect(contrastRatio(colors[theme].logoMark, colors[theme].bg)).toBeGreaterThanOrEqual(3);
    }
  });

  it('the dark lockup is the secondary-copper owl (logo unchanged by the dual theme) with the ivory wordmark', () => {
    expect(colors.dark.logoMark).toBe('#B8734F');
    expect(asset('logo-lockup-dark.svg')).toContain(`"${colors.dark.logoMark}"`);
  });
});
