import { beforeEach, describe, expect, it, vi } from 'vitest';
import { borderWidth } from '@caltracker/design-tokens';
import { NO_RECIPE_FILTERS, toggleQuickPick, type RecipeFilters } from '@caltracker/shared';

// The Filters bar and sheet, called as functions (no renderer): React Native's primitives are plain tags here.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useState: (v: unknown) => [v, () => undefined], useEffect: () => undefined }));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View' }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', G: 'G', Path: 'Path' }));
let large = false;
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => large }));
vi.mock('@/lib/large-text', () => import('../../lib/large-text'));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/components/ui/divider', () => ({ Divider: 'Divider' }));
vi.mock('@/components/ui/nav-buttons', () => ({ CloseButton: 'CloseButton' }));
vi.mock('@/theme/pressed', () => ({ withPressed: (s: unknown) => s }));
vi.mock('@/theme/theme', () => ({
  palette: { card: 'card', controlEdge: 'control-edge', surface: 'surface', divider: 'divider' }, contentMaxWidth: 600, pressedOpacity: 0.75, chipOffEdge: 'e', chipOnEdge: 'e', chipOnFill: 'f', chipOnPageText: 't', sheetFill: 's', tileOnEdge: 'e', tileOnFill: 'f', tileOnIcon: 'i', TITLE_MAX_SCALE: 1.8,
}));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light', space: [0, 4, 8, 12, 16], text: () => ({}), sheetTitle: () => ({}) }) }));
vi.mock('@/lib/recipe-filter-sections', () => import('../../lib/recipe-filter-sections'));
vi.mock('./range-slider', () => ({ RangeSlider: 'RangeSlider' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { muted: {} } }));

const { RecipeFilterBar } = await import('./recipe-filters');

type El = { type: unknown; props: { testID?: string; children?: unknown; accessibilityLabel?: string; edge?: string; style?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function') walk((el.type as (p: unknown) => unknown)(el.props), out);
    else {
      out.push(el);
      walk(el.props.children, out);
    }
  }
  return out;
};
const text = (n: unknown): string =>
  Array.isArray(n) ? n.map(text).join('') : typeof n === 'string' || typeof n === 'number' ? String(n) : n && typeof n === 'object' && 'props' in n ? text((n as El).props.children) : '';
const look = (style: unknown): object => ([style] as object[]).flat(3).reduce((all: object, s) => ({ ...all, ...s }), {});
const bar = (filters: RecipeFilters, meal?: string) =>
  walk(RecipeFilterBar({ filters, onChange: () => undefined, matches: () => 4, testIDPrefix: 'f', meal, children: { type: 'SearchBox', key: null, props: { testID: 'search' } } as never }));
const ids = (els: El[]) => els.map((e) => e.props.testID).filter((id): id is string => !!id);
const find = (els: El[], id: string) => els.find((e) => e.props.testID === id);

let on: RecipeFilters;
beforeEach(() => {
  large = false;
  on = toggleQuickPick(NO_RECIPE_FILTERS, 'high_protein');
});

describe('RecipeFilterBar', () => {
  it('has the search box and one Filters button on the same row, and no quick pills', () => {
    const els = bar(NO_RECIPE_FILTERS);
    const row = find(els, 'f-row')!;
    expect(ids(walk(row.props.children))).toEqual(['search', 'f-open']);
    for (const c of ['vegetarian', 'chicken', 'turkey', 'beef', 'fish']) expect(ids(els)).not.toContain(`f-${c}`);
    for (const id of ['f-count', 'f-matches', 'f-clear']) expect(ids(els)).not.toContain(id);
  });

  it('with a filter on: the count badge, the removable pill, the match line and Clear filters', () => {
    const els = bar(on);
    expect(find(els, 'f-open')!.props.accessibilityLabel).toBe('Filters, 1 on');
    expect(text(find(els, 'f-count')!.props.children)).toBe('1');
    expect(text(find(els, 'f-active-quick-high_protein')!.props.children)).toBe('High protein ×');
    expect(text(find(els, 'f-matches')!.props.children)).toBe('4 recipes match');
    expect(ids(els)).toContain('f-clear');
  });

  it('the sheet shows the five quick picks first, in the highlighted box, with no hint', () => {
    const els = bar(NO_RECIPE_FILTERS);
    const box = find(els, 'f-sheet-quick-box')!;
    expect(walk(box.props.children).filter((e) => e.type === 'Text').map(text)).toEqual(['Quick picks', 'High protein', 'Under 500 kcal', 'Low carb', '15 min or less', '30 min or less']);
    expect(ids(walk(box.props.children))).toEqual(['f-sheet-high_protein', 'f-sheet-under_500', 'f-sheet-low_carb', 'f-sheet-max_15_min', 'f-sheet-max_30_min']);
    const all = ids(els);
    expect(all.indexOf('f-sheet-quick-box')).toBeLessThan(all.indexOf('f-sheet-breakfast'));
    for (const c of ['vegetarian', 'chicken', 'turkey', 'beef', 'fish']) expect(all).toContain(`f-sheet-${c}`);
  });

  it('a screen that fixes the meal keeps the box and says so instead of the Meal group', () => {
    const els = bar(NO_RECIPE_FILTERS, 'Lunch');
    expect(ids(els)).toContain('f-sheet-quick-box');
    expect(ids(els)).toContain('f-meal-fixed');
    expect(ids(els)).not.toContain('f-sheet-breakfast');
  });

  // Look 1 next to filters-v6.
  it('rings every unpicked round tile, in all groups, with a thin control-edge line', () => {
    const els = bar(on);
    for (const id of ['under_500', 'breakfast', 'vegetarian', 'chicken']) {
      const circle = walk(find(els, `f-sheet-${id}`)!.props.children).find((e) => e.type === 'View')!;
      expect(look(circle.props.style), id).toMatchObject({ backgroundColor: 'card', borderColor: 'control-edge', borderWidth: borderWidth.secondaryButton });
    }
  });

  it('draws Clear all white with a control-edge outline', () => {
    const style = find(bar(NO_RECIPE_FILTERS), 'f-sheet-clear')!.props.style as (s: { pressed: boolean }) => unknown;
    expect(look(style({ pressed: false }))).toMatchObject({ backgroundColor: 'card', borderColor: 'control-edge', borderWidth: borderWidth.secondaryButton });
  });

  it('keeps the header line inside the header, so none shows under the footer buttons', () => {
    const els = bar(NO_RECIPE_FILTERS);
    const header = els.find((e) => e.type === 'View' && walk(e.props.children).some((c) => c.props.testID === 'f-sheet-title') && !walk(e.props.children).some((c) => c.type === 'ScrollView'))!;
    expect(walk(header.props.children).filter((e) => e.type === 'Divider').map((e) => e.props.edge)).toEqual(['bottom']);
    expect(els.filter((e) => e.type === 'Divider' && e.props.edge === 'bottom')).toHaveLength(1);
  });
});

describe('RecipeFilterSheet at the largest text sizes', () => {
  // Five tiles side by side cut every label to three letters, and the two footer buttons broke words apart.
  it('puts two tiles on a row, each label whole', () => {
    large = true;
    const box = find(bar(NO_RECIPE_FILTERS), 'f-sheet-quick-box')!;
    const rows = walk(box.props.children).filter((e) => e.type === 'View' && JSON.stringify(look(e.props.style)) === '{"flexDirection":"row"}');
    expect(rows.map((r) => ids(walk(r.props.children)))).toEqual([['f-sheet-high_protein', 'f-sheet-under_500'], ['f-sheet-low_carb', 'f-sheet-max_15_min'], ['f-sheet-max_30_min']]);
    const label = walk(find(bar(NO_RECIPE_FILTERS), 'f-sheet-vegetarian')!.props.children).find((e) => e.type === 'Text')! as El & { props: { numberOfLines?: number; adjustsFontSizeToFit?: boolean } };
    expect(label.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
    expect(look(label.props.style)).not.toHaveProperty('lineHeight', 13);
  });

  it('stacks the footer buttons, Show first', () => {
    large = true;
    const els = bar(NO_RECIPE_FILTERS);
    const footer = els.find((e) => e.type === 'View' && [e.props.children].flat().some((c) => (c as El)?.props?.testID === 'f-sheet-show'))!;
    expect(look(footer.props.style)).toMatchObject({ flexDirection: 'column-reverse', alignItems: 'stretch' });
    // Pinned buttons stop growing, so the list between them and the title stays usable.
    expect(walk(footer.props.children).filter((e) => e.type === 'Text').map((e) => (e.props as { maxFontSizeMultiplier?: number }).maxFontSizeMultiplier)).toEqual([1.8, 1.8]);
  });
});

describe('RecipeFilterBar at the largest text sizes', () => {
  // "Clear filters" ran off the screen, the count was cut by its round badge and the search box shrank to "…".
  it('puts the search box on its own line, lets Clear filters wrap and the badge grow', () => {
    large = true;
    const els = bar(on);
    expect(look(find(els, 'f-row')!.props.style)).toMatchObject({ flexDirection: 'column', alignItems: 'stretch' });
    const results = els.find((e) => e.type === 'View' && [e.props.children].flat().some((c) => (c as El)?.props?.testID === 'f-matches'))!;
    expect(look(results.props.style)).toMatchObject({ flexWrap: 'wrap' });
    const badge = look(find(els, 'f-count')!.props.style);
    expect(badge).toHaveProperty('minHeight', 20);
    expect(badge).not.toHaveProperty('height');
  });
});
