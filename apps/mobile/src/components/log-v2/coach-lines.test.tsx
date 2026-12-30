import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

// The component is called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Text: 'Text', View: 'View', Pressable: 'Pressable' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
// No @ alias in vitest: the real rules, by relative path.
vi.mock('@/lib/logger-v2-coach-lines', () => import('../../lib/logger-v2-coach-lines'));
vi.mock('@/lib/coach-watch', () => ({ logControls: (readOnly: boolean) => ({ substituteSwitch: !readOnly }) }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ logText: () => ({}), space: { 2: 8, 3: 12 }, radius: { input: 12 } }) }));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.6 }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'x' }));
vi.mock('@/theme/typography', () => ({ logMaxFontScale: () => 1 }));

const { FailureLine, SubstituteLine } = await import('./coach-lines');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

/** The element with this testID, searched through the returned tree. */
function find(node: unknown, testID: string): El | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = find(n, testID);
      if (hit) return hit;
    }
    return null;
  }
  const el = node as El;
  if (el.props?.testID === testID) return el;
  return find(el.props?.children, testID);
}

const sub = (doingInsteadOf: string | null) => ({ otherNames: 'Heel-Elevated Goblet Squat', doingInsteadOf, locked: false });

describe('the coach substitute line', () => {
  it('"Machine taken?": a tap opens the substitute sheet', () => {
    const onPress = vi.fn();
    const el = SubstituteLine({ sub: sub(null), idKey: '0-0', readOnly: false, onPress }) as ReactElement;
    const strip = find(el, 'substitute-strip-0-0');
    expect(strip?.type).toBe('Pressable');
    (strip?.props.onPress as () => void)();
    expect(onPress).toHaveBeenCalledTimes(1);
  });
  it('"Instead of": its Switch opens the sheet', () => {
    const onPress = vi.fn();
    const el = SubstituteLine({ sub: sub('Barbell Squat'), idKey: '1-0', readOnly: false, onPress }) as ReactElement;
    expect(find(el, 'substitute-doing-1-0')).not.toBeNull();
    (find(el, 'substitute-switch-1-0')?.props.onPress as () => void)();
    expect(onPress).toHaveBeenCalledTimes(1);
  });
  it('read only: no tap anywhere', () => {
    expect(SubstituteLine({ sub: sub(null), idKey: '0-0', readOnly: true, onPress: vi.fn() })).toBeNull();
    const el = SubstituteLine({ sub: sub('Barbell Squat'), idKey: '0-0', readOnly: true, onPress: vi.fn() }) as ReactElement;
    expect(find(el, 'substitute-switch-0-0')).toBeNull();
  });
});

describe('the sets-to-failure line', () => {
  const set = (setType: string, toFailure: boolean) => ({ setType, target: { toFailure } }) as never;
  const text = (node: unknown): string => (typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text((node as El).props?.children) : '');

  it('names the sets to failure, following the live list', () => {
    const sets = [set('normal', false), set('normal', true), set('normal', true)];
    const el = FailureLine({ sets, idKey: '0-0' }) as ReactElement;
    expect(find(el, 'failure-sets-0-0')).not.toBeNull();
    expect(text(el)).toBe('Sets 2 and 3: go to failure.');
    expect(text(FailureLine({ sets: [...sets, set('normal', false)], idKey: '0-0' }))).toBe('Sets 2 and 3: go to failure.');
    expect(text(FailureLine({ sets: [sets[0], sets[1]], idKey: '0-0' }))).toBe('Set 2: go to failure.');
  });

  it('shows nothing without a normal set to failure', () => {
    expect(FailureLine({ sets: [set('normal', false), set('drop', true)], idKey: '0-0' })).toBeNull();
  });
});
