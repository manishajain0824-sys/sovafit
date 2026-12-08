import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

// A theme change (phone or the in-app Appearance) must reach every element on screen at once (owner report, 2 Dec
// 2026: some parts stayed in the old theme until the screen was left). These checks catch the ways it can't.
const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}

/** The text of each call `name(...)` in `s`, brackets balanced. */
function calls(s: string, name: string): { at: number; text: string }[] {
  const out: { at: number; text: string }[] = [];
  const re = new RegExp(`\\b${name}\\(`, 'g');
  for (let m = re.exec(s); m; m = re.exec(s)) {
    let i = m.index + m[0].length;
    for (let depth = 1; depth > 0 && i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') depth--;
    }
    out.push({ at: m.index, text: s.slice(m.index, i) });
  }
  return out;
}

const line = (s: string, at: number) => s.slice(0, at).split('\n').length;

/** A hook call's dependency list: the last `[...]` before its closing bracket ('' when it has none). */
const depsOf = (call: string) => /\[([^[\]]*)\]\s*,?\s*\)$/.exec(call)?.[1] ?? '';

it('reads a hook call’s dependency list', () => {
  expect(depsOf('useMemo(() => colors.text, [])')).toBe('');
  expect(depsOf('useMemo(() => [colors.text], [scheme, n])')).toBe('scheme, n');
});

// useTheme().colors are plain strings for the theme on screen now. Kept in a memo without the theme in its
// dependencies, in a ref or in state, they stay in the old theme after a switch.
it('never keeps a theme colour past a theme change', () => {
  const hits = files(SRC).flatMap((f) => {
    const s = readFileSync(f, 'utf8');
    const where = (at: number, why: string) => `${relative(SRC, f)}:${line(s, at)}: ${why}`;
    const memo = ['useMemo', 'useCallback'].flatMap((n) =>
      calls(s, n)
        .filter(({ text }) => /\bcolors\.[a-zA-Z]/.test(text))
        .filter(({ text }) => !/\b(colors|scheme|theme)\b/.test(depsOf(text)))
        .map(({ at }) => where(at, `${n} reads colors without colors/scheme in its dependencies`)),
    );
    const kept = ['useRef', 'useState'].flatMap((n) =>
      calls(s, n)
        .filter(({ text }) => /\bcolors\.[a-zA-Z]/.test(text))
        .map(({ at }) => where(at, `${n} keeps a theme colour`)),
    );
    const animated = calls(s, 'interpolate')
      .filter(({ text }) => /outputRange[^\]]*\b(colors|palette)\.[a-zA-Z]/.test(text))
      .map(({ at }) => where(at, 'an animated colour is fixed when the animation is made'));
    return [...memo, ...kept, ...animated];
  });
  expect(hits).toEqual([]);
});

// The in-app Appearance pins the shared colour objects in place (pinDynamicColors), which never reaches a screen
// already drawn; the signed-in navigator is keyed by useAppearanceKey, which moves on whenever needsRedraw says the
// screens can't follow by themselves (pin-colors.test.ts covers the rule), a late load at start included.
it('redraws the signed-in screens when the in-app Appearance changes', () => {
  const layout = readFileSync(join(SRC, 'app', '(app)', '_layout.tsx'), 'utf8');
  expect(layout).toMatch(/const (\w+) = useAppearanceKey\(\);[\s\S]*<Stack\s+key=\{\1\}/);
  const appearance = readFileSync(join(SRC, 'theme', 'use-appearance.ts'), 'utf8');
  expect(appearance).toMatch(/if \(needsRedraw\(before, shown\(next\)\)\) generation \+= 1;\s*listeners\.forEach/);
  // iOS applies in place; Android restarts the app's code instead (theme/android-theme.ts).
  expect(appearance).toMatch(/export async function setAppearance[^{]*\{\s*if \(android\) return setAppearanceAndroid\(next\);\s*apply\(next\);/);
  expect(appearance).toMatch(/export async function loadAppearance[^{]*\{[^}]*apply\(android \? START\.choice : await readAppearance/);
});

// iOS lets each screen set the status bar (UIViewControllerBasedStatusBarAppearance), so expo-status-bar's "auto"
// does nothing there: every navigator sets statusBarStyle from the theme.
it('sets the status bar from the theme on every navigator', () => {
  const layouts = files(join(SRC, 'app')).filter((f) => f.endsWith('_layout.tsx'));
  const stacks = layouts.filter((f) => /<Stack\b[\s\S]*?screenOptions=/.test(readFileSync(f, 'utf8')));
  const missing = stacks.filter((f) => !/statusBarStyle:\s*statusBarStyleFor\(/.test(readFileSync(f, 'utf8')));
  expect(missing.map((f) => relative(SRC, f))).toEqual([]);
});
