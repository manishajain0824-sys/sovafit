import { beforeEach, describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags, and state is kept between calls here.
const state: unknown[] = [];
let slot = 0;
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useState: (first: unknown) => {
    const i = slot++;
    if (!(i in state)) state[i] = first;
    return [state[i], (next: unknown) => { state[i] = next; }];
  },
}));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, ScrollView: 'ScrollView', Text: 'Text', View: 'View', useWindowDimensions: () => ({ width: 390 }) }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/components/ui', () => ({ Button: 'Button' }));
vi.mock('@/components/ui/nav-buttons', () => ({ CloseButton: 'CloseButton' }));
vi.mock('@/components/ui/painter-style', () => ({ chipStyle: () => ({ box: {}, text: {} }) }));
vi.mock('@/components/log/coach-photo', () => ({ coachFullSource: (p: unknown) => p }));
vi.mock('@/lib/coach-photo-layers', () => ({ coachPairOk: () => false }));
vi.mock('@/lib/demo-link', () => ({ exerciseDemoUrl: (url: string | null | undefined, name: string | null) => url ?? (name ? `search:${name}` : null) }));
vi.mock('@/lib/exercise-detail-api', () => ({ exerciseImageUrl: (p: string) => p }));
vi.mock('@/lib/open-demo', () => ({ openDemo: vi.fn() }));
vi.mock('@/theme/theme', () => ({ contentMaxWidth: 600, sheetFill: 'x' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), logText: () => ({}), sheetTitle: () => ({}), space: {}, radius: {}, scheme: 'light' }) }));
vi.mock('./exercise-gallery', () => ({ ExerciseGallery: 'ExerciseGallery' }));

const { ExerciseInfoSheet } = await import('./exercise-info-sheet');
type Detail = NonNullable<Parameters<typeof ExerciseInfoSheet>[0]['detail']>;

const squat = { imagePaths: ['start.jpg', 'end.jpg'], videoUrl: null, primaryMuscles: ['quadriceps'], secondaryMuscles: [], equipment: 'barbell', instructions: ['Step under the bar.'] } as unknown as Detail;
const curl = { ...squat, primaryMuscles: ['biceps'], instructions: ['Curl.'] };
const MISSING = 'Details aren’t available right now.';

/** One render of the sheet: whether it is open, and everything it shows. */
function show(name: string | null, detail: Detail | undefined) {
  // As React does: a state change made while rendering renders again before anything is shown.
  let out: { props: { visible: boolean } } | undefined;
  for (let i = 0; i < 2; i++) {
    slot = 0;
    out = ExerciseInfoSheet({ name, detail, onClose: () => undefined });
  }
  return { open: out?.props.visible, shown: JSON.stringify(out) };
}

describe('ExerciseInfoSheet', () => {
  beforeEach(() => { state.length = 0; });

  it('keeps showing the exercise while it slides away after closing', () => {
    show('Barbell Squat', squat);
    const closing = show(null, undefined);
    expect(closing.open).toBe(false);
    expect(closing.shown).not.toContain(MISSING);
    for (const kept of ['Barbell Squat', 'start.jpg', 'Quadriceps', 'Step under the bar.', 'Watch demo']) expect(closing.shown).toContain(kept);
  });

  it('shows the next exercise, not the last one, when it opens again', () => {
    show('Barbell Squat', squat);
    show(null, undefined);
    const next = show('Biceps Curl', curl);
    expect(next.open).toBe(true);
    expect(next.shown).toContain('Curl.');
    expect(next.shown).not.toContain('Step under the bar.');
  });

  it('says so when an exercise has no details, never the last exercise’s', () => {
    show('Barbell Squat', squat);
    show(null, undefined);
    const next = show('Biceps Curl', undefined);
    expect(next.shown).toContain(MISSING);
    expect(next.shown).not.toContain('Step under the bar.');
  });

  it('shows details that arrive while it is open', () => {
    expect(show('Barbell Squat', undefined).shown).toContain(MISSING);
    expect(show('Barbell Squat', squat).shown).toContain('Step under the bar.');
  });
});
