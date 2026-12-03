import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

// Light-theme refresh (approved mockup, 3 Dec 2026): primary, brand and meter are the bright orange #D96828, which is
// 3.4 : 1 on the card and 2.9 : 1 on the page, so it is never a TEXT colour (fills, progress, icons and the selected tab
// icon only). Orange words use copperText (the burnt orange, 5.6 : 1). smallPrimary and dinoTag are button fills.
const SRC = join(__dirname, '..');
const ORANGE_TEXT = /\bcolor\s*:\s*(?:(?:palette|colors|theme\.colors|c)\.(?:primary|brand|meter)|smallPrimary|dinoTag)\b/;

/**
 * Reviewed exceptions: `file: style key`. Only glyph marks that are not words, held to the 3 : 1 graphics rule
 * (bright orange is 3.4 : 1 on the white day tiles they sit on).
 */
const ALLOWED = new Set([
  'app/(app)/(tabs)/workouts.tsx: pip', // the ● under a planned day in the week strip
  'components/food/day-strip.tsx: pip', // the ● under a day with meals in Food's strip
]);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

it('never uses the bright orange (primary, brand, meter) or a small-button fill as a text colour', () => {
  const hits = files(SRC).flatMap((f) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .map((line, i) => ({ line, i }))
      .filter(({ line }) => ORANGE_TEXT.test(line))
      .map(({ line, i }) => ({ key: `${relative(SRC, f)}: ${/^\s*(\w+)\s*:/.exec(line)?.[1] ?? '?'}`, where: `${relative(SRC, f)}:${i + 1}: ${line.trim()}` }))
      .filter(({ key }) => !ALLOWED.has(key))
      .map(({ where }) => where),
  );
  expect(hits).toEqual([]);
});

it('catches the patterns it is meant to', () => {
  for (const bad of ["  label: { color: palette.primary },", "<Text style={{ color: colors.brand }}>", "x: { color: palette.meter }", "y: { color: smallPrimary }"]) {
    expect(ORANGE_TEXT.test(bad)).toBe(true);
  }
  for (const ok of ["fill: { backgroundColor: palette.primary }", "link: { color: palette.copperText }", "<Svg stroke={palette.brand} />"]) {
    expect(ORANGE_TEXT.test(ok)).toBe(false);
  }
});
