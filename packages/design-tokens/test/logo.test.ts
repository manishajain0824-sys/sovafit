import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors, contrastRatio } from '../src/index';

const svg = readFileSync(join(__dirname, '../assets/logo-mark.svg'), 'utf8');

describe('logo mark', () => {
  // The copper icon (PO, 2026-11-23): the light theme's deep copper tile with an ivory letter (S since 2026-11-28) and dot.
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
});
