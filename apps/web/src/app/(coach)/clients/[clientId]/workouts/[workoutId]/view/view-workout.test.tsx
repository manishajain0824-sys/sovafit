import { describe, expect, it } from 'vitest';
import type { WorkoutDoc } from '@caltracker/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { ViewWorkout } from './view-workout';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const set = (n: number, over: Record<string, unknown> = {}) => ({
  id: u(n), setType: 'normal', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: null, targetDurationS: null, targetDistanceM: null,
  targetInclinePct: null, targetLevel: null, toFailure: false, restSeconds: 90, note: null, ...over,
});
const ex = (n: number, name: string, sets: unknown[]) => ({
  id: u(n), exerciseId: u(n + 100), exerciseName: name, trackingType: 'weight_reps', note: 'Slow down', sets, substitutes: [],
});
const doc = {
  id: u(1), name: 'Upper', notes: null,
  sections: [{ id: u(50), name: 'Warm-up' }],
  blocks: [
    { id: u(60), sectionId: u(50), kind: 'straight', exercises: [ex(2, 'Band pull-apart', [set(3)])] },
    { id: u(61), sectionId: null, kind: 'straight', exercises: [ex(4, 'Bench press', [set(5), set(6, { setType: 'warmup', restSeconds: 0 })])] },
  ],
} as unknown as WorkoutDoc;

describe('ViewWorkout', () => {
  it('renders sections and exercises as text, with no inputs or buttons', () => {
    const html = renderToStaticMarkup(<ViewWorkout doc={doc} units={{ weight: 'lb', distance: 'mi' } as never} />);
    expect(html).toContain('<h2');
    expect(html).toContain('Warm-up');
    expect(html).toContain('Bench press');
    expect(html).toContain('2 sets');
    expect(html).not.toMatch(/<(input|button)/);
  });

  it('renders an empty workout (no exercises) without crashing', () => {
    const empty = { ...doc, notes: null, sections: [], blocks: [] } as unknown as WorkoutDoc;
    const html = renderToStaticMarkup(<ViewWorkout doc={empty} units={{ weight: 'lb', distance: 'mi' } as never} />);
    expect(html).not.toContain('<h3');
    expect(html).not.toContain('<li');
  });
});
