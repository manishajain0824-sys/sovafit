import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// Only the pure provider wrapper is tested here; the screen's modules are not loaded.
vi.mock('@/components/log/log-pages', () => ({ OptionPage: () => null }));
vi.mock('./exercise-strip', () => ({ ExerciseStrip: () => null }));
vi.mock('./classic-header', () => ({ ClassicHeader: () => null }));
vi.mock('./segment-bar', () => ({ SegmentBar: () => null }));
vi.mock('./sets-card', () => ({ SetsCard: () => null }));
vi.mock('./stopwatch-pill', () => ({ StopwatchPill: () => null }));
vi.mock('./timer-pill', () => ({ TimerPill: () => null }));
vi.mock('./coach-lines', () => ({ SubstituteLine: () => null, ProgressionLine: () => null, FailureLine: () => null }));
vi.mock('@/components/ui/exercise-dot', () => ({ ExerciseDot: () => null }));
vi.mock('./amrap-skipped', () => ({ AmrapSkipped: () => null }));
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

const { layerProviders, optionSubline, substituteSlot } = await import('./step-body');
const { FailureLine } = await import('./coach-lines');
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

describe('the coach substitute line on a step (single under History | Notes, superset under the strip)', () => {
  it('tapping it calls onSubstitute with the exercise shown', () => {
    const onSubstitute = vi.fn();
    const ex = { logExerciseId: 'le1', substitute: { otherNames: 'Goblet Squat', doingInsteadOf: null, locked: false } } as never;
    const el = substituteSlot(ex, '0-0', false, { onSubstitute }) as unknown as { props: { idKey: string; readOnly: boolean; sub: unknown; onPress: () => void } };
    expect(el.props).toMatchObject({ idKey: '0-0', readOnly: false, sub: (ex as { substitute: unknown }).substitute });
    el.props.onPress();
    expect(onSubstitute).toHaveBeenCalledWith(ex);
  });
});

describe('a pick-one step names its sets to failure', () => {
  const block = { exercises: [{ id: 'a', sets: ['a-sets'] }, { id: 'b', sets: ['b-sets'] }] } as never;
  it('gives the line the shown exercise’s sets, not the first one’s', () => {
    const el = optionSubline(block, 'b', '0-1') as unknown as { type: unknown; props: unknown };
    expect(el.type).toBe(FailureLine);
    expect(el.props).toEqual({ sets: ['b-sets'], idKey: '0-1' });
    expect(optionSubline(block, 'gone', '0-1')).toBeNull();
  });
  it('reaches the pick-one page, above its set table', () => {
    const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
    expect(read('./step-body.tsx')).toContain('subline={optionSubline(block, model.exercise.logExerciseId, idKey)}');
    const pages = read('../log/log-pages.tsx');
    expect(pages).toMatch(/\{subline\}\s*<SetTable/);
    expect(pages).toMatch(/between=\{switcher\}[^>]*subline=\{subline\}|subline=\{subline\}[^>]*between=\{switcher\}/);
  });
});
