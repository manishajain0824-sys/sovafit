import { beforeEach, describe, expect, it, vi } from 'vitest';

// The components are called as functions (no renderer): React Native's primitives are plain tags here.
const env = vi.hoisted(() => ({ large: false, window: { width: 375, fontScale: 1 }, openURL: vi.fn(() => Promise.resolve()), shown: vi.fn(), announced: vi.fn(), show: vi.fn() }));
vi.mock('react', async (original) => ({ ...(await original<object>()), useEffect: (f: () => unknown) => void f(), useRef: () => ({ current: 'the message' }) }));
vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s },
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  useWindowDimensions: () => env.window,
  Linking: { openURL: env.openURL },
  AccessibilityInfo: { announceForAccessibility: env.announced },
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path' }));
vi.mock('@/components/forms/form-icons', () => ({ TickIcon: 'TickIcon' }));
vi.mock('@/components/ui/screen', () => ({ useShowInScreen: () => env.show }));
vi.mock('@/lib/error-shown', () => ({ reportErrorShown: env.shown }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => env.large }));
vi.mock('@/lib/word-fit', () => import('../../lib/word-fit'));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
vi.mock('@/theme/theme', () => ({
  palette: { line: 'line', error: 'error', errorBg: 'errorBg', primary: 'primary', onPrimary: 'onPrimary', card: 'card', fill: 'fill', track: 'track', text: 'text', text2: 'text2' },
  pressedOpacity: 0.75,
  contentMaxWidth: 480,
}));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: (role: string) => ({ role, fontSize: 16 }), scheme: 'light', space: { 1: 4, 2: 8, 3: 12, 4: 16 } }) }));
vi.mock('@/components/ui/painter-style', () => ({ ladderText: (role: string) => ({ ladder: role }) }));

const { AgreementAsk, ConsentBanner, ConsentTick, PageLink, QuietButton } = await import('./consent-parts');

type El = { type: unknown; props: Record<string, unknown> };
/** Every element, with function components called. */
function all(node: unknown): El[] {
  if (Array.isArray(node)) return node.flatMap(all);
  if (typeof node !== 'object' || node === null || !('props' in node)) return [];
  const el = node as El;
  if (typeof el.type === 'function') return all((el.type as (p: unknown) => unknown)(el.props));
  return [el, ...all(el.props.children)];
}
const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) as Record<string, unknown> : ((style || {}) as Record<string, unknown>);
const texts = (els: El[]) => els.filter((e) => e.type === 'Text').map((e) => e.props.children);
const byId = (els: El[], id: string) => els.find((e) => e.props.testID === id)!;

beforeEach(() => {
  env.large = false;
  env.window = { width: 375, fontScale: 1 };
  vi.clearAllMocks();
});

const HEALTH = 'Sovafit and my coach may keep and use my health and body data to coach me.';
const HELPER = 'For example weight, measurements, body scans and workouts. Sovafit can’t work without it. To stop later, delete your account in Settings.';

describe('the health box, the sentence and the links', () => {
  it('says exactly the drawn words when joining', () => {
    const els = all(AgreementAsk({ on: false, onToggle: vi.fn(), missing: 0, when: 'join' }));
    expect(texts(els)).toEqual([HEALTH, HELPER, 'By joining you agree to the Terms. Our Privacy Policy says what we keep and why.', 'Terms', 'Privacy Policy']);
    expect(byId(els, 'health-tick').props).toMatchObject({ accessibilityRole: 'checkbox', accessibilityState: { checked: false }, accessibilityLabel: HEALTH, accessibilityHint: HELPER });
  });

  it('says exactly the drawn words when asked later', () => {
    const els = all(AgreementAsk({ on: false, onToggle: vi.fn(), missing: 1, when: 'continue' }));
    expect(texts(els)).toEqual([HEALTH, HELPER, 'Tick this box to continue. Your coach needs this to coach you.', 'By continuing you agree to the Terms. Our Privacy Policy says what we keep and why.', 'Terms', 'Privacy Policy']);
  });

  it('a missing tick is a red box and a sentence with an icon, counted and read out', () => {
    const els = all(AgreementAsk({ on: false, onToggle: vi.fn(), missing: 1, when: 'join' }));
    expect(texts(els)).toContain('Tick this box to join. Your coach needs this to coach you.');
    expect(els.some((e) => e.type === 'Svg')).toBe(true);
    expect(flat(byId(els, 'health-tick-box').props.style).borderColor).toBe('error');
    expect(env.shown).toHaveBeenCalledWith('health_consent_required');
    expect(env.announced).toHaveBeenCalledWith('Tick this box to join. Your coach needs this to coach you.');
  });

  it('the message asks its screen to scroll to it, and a tick that is there asks for nothing', () => {
    all(AgreementAsk({ on: false, onToggle: vi.fn(), missing: 1, when: 'continue' }));
    expect(env.show).toHaveBeenCalledExactlyOnceWith({ current: 'the message' });
    env.show.mockClear();
    all(AgreementAsk({ on: false, onToggle: vi.fn(), missing: 0, when: 'continue' }));
    expect(env.show).not.toHaveBeenCalled();
  });

  it('opens each text; the links are at least 44 pt tall', () => {
    const els = all(AgreementAsk({ on: false, onToggle: vi.fn(), missing: 0, when: 'join' }));
    for (const [id, url] of [['consent-terms', 'https://sovafit.app/terms'], ['consent-privacy', 'https://sovafit.app/privacy']] as const) {
      const link = byId(els, id);
      expect(link.props.accessibilityRole).toBe('link');
      const style = link.props.style as (s: { pressed: boolean }) => unknown;
      expect(flat(style({ pressed: false })).minHeight).toBe(44);
      (link.props.onPress as () => void)();
      expect(env.openURL).toHaveBeenLastCalledWith(url);
    }
  });
});

describe('ConsentTick', () => {
  const box = (large: boolean) => {
    env.large = large;
    const els = all(ConsentTick({ on: true, onToggle: vi.fn(), label: 'L', helper: 'H', testID: 't' }));
    return { box: flat(byId(els, 't-box').props.style), under: flat(byId(els, 't-under').props.style) };
  };
  it('is 26 with the words indented under the label, and 34 with no indent at the largest text', () => {
    expect(box(false)).toMatchObject({ box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, backgroundColor: 'primary' }, under: { marginLeft: 38 } });
    expect(box(true)).toMatchObject({ box: { width: 34, height: 34 }, under: { marginLeft: 0 } });
  });
});

describe('the banners', () => {
  it('join with no signal is an error; the others are notes', () => {
    const error = all(ConsentBanner({ tone: 'error', code: 'network_offline', testID: 'b', children: 'No.' }))[0];
    expect(flat(error.props.style).backgroundColor).toBe('errorBg');
    expect(env.shown).toHaveBeenCalledWith('network_offline');
    vi.clearAllMocks();
    const note = all(ConsentBanner({ tone: 'note', testID: 'b', children: 'Later.' }))[0];
    expect(flat(note.props.style).backgroundColor).toBe('fill');
    expect(env.shown).not.toHaveBeenCalled();
    expect(env.announced).toHaveBeenCalledWith('Later.');
    expect(flat(all(ConsentBanner({ tone: 'plain', testID: 'b', children: 'x' }))[0].props.style).backgroundColor).toBe('track');
  });

  it('keep a long word whole on a small phone at the largest text, and change nothing at normal text', () => {
    const cap = () => all(ConsentBanner({ tone: 'note', testID: 'b', children: 'No connection. You can carry on.' })).find((e) => e.type === 'Text')!.props.maxFontSizeMultiplier;
    expect(cap()).toBeUndefined();
    env.window = { width: 375, fontScale: 3.12 };
    // "connection" is ten letters: at this size it is no wider than the 279 pt line.
    expect(cap()).toBeGreaterThan(2);
    expect(cap()).toBeLessThan(3.12);
    env.window = { width: 1024, fontScale: 3.12 };
    expect(cap()).toBeUndefined();
  });
});

it('Not now and Sign out are bold, not underlined, and 44 tall', () => {
  const els = all(QuietButton({ title: 'Sign out', onPress: vi.fn(), testID: 'q' }));
  expect(flat((byId(els, 'q').props.style as (s: { pressed: boolean }) => unknown)({ pressed: false })).minHeight).toBe(44);
  expect(flat(els.find((e) => e.type === 'Text')!.props.style).textDecorationLine).toBeUndefined();
});

it('the link under the card is quiet: small, grey, underlined, with a 44 pt tap area', () => {
  const onPress = vi.fn();
  const els = all(PageLink({ title: 'Delete account', onPress, testID: 'p' }));
  const link = byId(els, 'p');
  expect(link.props.accessibilityRole).toBe('link');
  const box = flat((link.props.style as (s: { pressed: boolean }) => unknown)({ pressed: false }));
  expect(box).toMatchObject({ minHeight: 44, alignSelf: 'center', paddingHorizontal: 12 });
  expect(box.backgroundColor).toBeUndefined();
  expect(flat(els.find((e) => e.type === 'Text')!.props.style)).toMatchObject({ textDecorationLine: 'underline', fontSize: 14 });
  (link.props.onPress as () => void)();
  expect(onPress).toHaveBeenCalledTimes(1);
});
