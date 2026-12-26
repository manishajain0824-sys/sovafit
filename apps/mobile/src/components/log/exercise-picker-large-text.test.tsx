import { beforeEach, describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): state keeps its first value, effects run only when a test runs them, parts are plain tags.
const phone = vi.hoisted(() => ({
  fontScale: 1,
  calm: false,
  effects: [] as (() => unknown)[],
  keyboardShown: [] as (() => void)[],
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: (first: unknown) => [first, vi.fn()],
  useEffect: (run: () => unknown) => void phone.effects.push(run),
  useRef: (first: unknown) => ({ current: first }),
  useMemo: (make: () => unknown) => make(),
}));
vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s },
  useWindowDimensions: () => ({ width: 375, height: 667, scale: 2, fontScale: phone.fontScale }),
  ActivityIndicator: 'ActivityIndicator',
  FlatList: 'FlatList',
  Keyboard: {
    addListener: (name: string, run: () => void) => {
      if (name === 'keyboardDidShow') phone.keyboardShown.push(run);
      return { remove: () => phone.keyboardShown.splice(phone.keyboardShown.indexOf(run), 1) };
    },
  },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Text: 'Text',
  View: 'View',
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/components/ui', () => ({ ErrorText: 'ErrorText', TextField: 'TextField' }));
vi.mock('@/components/ui/button', () => ({ useReduceMotion: () => phone.calm }));
vi.mock('@/components/ui/nav-buttons', () => ({ CloseButton: 'CloseButton' }));
vi.mock('@/components/ui/painter-style', () => ({ chipStyle: () => ({ box: {}, text: {} }) }));
vi.mock('@/components/ui/painter-logger', () => ({ sheetOptionStyle: () => ({ box: {} }) }));
vi.mock('@/components/log/exercise-thumb', () => ({ ExerciseThumb: 'ExerciseThumb' }));
vi.mock('./log-sheets', () => ({ RemoveExerciseButton: 'RemoveExerciseButton' }));
vi.mock('@/lib/exercise-index-api', () => ({ loadExerciseIndexCached: () => new Promise(() => {}), loadRecentExerciseIds: () => new Promise(() => {}) }));
// The list's coach pictures (fix/phone-coach-pictures): signed out here, so none.
vi.mock('@/lib/session', () => ({ useSession: () => ({ session: null, workspace: null }) }));
vi.mock('@/lib/use-exercise-details', () => ({ useCoachPictures: () => ({}) }));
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
  phone.effects = [];
  phone.keyboardShown = [];
  const page = walk(ExercisePicker({ title: 'Swap Barbell Squat', visible: true, onPick: vi.fn(), onClose: vi.fn(), remove }));
  const list = page.find((e) => e.type === 'FlatList')!;
  return { page, list, scrolling: walk(list.props.ListHeaderComponent) };
}

describe('the exercise picker at large text', () => {
  beforeEach(() => {
    phone.fontScale = 1;
    phone.calm = false;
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

  it('keeps the pinned Remove exercise on one line', () => {
    phone.fontScale = 3.12;
    expect(parts().page.find((e) => e.type === 'RemoveExerciseButton')?.props.maxScale).toBe(1.3);
  });

  /** The open picker, laid out: the search field at 200, 150 tall, its box the last 60 of that. */
  function open(remove: (() => void) | null = null) {
    const { page, list, scrolling } = parts(remove);
    const scrollToOffset = vi.fn();
    (list.props.ref as { current: unknown }).current = { scrollToOffset };
    const all = [...page, ...scrolling];
    const field = all.find((e) => e.props.testID === 'exercise-search')!;
    const around = all.find((e) => e.type === 'View' && e.props.children === (field as unknown))!;
    const laidOut = (e: El, layout: object) => (e.props.onLayout as (ev: object) => void)({ nativeEvent: { layout } });
    laidOut(around, { y: 200, height: 150 });
    laidOut(field, { y: 0, height: 60 });
    return { field, scrollToOffset, runEffects: () => phone.effects.forEach((run) => run()) };
  }
  const focus = (field: El) => (field.props.onFocus as () => void)();
  const blur = (field: El) => (field.props.onBlur as () => void)();

  it('brings the search box to the top when it gets focus, when the keyboard has opened and when text is typed', () => {
    phone.fontScale = 3.12;
    const { field, scrollToOffset, runEffects } = open();
    focus(field);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 290, animated: true });
    runEffects(); // the search text's effect: runs again on every change
    expect(scrollToOffset).toHaveBeenCalledTimes(2);
    phone.keyboardShown.forEach((run) => run());
    expect(scrollToOffset).toHaveBeenCalledTimes(3);
  });

  it('leaves the page alone while the search box has no focus', () => {
    phone.fontScale = 3.12;
    const { field, scrollToOffset, runEffects } = open(() => undefined);
    runEffects();
    phone.keyboardShown.forEach((run) => run());
    focus(field);
    blur(field);
    phone.keyboardShown.forEach((run) => run());
    expect(scrollToOffset).toHaveBeenCalledTimes(1);
  });

  it('jumps there without gliding when Reduce Motion is on', () => {
    phone.fontScale = 3.12;
    phone.calm = true;
    const { field, scrollToOffset } = open();
    focus(field);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 290, animated: false });
  });

  it.each([1, 1.3])('never scrolls to the search box at text size %s', (size) => {
    phone.fontScale = size;
    const { field, scrollToOffset, runEffects } = open();
    focus(field);
    runEffects();
    expect(phone.keyboardShown).toHaveLength(0);
    expect(scrollToOffset).not.toHaveBeenCalled();
  });
});
