import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MeasurementChips } from './measurements-menu';

const chips = (trackingType: Parameters<typeof MeasurementChips>[0]['trackingType']) =>
  renderToStaticMarkup(
    <MeasurementChips id="m1" trackingType={trackingType} exerciseName="Suitcase Carry" onToggle={() => {}} rest onToggleRest={() => {}} />,
  );

describe('measurement chips', () => {
  it('lets a coach change a distance exercise: Weight, Reps, Time, Distance and Rest chips (head coach, 8 Dec 2026)', () => {
    const html = chips('weight_distance');
    for (const name of ['Weight', 'Reps', 'Time', 'Distance', 'Rest']) {
      expect(html).toContain(`aria-label="${name} for Suitcase Carry"`);
    }
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Weight for Suitcase Carry"/);
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Distance for Suitcase Carry"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Time for Suitcase Carry"[^>]*title="Replaces Distance"/);
    expect(html).not.toContain('Weight · Distance');
  });

  it('has an id the ⋯ menu\'s "Change metrics" focuses', () => {
    expect(chips('weight_reps')).toContain('id="m1"');
  });

  it('keeps a cardio exercise locked: its kind as text, and Rest', () => {
    const html = chips('cardio_incline');
    expect(html).toContain('Time · Distance · Incline');
    expect(html).not.toContain('aria-label="Time for Suitcase Carry"');
    expect(html).toContain('aria-label="Rest for Suitcase Carry"');
  });
});
