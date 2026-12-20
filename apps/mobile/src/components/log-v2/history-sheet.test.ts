import { describe, expect, it, vi } from 'vitest';

// Only the pure helper is under test: stub the native modules the sheet file imports.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 }, Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View', useWindowDimensions: () => ({ width: 390, height: 844 }) }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0 }) }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Polyline: 'Polyline', Rect: 'Rect', Text: 'SvgText' }));
vi.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: 'BottomSheet' }));
vi.mock('@/components/ui/nav-buttons', () => ({ CloseButton: 'CloseButton' }));
vi.mock('@/lib/logger-v2-chart', () => ({ historyChart: () => null }));
vi.mock('@caltracker/shared', () => ({ kgToInput: (x: number) => x, weightUnitOf: () => 'kg' }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'f' }));
vi.mock('@/theme/theme', () => ({ contentMaxWidth: 600, palette: new Proxy({}, { get: () => 'c' }), pressedOpacity: 0.7, sheetFill: 'c' }));
vi.mock('@/theme/typography', () => ({ logMaxFontScale: () => 1.4 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({}) }));

const { backdropClearance, sheetMaxHeight } = await import('./history-sheet');

describe('the History sheet top clearance', () => {
  it('keeps the sheet below the status bar / Dynamic Island', () => {
    expect(backdropClearance(59)).toBe(59);
    expect(backdropClearance(20)).toBe(20);
  });
  it('is zero when there is no inset', () => {
    expect(backdropClearance(0)).toBe(0);
    expect(backdropClearance(-3)).toBe(0);
  });
});

describe('the History sheet max height', () => {
  it('is the window under the inset, so tall content scrolls', () => {
    expect(sheetMaxHeight(667, 20)).toBe(647);
    expect(sheetMaxHeight(874, 62)).toBe(812);
  });
  it('never goes negative', () => {
    expect(sheetMaxHeight(10, 59)).toBe(0);
  });
});
