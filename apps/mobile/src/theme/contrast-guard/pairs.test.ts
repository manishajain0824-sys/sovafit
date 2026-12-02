import { contrastRatio } from '@caltracker/design-tokens';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { GRAPHIC_FILLS, ON_COLOURS } from './pairs';
import type { Pair } from './scan';
import { colourTable } from './table';

vi.mock('../dynamic-color', () => ({
  dynamicColor: (light: string, dark: string) => ({ light, dark }),
  pinDynamicColors: () => {},
}));

const table = async () => colourTable(await import('../theme'));

/** Relative luminance from the contrast against black: (L + 0.05) / 0.05. */
const lum = (c: string) => contrastRatio(c, '#000000') * 0.05 - 0.05;
/** A fill follows the page when it is light in Light and dark in Dark (the theme's text then reads on it). */
const follows = (p: Pair) => lum(p.light) > 0.18 && lum(p.dark) < 0.18;
const seeThrough = (c: string) => /^rgba\(/i.test(c) && !/,\s*1\s*\)$/.test(c);

describe('on-colours (Light and Dark)', () => {
  it('every on-colour reads on its fill in both themes', async () => {
    const t = await table();
    const fails = ON_COLOURS.flatMap(({ bg, on, min }) =>
      on.flatMap((fg) => {
        const b = t[bg];
        const f = t[fg];
        if (!b || !f) return [`${fg} on ${bg}: unknown colour name`];
        return (['light', 'dark'] as const)
          .map((m) => ({ m, r: contrastRatio(f[m], b[m]) }))
          .filter(({ r }) => r < min)
          .map(({ m, r }) => `${fg} on ${bg}: ${r.toFixed(2)} : 1 in ${m} (needs ${min})`);
      }),
    );
    expect(fails).toEqual([]);
  });

  it('every fill that does not follow the page has its on-colours listed in pairs.ts', async () => {
    const t = await table();
    const listed = new Set([...ON_COLOURS.map((p) => p.bg), ...GRAPHIC_FILLS]);
    const src = join(__dirname, '..', '..');
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : []));
    const missing = new Set<string>();
    for (const f of files(src)) {
      for (const m of readFileSync(f, 'utf8').matchAll(/backgroundColor:\s*([A-Za-z_][\w.]*)/g)) {
        const name = m[1];
        const p = t[name];
        if (!p || seeThrough(p.light) || seeThrough(p.dark) || follows(p) || listed.has(name)) continue;
        missing.add(`${name} (${relative(src, f)})`);
      }
    }
    expect([...missing], 'Add each fill to ON_COLOURS (with the text colour that goes on it) or GRAPHIC_FILLS').toEqual([]);
  });

  it('knows which fills follow the page', async () => {
    const t = await table();
    expect(follows(t['palette.card'])).toBe(true);
    expect(follows(t['palette.brandDot'])).toBe(false);
    expect(follows(t['palette.selected'])).toBe(false);
    expect(follows(t['photoCard.bg'])).toBe(false);
  });
});
