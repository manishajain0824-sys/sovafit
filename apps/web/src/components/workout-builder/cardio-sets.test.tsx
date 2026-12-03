import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { WorkoutSetDoc } from '@caltracker/shared';
import { SetTable } from './set-table';
import { AddSetButton } from './block-editor';

const set: WorkoutSetDoc = {
  id: '00000000-0000-4000-8000-000000000001',
  setType: 'normal',
  targetRepsMin: null,
  targetRepsMax: null,
  targetWeightKg: null,
  targetDurationS: 1800,
  targetDistanceM: 3000,
  targetInclinePct: 5,
  toFailure: false,
  restSeconds: 0,
  note: null,
};

const table = (trackingType: Parameters<typeof SetTable>[0]['trackingType'], extra: Partial<Parameters<typeof SetTable>[0]> = {}) =>
  renderToStaticMarkup(
    <SetTable
      sets={[set]}
      names={['Treadmill interval 1']}
      trackingType={trackingType}
      units="kg"
      restShown={[false]}
      errors={new Map()}
      onUpdate={() => {}}
      onRemove={() => {}}
      {...extra}
    />,
  );

describe('cardio in the workout builder', () => {
  it('shows Time, Distance and Incline % for a treadmill, with the incline box filled', () => {
    const html = table('cardio_incline');
    expect(html).toContain('<span>Time</span>');
    expect(html).toContain('Distance (km)');
    expect(html).toContain('Incline %');
    expect(html).toContain('aria-label="Incline (%)"');
    expect(html).toContain('value="5"');
    expect(html).toContain('value="30:00"');
    // A session is numbered, never called "Set".
    expect(html).not.toContain('<span>Set</span>');
  });

  it('shows a Level box for a bike, and no incline', () => {
    const html = table('cardio_level');
    expect(html).toContain('<span>Level</span>');
    expect(html).not.toContain('Incline %');
  });

  it('shows weight and distance for a sled', () => {
    const html = table('weight_distance');
    expect(html).toContain('Weight (kg)');
    expect(html).toContain('Distance (km)');
  });

  it('says "Reps / leg" for a lunge', () => {
    expect(table('weight_reps', { perSide: 'leg' })).toContain('Reps / leg');
  });

  it('adds an interval, not a set, to a cardio exercise', () => {
    const cardio = renderToStaticMarkup(<AddSetButton label="Add a set to Treadmill" trackingType="cardio_incline" onClick={() => {}} />);
    expect(cardio).toContain('+ Interval');
    expect(cardio).toContain('aria-label="Add an interval to Treadmill"');
    const lift = renderToStaticMarkup(<AddSetButton label="Add a set to Squat" trackingType="weight_reps" onClick={() => {}} />);
    expect(lift).toContain('+ Set');
  });
});
