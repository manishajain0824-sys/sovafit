import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, it } from 'vitest';

// Colours come from @caltracker/design-tokens via src/theme. Anything else is a raw colour that drifts.
const SRC = join(__dirname, '..');
const THEME = join(SRC, 'theme') + sep;
const RAW = /['"`]#[0-9a-fA-F]{3,8}['"`]|rgba?\(/;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}

it('has no raw colours outside src/theme', () => {
  const hits = files(SRC)
    .filter((f) => !f.startsWith(THEME))
    .flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => RAW.test(line))
        .map(({ line, i }) => `${relative(SRC, f)}:${i + 1}: ${line.trim()}`),
    );
  expect(hits).toEqual([]);
});

// iOS drew per-side border colours (borderTopColor…) in the wrong theme after a re-render when the in-app Appearance
// differs from the phone (thick dark lines in Light; build 13 review). Dividers are <Divider /> views instead.
// Files other open build-13 PRs are rewriting; each drops its own per-side borders (remove from here once merged).
const PER_SIDE_PENDING = ['app/(app)/coach/chat.tsx', 'components/messages/composer.tsx', 'app/(app)/food/add.tsx', 'app/(app)/coach-meals/[id].tsx', 'components/food/coach-meal-tile.tsx', 'components/community/post-item.tsx'];

it('has no per-side border colours', () => {
  const hits = files(SRC).filter((f) => !PER_SIDE_PENDING.includes(relative(SRC, f))).flatMap((f) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .map((line, i) => ({ line, i }))
      .filter(({ line }) => /border(Top|Bottom|Left|Right)Color\s*:\s*(palette|white|plannedText)\b/.test(line))
      .map(({ line, i }) => `${relative(SRC, f)}:${i + 1}: ${line.trim()}`),
  );
  expect(hits).toEqual([]);
});
