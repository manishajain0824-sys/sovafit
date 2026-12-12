import { colors, type ColorToken } from '@caltracker/design-tokens';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { REFRESH_DARK } from './dark-refresh';
import { REFRESH_LIGHT } from './light-refresh';

// DT-3: the palette is the shared tokens in both themes (no refresh override), so it is made with two values.
it('the refresh maps equal the base tokens for every colour', () => {
  for (const k of Object.keys(colors.light) as ColorToken[]) {
    expect(REFRESH_LIGHT[k], `light ${k}`).toBe(colors.light[k]);
    expect(REFRESH_DARK[k], `dark ${k}`).toBe(colors.dark[k]);
  }
});

it('palette is made from the two base values only', () => {
  const src = readFileSync(join(__dirname, 'theme.ts'), 'utf8');
  expect(src).toMatch(/dynamicColor\(colors\.light\[k\], colors\.dark\[k\]\)\]/);
});

it('the tab bar does not branch on the refresh flags', () => {
  const src = readFileSync(join(__dirname, '../app/(app)/(tabs)/_layout.tsx'), 'utf8');
  expect(src).not.toMatch(/useTheme\(\)[^;]*\b(refresh|darkRefresh)\b|refresh \?/);
});
