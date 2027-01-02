import { describe, expect, it, vi } from 'vitest';
import { dayLeft } from '@caltracker/shared';

// Called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Text: 'Text', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('@/theme/theme', () => ({ palette: { danger: 'red', warning: 'amber', dangerBg: 'redBg', warningBg: 'amberBg' }, radius: { card: 20 }, trackFill: 'track' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));
vi.mock('@/components/ui/painter-style', () => ({ painterCardStyle: () => ({}), accentLine: () => ({ clip: {}, line: {} }) }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { muted: {} } }));

const { LeftTodayCard, LimitAlerts } = await import('./pick-left');

type El = { type: unknown; props: { testID?: string; style?: unknown; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const textOf = (n: unknown): string => (typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(textOf).join('') : n && typeof n === 'object' && 'props' in n ? textOf((n as El).props.children) : '');
const byId = (tree: El[], id: string) => tree.find((e) => e.props.testID === id);

const goal = { kcal: 1718, protein: 163, carbs: 190, fat: 57 };
const planned = { kcal: 826, protein: 42, carbs: 138, fat: 36 };
const none = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
const salmon = { kcal: 490, protein: 42, carbs: 40, fat: 18 };
const two = { kcal: 980, protein: 84, carbs: 80, fat: 36 };

describe('LeftTodayCard', () => {
  const tree = (picks: typeof none) => walk(LeftTodayCard({ line: 'Today · goal 1,718', left: dayLeft(goal, planned, picks)! }));

  it('shows what is left', () => {
    const t = tree(none);
    expect(textOf(byId(t, 'pick-left-line'))).toBe('Today · goal 1,718');
    expect(textOf(byId(t, 'pick-left-kcal'))).toBe('892 kcal left');
    expect(textOf(byId(t, 'pick-left-protein'))).toBe('121 gprotein left');
    expect(textOf(byId(t, 'pick-left-fat'))).toBe('21 gfat left');
  });

  it('says over, without a minus sign', () => {
    const t = tree(two);
    expect(textOf(byId(t, 'pick-left-kcal'))).toBe('88 kcal over');
    expect(textOf(byId(t, 'pick-left-carbs'))).toBe('28 gcarbs over');
  });
});

describe('LimitAlerts', () => {
  it('names the weekday when picking for another day', () => {
    const t = walk(LimitAlerts({ left: dayLeft(goal, planned, two)!, when: 'on Monday' }));
    expect(textOf(byId(t, 'pick-alert-over'))).toBe('Over your limit88 kcal, 28 g carbs and 15 g fat over on Monday. You can still keep it.');
  });
  const tree = (picks: typeof none) => walk(LimitAlerts({ left: dayLeft(goal, planned, picks)!, when: 'today' }));

  it('is silent with room left', () => {
    expect(tree(none).filter((e) => e.props.testID)).toEqual([]);
  });
  it('warns when close, naming what is left', () => {
    const t = tree(salmon);
    expect(textOf(byId(t, 'pick-alert-close'))).toBe('Close to your limit12 g carbs and 3 g fat left today.');
    expect(byId(t, 'pick-alert-over')).toBeUndefined();
  });
  it('says what is over and that it can be kept', () => {
    expect(textOf(byId(tree(two), 'pick-alert-over'))).toBe('Over your limit88 kcal, 28 g carbs and 15 g fat over today. You can still keep it.');
  });
});
