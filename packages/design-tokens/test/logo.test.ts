import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOGO_MARK_PATH, LOGO_MARK_POINTS, LOGO_WORD_PARTS, colors, contrastRatio } from '../src/index';

const svg = readFileSync(join(__dirname, '../assets/logo-mark.svg'), 'utf8');
const lockup = readFileSync(join(__dirname, '../assets/logo-lockup.svg'), 'utf8');

describe('logo mark', () => {
  // The copper icon (PO, 2026-11-23): the light theme's deep copper tile with the ivory Step Up mark (refined cut R1, 2026-11-28).
  it('uses only the copper icon colours: deep copper tile, ivory mark', () => {
    const fills = [...svg.matchAll(/(?:fill|stroke)="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]!.toUpperCase());
    expect(new Set(fills)).toEqual(new Set([colors.light.primary, colors.light.bg].map((c) => c.toUpperCase())));
  });

  it('keeps the ivory mark readable on the tile at small sizes (≥ 3 : 1)', () => {
    expect(contrastRatio(colors.light.bg, colors.light.primary)).toBeGreaterThanOrEqual(3);
  });

  it('is named Sovafit for screen readers', () => {
    expect(svg).toContain('aria-label="Sovafit"');
  });

  it('is the Step Up mark from src/logo.ts (scripts/generate-logo.ts writes the assets)', () => {
    expect(svg).toContain(`d="${LOGO_MARK_PATH}"`);
    expect(lockup).toContain(`d="${LOGO_MARK_PATH}"`);
    for (const p of LOGO_WORD_PARTS) if (p.kind === 'path') expect(lockup).toContain(`d="${p.d}"`);
  });

  it('draws the logo mark readably on the page in both themes (≥ 3 : 1)', () => {
    for (const theme of ['light', 'dark'] as const) {
      expect(contrastRatio(colors[theme].logoMark, colors[theme].bg)).toBeGreaterThanOrEqual(3);
    }
  });

  it('lists the same corners as the mark path (used to fit the Android safe zone)', () => {
    expect('M' + LOGO_MARK_POINTS.map(([x, y]) => `${x} ${y}`).join(' L') + 'Z').toBe(LOGO_MARK_PATH);
  });
});
