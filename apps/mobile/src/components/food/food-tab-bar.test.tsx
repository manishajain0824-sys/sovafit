import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { colors } from '@caltracker/design-tokens';
import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
const env = vi.hoisted(() => ({ large: false, scheme: 'light' }));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, View: 'View', Text: 'Text', Pressable: 'Pressable' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path', Rect: 'Rect' }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => env.large }));
vi.mock('@/theme/theme', () => ({ pressedOpacity: 0.75 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: env.scheme }) }));
vi.mock('./food-type', () => ({ font: (weight: number, size: number) => ({ weight, size }) }));
vi.mock('./recipe-tab-icons', () => ({ RecipeTabIcon: 'RecipeTabIcon' }));

const { FoodTabBar } = await import('./food-tab-bar');

type El = { type: unknown; props: Record<string, unknown> };
// Function components (the icon) are run so what they draw is seen too.
function all(node: unknown): El[] {
  if (Array.isArray(node)) return node.flatMap(all);
  if (typeof node !== 'object' || node === null || !('props' in node)) return [];
  const el = node as El;
  if (typeof el.type === 'function') return [el, ...all((el.type as (p: unknown) => unknown)(el.props))];
  return [el, ...all(el.props.children)];
}
const style = (el: El): Record<string, unknown> => {
  const s = el.props.style;
  const list = typeof s === 'function' ? (s as (p: { pressed: boolean }) => unknown)({ pressed: false }) : s;
  return Object.assign({}, ...[list].flat(3).filter(Boolean)) as Record<string, unknown>;
};

type Value = Parameters<typeof FoodTabBar>[0]['value'];
const draw = (value: Value = 'search', assigned = 3, onPick: (k: string) => void = () => undefined) => all(FoodTabBar({ value, assigned, onPick }));
const tabs = (els: El[]) => els.filter((e) => e.type === 'Pressable');
const words = (els: El[]) => els.filter((e) => e.type === 'Text' && !String(e.props.testID ?? '').includes('badge'));
const badge = (els: El[]) => els.find((e) => e.props.testID === 'add-tab-assigned-badge');

describe('Add food tabs as one bar (approved 30 Dec)', () => {
  it('has the four tabs in order, with their words, testIDs and spoken labels', () => {
    env.large = false;
    const els = draw();
    expect(tabs(els).map((t) => t.props.testID)).toEqual(['add-tab-search', 'add-tab-favorites', 'add-tab-assigned', 'add-tab-saved']);
    expect(words(els).map((t) => t.props.children)).toEqual(['Recent', 'Favorites', 'Assigned', 'Saved']);
    expect(tabs(els).map((t) => t.props.accessibilityLabel)).toEqual(['Recent', 'Favorites', 'Assigned, 3 from your coach', 'Saved']);
    expect(tabs(els).map((t) => t.props.accessibilityRole)).toEqual(['button', 'button', 'button', 'button']);
    expect(els[0].props.accessibilityRole).toBe('radiogroup');
    expect(els[0].props.accessibilityLabel).toBe('Show');
  });

  it('draws the icon above the word: clock, heart, the From coach clipboard, bookmark', () => {
    const els = draw();
    for (const t of tabs(els)) expect(style(t).flexDirection ?? 'column').toBe('column');
    expect(els.filter((e) => e.type === 'Svg')).toHaveLength(3);
    expect(els.filter((e) => e.type === 'RecipeTabIcon').map((e) => [e.props.tab, e.props.size])).toEqual([['coach', 22]]);
    for (const t of tabs(els)) {
      const inside = all(t.props.children).map((e) => e.type);
      expect(inside.findIndex((x) => x === 'Svg' || x === 'RecipeTabIcon')).toBeLessThan(inside.lastIndexOf('Text'));
    }
  });

  it.each(['light', 'dark'] as const)('fills the picked part with the brand colour (%s)', (scheme) => {
    env.scheme = scheme;
    const els = draw('assigned');
    expect(tabs(els).map((t) => style(t).backgroundColor)).toEqual(['transparent', 'transparent', colors[scheme].primary, 'transparent']);
    expect(words(els).map((t) => style(t).color)).toEqual([colors[scheme].text2, colors[scheme].text2, colors[scheme].onPrimary, colors[scheme].text2]);
    expect(tabs(els).map((t) => (t.props.accessibilityState as { selected: boolean }).selected)).toEqual([false, false, true, false]);
    expect(style(els[0]).backgroundColor).toBe(colors[scheme].fill);
    env.scheme = 'light';
  });

  it('shows the assigned count as a badge on the clipboard: none at 0, 9+ above 9', () => {
    expect(badge(draw('search', 0))).toBeUndefined();
    expect(tabs(draw('search', 0))[2].props.accessibilityLabel).toBe('Assigned');
    expect(badge(draw('search', 3))!.props.children).toBe('3');
    expect(badge(draw('search', 9))!.props.children).toBe('9');
    expect(badge(draw('search', 10))!.props.children).toBe('9+');
    expect(tabs(draw('search', 10))[2].props.accessibilityLabel).toBe('Assigned, 10 from your coach');
  });

  it('turns the badge round on the picked tab so it stays readable', () => {
    expect(style(badge(draw('search'))!)).toMatchObject({ backgroundColor: colors.light.primary, color: colors.light.onPrimary });
    expect(style(badge(draw('assigned'))!)).toMatchObject({ backgroundColor: colors.light.onPrimary, color: colors.light.primary });
  });

  it('says which tab was tapped', () => {
    const picked: string[] = [];
    for (const t of tabs(draw('search', 3, (k) => picked.push(k)))) (t.props.onPress as () => void)();
    expect(picked).toEqual(['search', 'favorites', 'assigned', 'saved']);
  });

  it('is one line of four equal parts, and no word breaks or wraps on a narrow phone', () => {
    env.large = false;
    const els = draw();
    expect(style(els[0]).flexDirection).toBe('row');
    expect(style(els[0]).flexWrap).toBeUndefined();
    for (const t of tabs(els)) expect(style(t).flex).toBe(1);
    for (const w of words(els)) expect(w.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
  });

  it('is 2 by 2 in the same bar at the largest text sizes, words whole', () => {
    env.large = true;
    const els = draw();
    expect(style(els[0]).flexWrap).toBe('wrap');
    for (const t of tabs(els)) expect(style(t)).toMatchObject({ flexBasis: '50%', flexGrow: 0 });
    for (const w of words(els)) expect(w.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 });
    env.large = false;
  });

  it('replaces the four chips on Add food, with the same tap behaviour', () => {
    const add = readFileSync(join(__dirname, '../../app/(app)/food/add.tsx'), 'utf8');
    expect(add).toContain('<FoodTabBar');
    expect(add).toContain('assigned={assigned.length}');
    expect(add).toContain('const next = chipTapped(key);');
    expect(add).toContain("if (next.clearQuery) setQuery('');");
    expect(add).not.toContain('LOG_CHIPS.map(');
  });
});
