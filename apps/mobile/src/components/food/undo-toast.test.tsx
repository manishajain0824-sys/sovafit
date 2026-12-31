import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): the bar's two looks, and when each goes by itself.
let states = 0;
let screenReader = false;
let runEffects = false;
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  // The toast's second state is "a screen reader is on".
  useState: (v: unknown) => [states++ % 2 === 1 ? screenReader : v, () => undefined],
  useRef: (v: unknown) => ({ current: v }),
  useEffect: (effect: () => unknown) => void (runEffects && effect()),
}));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View', Animated: { View: 'View' }, AccessibilityInfo: { announceForAccessibility: () => undefined, isScreenReaderEnabled: () => new Promise(() => {}), addEventListener: () => ({ remove: () => undefined }) }, findNodeHandle: () => null }));
vi.mock('@/components/ui/painter-food', () => ({ undoBarStyle: () => ({ bar: {}, text: { color: 'bg' }, button: { backgroundColor: 'bg' }, buttonText: { color: 'ink' } }) }));
vi.mock('@/components/ui/use-swipe-dismiss', () => ({ useSwipeDismiss: () => ({ style: {}, handlers: {} }) }));
vi.mock('./plan-parts', () => ({ CheckIcon: 'CheckIcon' }));
vi.mock('@/theme/theme', () => ({ pressedOpacity: 0.75 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));
vi.mock('./food-type', () => ({ font: (w: number, size: number) => ({ w, size }) }));
let large = false;
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => large }));

const { UndoToast } = await import('./undo-toast');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown; style?: unknown; testID?: string } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const flat = (s: unknown) => Object.assign({}, ...([s].flat(3).filter(Boolean) as object[])) as Record<string, unknown>;
const draw = (link: boolean) => walk(UndoToast({ id: 1, message: 'Saved', onUndo: () => undefined, onHide: () => undefined, action: 'See list', link }));
const button = (els: El[]) => els.find((e) => e.type === 'Pressable')!;
const buttonStyle = (els: El[]) => flat((button(els).props.style as (s: { pressed: boolean }) => unknown)({ pressed: false }));

describe('UndoToast as a link toast (the recipe page, drawing-v10)', () => {
  it('a tick, the words, and an underlined link instead of a filled button, 44 pt to tap', () => {
    const els = draw(true);
    expect(els.some((e) => e.type === 'CheckIcon')).toBe(true);
    expect(buttonStyle(els).backgroundColor).toBeUndefined();
    expect(buttonStyle(els).minHeight).toBe(44);
    const word = walk(button(els).props.children)[0];
    expect(flat(word.props.style)).toMatchObject({ textDecorationLine: 'underline', color: 'bg' });
    // The words are never cut off.
    expect(els.find((e) => e.type === 'Text' && e.props.children === 'Saved')!.props.numberOfLines).toBeUndefined();
  });

  it('at large text the link sits under the words, which get the whole width', () => {
    large = true;
    try {
      const els = draw(true);
      const bar = els.find((e) => e.props.testID === 'food-undo-toast')!;
      expect(flat(bar.props.style)).toMatchObject({ flexDirection: 'column', alignItems: 'stretch', flexWrap: 'nowrap' });
      expect(flat(els.find((e) => e.type === 'Text' && e.props.children === 'Saved')!.props.style)).toMatchObject({ flexBasis: 'auto' });
    } finally {
      large = false;
    }
    const plain = draw(true).find((e) => e.props.testID === 'food-undo-toast')!;
    expect(flat(plain.props.style).flexDirection).toBe('row');
  });

  it('without it the bar is as before: no tick, a filled button', () => {
    const els = draw(false);
    expect(els.some((e) => e.type === 'CheckIcon')).toBe(false);
    expect(buttonStyle(els).backgroundColor).toBe('bg');
    expect(els.find((e) => e.type === 'Text' && e.props.children === 'Saved')!.props.numberOfLines).toBe(2);
  });
});

describe('when it goes by itself', () => {
  const hidden = (link: boolean, reader: boolean) => {
    vi.useFakeTimers();
    states = 0;
    screenReader = reader;
    runEffects = true;
    const onHide = vi.fn();
    UndoToast({ id: 1, message: 'Saved', onUndo: () => undefined, onHide, link });
    vi.advanceTimersByTime(5000);
    runEffects = false;
    screenReader = false;
    vi.useRealTimers();
    return onHide.mock.calls.length;
  };

  it('Undo waits for a screen reader; the link toast does not (its page has other ways to the list, and it covers a link)', () => {
    expect(hidden(false, false)).toBe(1);
    expect(hidden(false, true)).toBe(0);
    expect(hidden(true, false)).toBe(1);
    expect(hidden(true, true)).toBe(1);
  });
});
