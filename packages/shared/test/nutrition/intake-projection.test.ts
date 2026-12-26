import { describe, expect, it } from 'vitest';
import { formatIntakeProjection, intakeChangeOver, intakeProjection } from '../../src/nutrition/intake-projection';

const base = { goalKcal: 2000, maintenanceKcal: 2500 as number | null, weightKg: 80 as number | null, unit: 'lb' as 'lb' | 'kg' };

describe('intakeProjection', () => {
  it('returns null without maintenance', () => {
    expect(intakeProjection({ ...base, maintenanceKcal: null })).toBeNull();
    expect(intakeProjection({ ...base, maintenanceKcal: 0 })).toBeNull();
  });

  it('projects a loss in lb', () => {
    const p = intakeProjection(base)!;
    expect(p.direction).toBe('lose');
    expect(p.weekly).toBe(1);
    expect(p.fourWeeks).toBe(4);
    expect(p.chip).toBe('−500');
    expect(p.belowMinimum).toBe(false);
  });

  it('projects a gain with + chip', () => {
    const p = intakeProjection({ ...base, goalKcal: 2750 })!;
    expect(p.direction).toBe('gain');
    expect(p.weekly).toBe(0.5);
    expect(p.fourWeeks).toBe(2);
    expect(p.chip).toBe('+250');
  });

  it('holds at maintenance', () => {
    const p = intakeProjection({ ...base, goalKcal: 2500 })!;
    expect(p.direction).toBe('hold');
    expect(p.weekly).toBe(0);
    expect(p.chip).toBeNull();
    expect(p.tooFast).toBe(false);
  });

  it('converts to kg for kg clients', () => {
    const p = intakeProjection({ ...base, unit: 'kg' })!;
    expect(p.weekly).toBe(0.5);
    expect(p.fourWeeks).toBe(1.8);
  });

  it('flags too fast loss (above 1% of body weight) and gain (above 0.5%)', () => {
    expect(intakeProjection({ ...base, goalKcal: 1500 })!.tooFast).toBe(true);
    expect(intakeProjection({ ...base, goalKcal: 1700 })!.tooFast).toBe(false);
    expect(intakeProjection({ ...base, goalKcal: 3000 })!.tooFast).toBe(true);
    expect(intakeProjection({ ...base, goalKcal: 2900 })!.tooFast).toBe(false);
  });

  it('no tooFast when weight is missing', () => {
    expect(intakeProjection({ ...base, goalKcal: 1000, weightKg: null })!.tooFast).toBe(false);
  });

  it('writes the chip with a true minus and thousands, none at maintenance', () => {
    expect(intakeProjection({ ...base, goalKcal: 1450 })!.chip).toBe('−1,050');
    expect(intakeProjection({ ...base, goalKcal: 2750 })!.chip).toBe('+250');
    expect(intakeProjection({ ...base, goalKcal: 2250 })!.chip).toBe('−250');
    expect(intakeProjection({ ...base, goalKcal: 2500 })!.chip).toBeNull();
  });

  it('flags below the 1,200 minimum', () => {
    expect(intakeProjection({ ...base, goalKcal: 1199 })!.belowMinimum).toBe(true);
    expect(intakeProjection({ ...base, goalKcal: 1200 })!.belowMinimum).toBe(false);
  });
});

describe('formatIntakeProjection', () => {
  const f = (goalKcal: number, unit: 'lb' | 'kg' = 'lb') =>
    formatIntakeProjection(intakeProjection({ ...base, goalKcal, unit })!, { weightKg: 80, unit, verb: 'save it' });

  it('words a loss, a gain and maintenance', () => {
    expect(f(2250).weekly).toBe('≈ 0.5 lb lost a week');
    expect(f(2250).fourWeeks).toBe('2 lb in 4 weeks');
    expect(f(2750).weekly).toBe('≈ 0.5 lb gained a week');
    expect(f(2500).weekly).toBe('weight stays about the same');
    expect(f(2500).fourWeeks).toBeNull();
    expect(f(2250, 'kg').weekly).toBe('≈ 0.2 kg lost a week');
  });

  it('pins the picture blocks in lb and kg (whole numbers print without .0)', () => {
    const both = (goalKcal: number, unit: 'lb' | 'kg', weightKg = 80) =>
      formatIntakeProjection(intakeProjection({ ...base, goalKcal, weightKg, unit })!, { weightKg, unit, verb: 'save it' });
    // -250 kcal a day: 0.5 lb a week, 2 lb in 4 weeks; kg 0.2 / 0.9
    expect(both(2250, 'lb')).toMatchObject({ weekly: '≈ 0.5 lb lost a week', fourWeeks: '2 lb in 4 weeks' });
    expect(both(2250, 'kg')).toMatchObject({ weekly: '≈ 0.2 kg lost a week', fourWeeks: '0.9 kg in 4 weeks' });
    // -150 kcal a day: 0.3 / 1.2
    expect(both(2350, 'lb')).toMatchObject({ weekly: '≈ 0.3 lb lost a week', fourWeeks: '1.2 lb in 4 weeks' });
    // -850 kcal a day: 1.7 / 6.8, safe pace 1.8 lb for 80 kg is fine here; 70 kg body weight gives the 1.5 lb safe pace
    expect(both(1650, 'lb', 70)).toMatchObject({ weekly: '≈ 1.7 lb lost a week', fourWeeks: '6.8 lb in 4 weeks' });
    expect(both(1650, 'lb', 70).warnings).toEqual(['Faster than 1% of body weight a week (1.5 lb). You can still save it.']);
    // -1,050 kcal a day: 2.1 / 8.4
    expect(both(1450, 'lb', 90)).toMatchObject({ weekly: '≈ 2.1 lb lost a week', fourWeeks: '8.4 lb in 4 weeks' });
    // kg: 0.8 / 3.1 with a safe pace of 0.7 kg (70 kg)
    expect(both(1650, 'kg', 70)).toMatchObject({ weekly: '≈ 0.8 kg lost a week', fourWeeks: '3.1 kg in 4 weeks' });
    expect(both(1650, 'kg', 70).warnings).toEqual(['Faster than 1% of body weight a week (0.7 kg). You can still save it.']);
  });

  it('words the warnings', () => {
    expect(f(1500).warnings).toEqual(['Faster than 1% of body weight a week (1.8 lb). You can still save it.']);
    expect(f(3000).warnings).toEqual(['Faster than 0.5% of body weight a week (0.9 lb). You can still save it.']);
    expect(f(1500, 'kg').warnings).toEqual(['Faster than 1% of body weight a week (0.8 kg). You can still save it.']);
    expect(f(1100).warnings).toContain('Below the 1,200 kcal minimum. You can still save it.');
    expect(f(2250).warnings).toEqual([]);
  });

  it('skips the pace warning without weight', () => {
    const p = intakeProjection({ ...base, goalKcal: 1000, weightKg: null })!;
    expect(formatIntakeProjection(p, { weightKg: null, unit: 'lb', verb: 'send it' }).warnings).toEqual([
      'Below the 1,200 kcal minimum. You can still send it.',
    ]);
  });
});

describe('intakeChangeOver', () => {
  it('scales the change to the days (frame 2: 150 over for 14 days = 0.6 lb)', () => {
    expect(intakeChangeOver({ goalKcal: 2300, maintenanceKcal: 2150, days: 14, unit: 'lb' })).toBe(0.6);
    expect(intakeChangeOver({ goalKcal: 1100, maintenanceKcal: 2150, days: 14, unit: 'lb' })).toBe(4.2);
    expect(intakeChangeOver({ goalKcal: 2300, maintenanceKcal: 2150, days: 14, unit: 'kg' })).toBe(0.3);
  });
});
