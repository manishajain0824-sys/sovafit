import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { cardLevels } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { bigTotalImage, heroGlowImage, longCardImage, tileWashImage } = await import('./painter-style');
const { recipePageLook } = await import('./painter-recipe');

/**
 * React Native's OWN reader of `backgroundImage` (Libraries/StyleSheet/processBackgroundImage.js), compiled here the way
 * the app compiles it. A gradient it cannot read is dropped without a word: the card just shows flat (the hero's corner
 * glow never drew on iPhone until 24 Dec 2026, because its position was written "0 0" and the reader wants px or %).
 */
type Gradient = { type: string; size?: unknown; position?: unknown; colorStops: { color: unknown; position: unknown }[] };
function reactNativeReader(): (css: string) => Gradient[] {
  const require = createRequire(import.meta.url);
  const from = (pkg: string, at: string) => dirname(require.resolve(`${pkg}/package.json`, { paths: [at] }));
  const rn = from('react-native', process.cwd());
  // Babel and the React Native preset are the ones Expo builds the app with (not our own dependencies).
  const preset = from('babel-preset-expo', from('expo', process.cwd()));
  const babel = require(require.resolve('@babel/core', { paths: [preset] })) as { transformFileSync: (f: string, o: object) => { code: string } };
  const file = `${rn}/Libraries/StyleSheet/processBackgroundImage.js`;
  const { code } = babel.transformFileSync(file, { babelrc: false, configFile: false, presets: [require.resolve('@react-native/babel-preset', { paths: [preset] })] });
  // Colours go through React Native's own colour reader too; null (not a colour) drops the gradient, as on the phone.
  const colour = require(require.resolve('@react-native/normalize-colors', { paths: [rn] })) as (c: unknown) => number | null;
  const mod = { exports: {} as { default?: (css: string) => Gradient[] } };
  const load = (id: string): unknown => (id.includes('processColor') ? { default: colour } : createRequire(file)(id));
  // Runs React Native's own file, compiled above: there is no other way to load a Flow file in a test.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const run = new Function('module', 'exports', 'require', code) as (m: typeof mod, e: typeof mod.exports, r: typeof load) => void;
  run(mod, mod.exports, load);
  return mod.exports.default!;
}
const read = reactNativeReader();
const themes = ['light', 'dark'] as const;

describe('the gradients the cards draw are ones React Native can read', () => {
  it('the reader itself: px, % and words are read; a bare 0 drops the whole gradient', () => {
    const glow = cardLevels.light.heroGlow;
    expect(read(`radial-gradient(240px 100px at 0px 0px, ${glow}, transparent 72%)`)).toHaveLength(1);
    expect(read(`radial-gradient(240px 100px at 0 0, ${glow}, transparent 72%)`)).toEqual([]);
    expect(read('linear-gradient(90deg, not-a-colour, transparent)')).toEqual([]);
  });

  it.each(themes)('the hero corner glow in %s: an ellipse 240 by 100 from the top-left corner, two colours', (t) => {
    const [glow, ...rest] = read(heroGlowImage(t));
    expect(rest).toEqual([]);
    expect(glow).toMatchObject({ type: 'radial-gradient', shape: 'ellipse', size: { x: 240, y: 100 }, position: { top: 0, left: 0 } });
    expect(glow.colorStops).toHaveLength(2);
    expect(glow.colorStops.every((s) => s.color !== null)).toBe(true);
  });

  it.each(themes)('the big total on a first-time summary in %s: the accent wash from the corner', (t) => {
    const [wash, ...rest] = read(bigTotalImage(t));
    expect(rest).toEqual([]);
    expect(wash).toMatchObject({ type: 'linear-gradient' });
    expect(wash.colorStops).toHaveLength(2);
    expect(wash.colorStops.every((s) => s.color !== null)).toBe(true);
  });

  it.each(themes)('the tile wash and the long card in %s are read whole', (t) => {
    expect(read(tileWashImage(t))).toHaveLength(1);
    const long = longCardImage(t);
    expect(read(long)).toHaveLength(long.split('linear-gradient(').length - 1);
  });
});

describe('the recipe page gradients', () => {
  it('hero, nutrition, servings and the fade are all read, in both themes', () => {
    for (const scheme of themes) {
      const look = recipePageLook(scheme);
      for (const css of [look.hero.backgroundImage, look.nutrition.backgroundImage, look.servings.backgroundImage, look.fade]) expect(read(css)).toHaveLength(1);
    }
  });
});
