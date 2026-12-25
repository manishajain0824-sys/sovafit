import { beforeEach, describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): state keeps its first value, effects don't run, parts are plain tags.
const phone = vi.hoisted(() => ({ fontScale: 1 }));
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: (first: unknown) => [first, vi.fn()],
  useEffect: () => undefined,
  useMemo: (make: () => unknown) => make(),
}));
vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s },
  useWindowDimensions: () => ({ width: 375, height: 667, scale: 2, fontScale: phone.fontScale }),
  ActivityIndicator: 'ActivityIndicator',
  FlatList: 'FlatList',
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Text: 'Text',
  View: 'View',
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/components/ui', () => ({ ErrorText: 'ErrorText', TextField: 'TextField' }));
vi.mock('@/components/ui/nav-buttons', () => ({ CloseButton: 'CloseButton' }));
vi.mock('@/components/ui/painter-style', () => ({ chipStyle: () => ({ box: {}, text: {} }) }));
vi.mock('@/components/ui/painter-logger', () => ({ sheetOptionStyle: () => ({ box: {} }) }));
vi.mock('@/components/log/exercise-thumb', () => ({ ExerciseThumb: 'ExerciseThumb' }));
vi.mock('./log-sheets', () => ({ RemoveExerciseButton: 'RemoveExerciseButton' }));
vi.mock('@/lib/exercise-index-api', () => ({ loadExerciseIndexCached: vi.fn(), loadRecentExerciseIds: vi.fn() }));
vi.mock('@/lib/large-text', async () => await import('../../lib/large-text'));
vi.mock('@/lib/analytics/client', () => ({ track: vi.fn() }));
vi.mock('@/theme/theme', () => ({ contentMaxWidth: 600, palette: {}, sheetFill: 'fill' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), sheetTitle: () => ({}), space: {}, radius: {}, scheme: 'light' }) }));

const { ExercisePicker } = await import('./exercise-picker');

type El = { type: unknown; props: Record<string, unknown> & { testID?: string; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const HEADER = ['Swap Barbell Squat', 'picker-close', 'exercise-search', 'Filters'];
const named = (els: El[]) => els.flatMap((e) => [e.props.children, e.props.testID, e.props.accessibilityLabel]).filter((x) => HEADER.includes(x as string));

function parts(remove: (() => void) | null = () => undefined) {
  const page = walk(ExercisePicker({ title: 'Swap Barbell Squat', visible: true, onPick: vi.fn(), onClose: vi.fn(), remove }));
  const list = page.find((e) => e.type === 'FlatList')!;
  return { page, list, scrolling: walk(list.props.ListHeaderComponent) };
}

describe('the exercise picker at large text', () => {
  beforeEach(() => {
    phone.fontScale = 1;
  });

  it.each([1, 1.3])('keeps the title, search and filters fixed above the list at text size %s', (size) => {
    phone.fontScale = size;
    const { page, list, scrolling } = parts();
    expect(named(page)).toEqual(HEADER);
    expect(scrolling).toEqual([]);
    expect(list.props.automaticallyAdjustKeyboardInsets).toBe(false);
  });

  it.each([1.35, 3.12])('scrolls all of them with the results at text size %s, so an exercise can be reached', (size) => {
    phone.fontScale = size;
    const { page, list, scrolling } = parts();
    expect(named(page)).toEqual([]);
    expect(named(scrolling)).toEqual(HEADER);
    expect(list.props.automaticallyAdjustKeyboardInsets).toBe(true);
  });

  it('keeps Remove exercise in view under the list at every size', () => {
    for (const size of [1, 3.12]) {
      phone.fontScale = size;
      expect(parts().page.filter((e) => e.type === 'RemoveExerciseButton')).toHaveLength(1);
    }
    expect(parts(null).page.filter((e) => e.type === 'RemoveExerciseButton')).toHaveLength(0);
  });

  it('stops the title growing before a word breaks', () => {
    phone.fontScale = 3.12;
    expect(parts().scrolling.find((e) => e.props.children === 'Swap Barbell Squat')?.props.maxFontSizeMultiplier).toBe(1.35);
  });
});
