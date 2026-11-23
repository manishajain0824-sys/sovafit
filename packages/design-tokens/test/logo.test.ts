import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const svg = readFileSync(join(__dirname, '../assets/logo-mark.svg'), 'utf8');

describe('logo mark', () => {
  // The app icon source keeps its original colours until the PO approves a new icon (the 2026-11-23 theme changes the
  // screens only; the in-app logo is coloured through tokens).
  it('uses only the icon colours: lime tile, ink ring, blue dot', () => {
    const fills = [...svg.matchAll(/(?:fill|stroke)="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]!.toUpperCase());
    expect(new Set(fills)).toEqual(new Set(['#C8F169', '#121212', '#B9E3FF']));
  });

  it('is named CalTracker for screen readers', () => {
    expect(svg).toContain('aria-label="CalTracker"');
  });
});
