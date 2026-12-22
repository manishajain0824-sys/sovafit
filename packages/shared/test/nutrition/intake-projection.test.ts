import { describe, expect, it } from 'vitest';
import { formatIntakeProjection, intakeProjection } from '../../src/nutrition/intake-projection';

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
    expect(p.chip).toBe('-500');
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
    expect(p.chip).toBe('at maint.');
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

  it('flags below the 1,200 minimum', () => {
    expect(intakeProjection({ ...base, goalKcal: 1199 })!.belowMinimum).toBe(true);
    expect(intakeProjection({ ...base, goalKcal: 1200 })!.belowMinimum).toBe(false);
  });
});

describe('formatIntakeProjection', () => {
  const f = (goalKcal: number, unit: 'lb' | 'kg' = 'lb') =>
    formatIntakeProjection(intakeProjection({ ...base, goalKcal, unit })!, { weightKg: 80, unit, verb: 'save it' });

  it('words a loss, a gain and maintenance', () => {
    expect(f(2250).weekly).toBe('about 0.5 lb lost a week');
    expect(f(2250).fourWeeks).toBe('2 lb in 4 weeks');
    expect(f(2750).weekly).toBe('about 0.5 lb gained a week');
    expect(f(2500).weekly).toBe('at maintenance');
    expect(f(2500).fourWeeks).toBeNull();
    expect(f(2250, 'kg').weekly).toBe('about 0.2 kg lost a week');
  });

  it('words the warnings', () => {
    expect(f(1500).warnings).toEqual(['Faster than 1% of body weight a week (1.8 lb). You can still save it.']);
    expect(f(3000).warnings).toEqual(['Faster than 0.5% of body weight a week (0.9 lb). You can still save it.']);
    expect(f(1500, 'kg').warnings).toEqual(['Faster than 1% of body weight a week (0.8 kg). You can still save it.']);
    expect(f(1100).warnings).toContain('Below the recommended minimum of 1,200 kcal a day. You can still save it.');
    expect(f(2250).warnings).toEqual([]);
  });

  it('skips the pace warning without weight', () => {
    const p = intakeProjection({ ...base, goalKcal: 1000, weightKg: null })!;
    expect(formatIntakeProjection(p, { weightKg: null, unit: 'lb', verb: 'send it' }).warnings).toEqual([
      'Below the recommended minimum of 1,200 kcal a day. You can still send it.',
    ]);
  });
});
