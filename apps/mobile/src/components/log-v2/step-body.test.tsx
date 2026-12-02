import { describe, expect, it, vi } from 'vitest';

// Only the pure provider wrapper is tested here; the screen's modules are not loaded.
vi.mock('@/components/log/log-pages', () => ({ OptionPage: () => null }));
vi.mock('./exercise-strip', () => ({ ExerciseStrip: () => null }));
vi.mock('./classic-header', () => ({ ClassicHeader: () => null }));
vi.mock('./segment-bar', () => ({ SegmentBar: () => null }));
vi.mock('./sets-card', () => ({ SetsCard: () => null }));
vi.mock('./coach-lines', () => ({ SubstituteLine: () => null, ProgressionLine: () => null }));
vi.mock('@/components/ui/exercise-dot', () => ({ ExerciseDot: () => null }));
vi.mock('@/lib/log-flow-model', () => ({ buildPage: () => null, prefillSets: () => [] }));
vi.mock('@/lib/logger-v2-rows', () => ({ setsCard: () => null }));
vi.mock('@/lib/workouts', () => ({ supersetLetters: () => [] }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({}) }));
vi.mock('@/theme/theme', () => ({ palette: {} }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'x' }));
vi.mock('@/theme/typography', () => ({ logMaxFontScale: () => 1 }));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Text: 'Text', View: 'View' }));
vi.mock('@/components/log/set-table', async () => {
  const { createContext } = await import('react');
  return { FieldNavContext: createContext(null), RowSwipeContext: createContext(null) };
});

const { layerProviders } = await import('./step-body');
const { FieldNavContext, RowSwipeContext } = await import('@/components/log/set-table');

type El = { type: unknown; props: { value: unknown; children: El | string } };

describe('a step layer keeps the same tree when it goes in or out (no remount)', () => {
  const nav = { id: 'nav' } as never;
  const host = { id: 'host' } as never;
  it('live and hidden: same element types at every level; only the context values change', () => {
    const live = layerProviders(true, nav, host, 'body') as unknown as El;
    const hidden = layerProviders(false, nav, host, 'body') as unknown as El;
    expect(hidden.type).toBe(live.type);
    expect(live.type).toBe(FieldNavContext.Provider ?? FieldNavContext);
    const liveInner = live.props.children as El;
    const hiddenInner = hidden.props.children as El;
    expect(hiddenInner.type).toBe(liveInner.type);
    expect(liveInner.type).toBe(RowSwipeContext.Provider ?? RowSwipeContext);
    expect(liveInner.props.children).toBe('body');
    expect(hiddenInner.props.children).toBe('body');
    expect([live.props.value, liveInner.props.value]).toEqual([nav, host]);
    expect([hidden.props.value, hiddenInner.props.value]).toEqual([null, null]);
  });
});
