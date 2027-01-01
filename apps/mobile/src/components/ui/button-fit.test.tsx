import { describe, expect, it, vi } from 'vitest';

// The Button is called as a function (no renderer): React Native's primitives are plain tags, hooks do nothing.
// `face`: the measured width of the pill, the only state that starts at 0.
const win = { fontScale: 1, face: 0 };
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useState: (v: unknown) => [v === 0 ? win.face : v, () => undefined], useEffect: () => undefined }));
vi.mock('react-native', () => ({
  AccessibilityInfo: { isReduceMotionEnabled: () => Promise.resolve(false), addEventListener: () => ({ remove: () => undefined }) },
  ActivityIndicator: 'ActivityIndicator',
  Platform: { OS: 'ios' },
  Pressable: 'Pressable',
  StyleSheet: { create: (s: unknown) => s },
  Text: 'Text',
  View: 'View',
  useWindowDimensions: () => win,
}));
vi.mock('expo-router', () => ({ Link: 'Link' }));
vi.mock('@caltracker/design-tokens', () => ({ buttonBase: 0, borderWidth: { secondaryButton: 1 }, buttonMinHeight: { phone: 48 }, pressDepth: 2, tapTarget: { min: 44 } }));
vi.mock('@/theme/disabled-button', () => ({ DISABLED_OUTLINE_WIDTH: 1, disabledButtonColors: () => ({ fill: 'f', outline: 'o', label: 'l' }) }));
vi.mock('@/theme/theme', () => ({ copperButton: { fill: 'c', label: 'l' }, onPhoto: {}, palette: new Proxy({}, { get: (_t, k) => String(k) }), photoTextShadow: {}, pillFill: 'p', primaryPressed: 'pp' }));
vi.mock('@/theme/use-theme', () => ({
  useTheme: () => ({ text: () => ({ fontSize: 16 }), logText: () => ({ fontSize: 16 }), device: 'phone', radius: { pill: 99 }, lift: () => null, bigLabel: () => null, colors: { onPressed: 'w' } }),
}));
vi.mock('@/lib/use-large-text', () => import('../../lib/use-large-text'));
vi.mock('@/lib/large-text', () => import('../../lib/large-text'));
vi.mock('@/lib/word-fit', () => import('../../lib/word-fit'));
vi.mock('./button-state', () => import('./button-state'));

const { Button } = await import('./button');

type El = { type: unknown; props: Record<string, unknown> };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
/** The label's props as drawn (not pressed). */
function labelProps(title: string, fontScale: number, maxFontScale?: number): Record<string, unknown> {
  win.fontScale = fontScale;
  const root = Button({ title, onPress: () => undefined, ...(maxFontScale ? { maxFontScale } : {}) }) as unknown as El;
  const body = (root.props.children as (s: { pressed: boolean }) => unknown)({ pressed: false });
  return walk(body).find((e) => e.type === 'Text')!.props;
}

describe('the shared Button label at large text', () => {
  it('has no fit props for a one-word title at normal text', () => {
    const p = labelProps('Continue', 1);
    expect(p.numberOfLines).toBeUndefined();
    expect(p.adjustsFontSizeToFit).toBeUndefined();
    expect(p.maxFontSizeMultiplier).toBeUndefined();
  });
  it('shrinks a one-word title to one line at large text', () => {
    const p = labelProps('Continue', 1.5);
    expect(p.numberOfLines).toBe(1);
    expect(p.adjustsFontSizeToFit).toBe(true);
  });
  it('keeps the fit and adds the size limit when one is passed, and only then', () => {
    const p = labelProps('Done', 2.6, 2.6);
    expect(p).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true, maxFontSizeMultiplier: 2.6 });
    expect(labelProps('Done', 1, 2.6).maxFontSizeMultiplier).toBe(2.6);
    expect(labelProps('Done', 2.6).maxFontSizeMultiplier).toBeUndefined();
  });

  it('keeps a several-word label on one line when asked, at large text only', () => {
    const one = (fontScale: number) => {
      win.fontScale = fontScale;
      const root = Button({ title: 'Log 1 serving', oneLine: true, onPress: () => undefined }) as unknown as El;
      const body = (root.props.children as (s: { pressed: boolean }) => unknown)({ pressed: false });
      return walk(body).find((e) => e.type === 'Text')!.props;
    };
    expect(one(3.12)).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 });
    expect(one(1).numberOfLines).toBeUndefined();
  });

  describe('of several words, on a small phone', () => {
    // 200 pt of pill, less 24 pt each side.
    const cap = (title: string, fontScale: number, max?: number, face = 200) => {
      win.face = face;
      try {
        return labelProps(title, fontScale, max).maxFontSizeMultiplier as number | undefined;
      } finally {
        win.face = 0;
      }
    };
    it('stops growing before its longest word breaks, and still wraps between words', () => {
      expect(cap('Join Demo Coaching', 3.12)).toBeLessThan(3.12);
      expect(cap('Join Demo Coaching', 3.12)).toBeGreaterThan(1);
      win.face = 200;
      expect(labelProps('Join Demo Coaching', 3.12).numberOfLines).toBeUndefined();
      win.face = 0;
    });
    it('changes nothing at normal text, before it is measured, or where the word fits', () => {
      expect(cap('Join Demo Coaching', 1.35)).toBeUndefined();
      expect(cap('Join Demo Coaching', 3.12, undefined, 0)).toBeUndefined();
      expect(cap('Join Demo Coaching', 3.12, undefined, 600)).toBeUndefined();
    });
    it('keeps the smaller of the two when the screen gave a limit', () => {
      const own = cap('Join Demo Coaching', 3.12)!;
      expect(cap('Join Demo Coaching', 3.12, 2.6)).toBe(Math.min(2.6, own));
      expect(cap('Join Demo Coaching', 3.12, 1.2)).toBe(1.2);
    });
  });
});
