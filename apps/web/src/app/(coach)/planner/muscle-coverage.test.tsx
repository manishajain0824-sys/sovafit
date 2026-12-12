import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COVERAGE_GROUP_IDS, programAnalytics, type WorkoutDoc } from '@caltracker/shared';
import { ANATOMY_KEY, MuscleCoverage, coverageStates, readAnatomyPref } from './muscle-coverage';

const doc = {
  id: 'w1',
  name: 'Push',
  sections: [],
  blocks: [{ id: 'b', sectionId: null, kind: 'straight', exercises: [{ exerciseId: 'bench', exerciseName: 'Bench Press', trackingType: 'weight_reps', sets: [{ id: 's', setType: 'normal' }] }] }],
} as unknown as WorkoutDoc;
const analytics = programAnalytics({
  scope: 'picked',
  docs: [{ doc, occurrences: 1 }],
  exerciseMuscles: { bench: { primary: ['chest'], secondary: ['triceps'] } },
});
const html = renderToStaticMarkup(<MuscleCoverage analytics={analytics} scopeLabel="Picked workouts" onAddFor={() => {}} />);

afterEach(() => vi.unstubAllGlobals());

describe('MuscleCoverage', () => {
  it('lists every group once: Targeted and Missing are exclusive and exhaustive', () => {
    const ids = [...html.matchAll(/data-testid="cov-([a-z_]+)"/g)].map((m) => m[1]!).filter((id) => id !== 'toggle' && id !== 'figures' && id !== 'targeted' && id !== 'missing' && id !== 'popover');
    expect(ids.sort()).toEqual([...COVERAGE_GROUP_IDS].sort());
    expect(analytics.coverage.targeted).toEqual(['chest', 'triceps']);
    expect(html.match(/data-testid="cov-add-/g)).toHaveLength(12);
  });

  it('shows the figures by default (the toggle lives in the toolbar Options menu), with the scope chip', () => {
    expect(html).toContain('data-testid="cov-figures"');
    expect(html).not.toContain('cov-toggle');
    expect(html).toContain('Picked workouts');
    expect(html).toContain('aria-label="Front of body"');
    expect(html).toContain('aria-label="Back of body"');
  });

  it('paints covered and missing regions from the same result', () => {
    const s = coverageStates(analytics);
    expect(s.chest).toBe('covered');
    expect(s.triceps).toBe('covered');
    expect(s.quads).toBe('missing');
    expect(s.glute_max).toBe('missing');
  });
});

describe('anatomy preference', () => {
  it('defaults to shown, reads "off", and survives blocked storage', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => null } });
    expect(readAnatomyPref()).toBe(true);
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => (k === ANATOMY_KEY ? 'off' : null) } });
    expect(readAnatomyPref()).toBe(false);
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('blocked');
        },
      },
    });
    expect(readAnatomyPref()).toBe(true);
  });
});
