import { describe, expect, it, vi } from 'vitest';
import { COMMUNITY_REPORT_REASONS } from '@caltracker/shared';

// Called as functions (no renderer): React Native's primitives and the kit parts are plain tags here.
vi.mock('react', async (real) => ({ ...(await real<typeof import('react')>()), useState: (v: unknown) => [v, vi.fn()] }));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('@/components/coach/icons', () => ({ PeopleIcon: 'PeopleIcon' }));
vi.mock('@/components/forms/form-icons', () => ({ ClockIcon: 'ClockIcon', TickIcon: 'TickIcon' }));
vi.mock('@/components/metrics/parts', () => ({ SwitchTrack: 'SwitchTrack' }));
vi.mock('@/components/ui', () => ({ Button: 'Button', Card: 'Card', Divider: 'Divider', ErrorText: 'ErrorText' }));
vi.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' }));
vi.mock('@/components/ui/nav-buttons', () => ({ CloseButton: 'CloseButton' }));
vi.mock('@/components/ui/painter-style', () => ({ accentWashImage: () => 'wash', leftEdgeLine: () => ({ clip: {}, line: {} }), painterCardStyle: () => ({}) }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'serif' }));
vi.mock('@/theme/theme', () => ({ contentMaxWidth: 1, palette: {}, pressedOpacity: 0.5, sheetFill: 'fill' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { title: {}, muted: {} } }));
vi.mock('./icons', () => ({ BarcodeIcon: 'BarcodeIcon', CameraIcon: 'CameraIcon' }));

const { ChoiceRow, CommunityHero, CommunityPill, ReportSheet, ShareCard } = await import('./community-ui');

type El = { type: unknown; props: Record<string, unknown> & { testID?: string; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function') return walk((el.type as (p: unknown) => unknown)(el.props), out);
    out.push(el);
    walk(el.props.children, out);
  }
  return out;
};
const texts = (els: El[]) => els.filter((e) => e.type === 'Text').map((e) => [e.props.children].flat(3).join(''));
const byId = (els: El[], id: string) => els.find((e) => e.props.testID === id)!;

describe('shared barcodes, the parts', () => {
  it('Share with everyone is a switch that says what is shared, and that the name is not', () => {
    const onToggle = vi.fn();
    const els = walk(ShareCard({ on: false, onToggle, disabled: false }));
    const sw = byId(els, 'custom-share');
    expect(sw.props).toMatchObject({ accessibilityRole: 'switch', accessibilityLabel: 'Share with everyone', accessibilityState: { checked: false, disabled: false } });
    (sw.props.onPress as () => void)();
    expect(onToggle).toHaveBeenCalledOnce();
    expect(texts(els)).toEqual(['Share with everyone', 'Shares only the name, the numbers and the barcode. Your name is never shown. Your brand text and serving stay with you.']);
  });

  it.each([['shared', 'Shared'], ['waiting', 'Waiting for a check'], ['community', 'Added by the community']] as const)('the %s pill says so in words', (kind, words) => {
    for (const scheme of ['light', 'dark'] as const) expect(texts(walk(CommunityPill({ kind, scheme })))).toEqual([words]);
  });

  it('a shared food shows who says so, the calories for the amount and the three macros', () => {
    const els = walk(CommunityHero({ scheme: 'light', kcal: '168', grams: '40 g', macros: [['Protein', '5.6 g'], ['Carbs', '24 g'], ['Fat', '6 g']] }));
    expect(texts(els)).toEqual(['Added by the community', '168', 'kcal · 40 g', 'Protein', '5.6 g', 'Carbs', '24 g', 'Fat', '6 g']);
  });

  it('Amount and Meal rows read as one button each', () => {
    const row = walk(ChoiceRow({ label: 'Meal', value: 'Breakfast', onPress: vi.fn(), testID: 'm', line: true }))[0];
    expect(row.props).toMatchObject({ accessibilityRole: 'button', accessibilityLabel: 'Meal, Breakfast' });
  });

  it('Report wrong: four reasons, the first chosen, and it sends the chosen one', async () => {
    const onSend = vi.fn(() => Promise.resolve(null));
    const els = walk(ReportSheet({ visible: true, scheme: 'light', onClose: vi.fn(), onSend }));
    const radios = els.filter((e) => e.props.accessibilityRole === 'radio');
    expect(radios.map((r) => [r.props.accessibilityLabel, r.props.accessibilityState])).toEqual(COMMUNITY_REPORT_REASONS.map((r, i) => [r.label, { checked: i === 0 }]));
    expect(texts(els)).toContain('Your name is not shown to others.');
    (byId(els, 'report-food-send').props.onPress as () => void)();
    await Promise.resolve();
    expect(onSend).toHaveBeenCalledWith('numbers');
  });
});
