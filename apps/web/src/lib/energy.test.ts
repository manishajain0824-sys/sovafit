import { describe, expect, it } from 'vitest';
import { buildWeekView, energyLogOf, energyPlanOf, loadEnergy, parseFactor, validFactor } from './energy';

import { d, fixture, log } from './energy-fixture';

const THIS = d('2026-12-14');
const day = (v: ReturnType<typeof buildWeekView>, iso: string) => v.days.find((x) => x.date === iso)!;

describe('buildWeekView', () => {
  it('counts planned, done, extra and missed days, with the 4-week average', () => {
    const v = buildWeekView(fixture(), THIS);
    expect(v.plan).toMatchObject({ planned: 3, done: 2, extra: 0, missed: 0 });
    const extraDay = buildWeekView(fixture({ logs: [log('a', '2026-12-14'), log('x', '2026-12-15')] }), THIS);
    expect(extraDay.plan).toMatchObject({ done: 2, extra: 1, missed: 1 }); // Wed's planned workout was never done
    expect(day(extraDay, '2026-12-15').sessions).toHaveLength(1);
    expect(v.avgDone4w).toBe(0.5); // 2 done this week, none in the three before
  });

  it('works burn and the day total from the shared functions (BMR from a recent scan x factor + burn)', () => {
    const v = buildWeekView(fixture(), THIS);
    const mon = day(v, '2026-12-14');
    expect(v.bmr).toMatchObject({ source: 'inbody', kcal: 1800, stale: [] });
    expect(mon.sessions[0]).toMatchObject({ minutes: 60, effort: 'Good', kcal: 320, flags: [] });
    expect(mon.base).toBe(2160); // 1800 x 1.2
    expect(mon.total).toBe(2480);
    // Mon-Thu only (today is Thu): the base of Fri-Sun is not counted yet, same days as the food target
    expect(v.energy).toEqual({ base: 4 * 2160, burn: 640, total: 4 * 2160 + 640, soFar: true, days: 4, through: '2026-12-17', missingBmrDays: 0 });
  });

  it('a temporary calorie week: its days have its own numbers, the other days of the week the normal ones', () => {
    const temp = { id: 't1', startsOn: d('2026-12-16'), endsOn: d('2026-12-19'), label: 'Holiday', targets: { calories: 1100, protein: 150, carbs: 250, fat: 70 }, plan: { pattern: 'zigzag' as const, highDays: [6], extra: { protein: 0, carbs: 60, fat: 0 } } };
    const v = buildWeekView(fixture({ temps: [temp] }), THIS);
    // +240 on Saturday, 40 less on the six others; 1,060 is not lifted to 1,200: the coach saved it.
    expect(v.days.map((x) => x.targetKcal)).toEqual([2400, 2400, 1060, 1060, 1060, 1340, 2400]);
    expect(day(v, '2026-12-19').kind).toBe('higher');
    expect(v.targetKcal).toBe(2 * 2400 + 2 * 1060);
    expect(v.balanceKcal).toBe(v.targetKcal! - v.energy.total);
    expect(buildWeekView(fixture({ temps: [temp] }), d('2026-12-07'))).toEqual(buildWeekView(fixture(), d('2026-12-07')));
  });

  it('flags a missing effort rating and a time that was estimated (auto-finished)', () => {
    const v = buildWeekView(
      fixture({
        logs: [
          log('n', '2026-12-14', { feel: null }),
          log('auto', '2026-12-16', { autoFinished: true, sets: [{ kind: 'strength', completedAt: '2026-12-16T09:00:00Z' }, { kind: 'strength', completedAt: '2026-12-16T09:40:00Z' }] }),
        ],
      }),
      THIS,
    );
    expect(day(v, '2026-12-14').sessions[0]).toMatchObject({ effort: null, flags: ['effort_not_given'] });
    expect(day(v, '2026-12-16').sessions[0]).toMatchObject({ minutes: 45, flags: ['time_estimated'] });
  });

  it('falls back to a formula, with the reason, when the scan is stale (old or the weight moved)', () => {
    const old = buildWeekView(fixture({ scans: [{ date: d('2026-09-01'), bmrKcal: 1800, weightKg: 80 }] }), THIS);
    expect(old.bmr.source).toBe('mifflin');
    expect(old.bmr.stale).toEqual(['scan_old']);
    const moved = buildWeekView(fixture({ weighIns: [{ date: d('2026-12-10'), weightKg: 83 }] }), THIS);
    expect(moved.bmr.stale).toEqual(['scan_weight_moved']);
    expect(moved.weightKg).toBe(83);
  });

  it('has no resting energy without any scan, weigh-in or calculation, and shows no total or balance', () => {
    const v = buildWeekView(fixture({ scans: [], weighIns: [], profile: null }), THIS);
    expect(v.bmr.source).toBe('none');
    expect(day(v, '2026-12-14').total).toBeNull();
    expect(v.balanceKcal).toBeNull();
  });

  it('linear plan: every day has the flat goal; the balance is the target minus what the body used, up to today', () => {
    const v = buildWeekView(fixture(), THIS);
    expect(v.days.every((x) => x.targetKcal === 2400)).toBe(true);
    expect(v.targetKcal).toBe(2400 * 4); // Mon-Thu
    // used Mon-Thu: 4 x 2160 + 640 burn
    expect(v.balanceKcal).toBe(2400 * 4 - (4 * 2160 + 640));
    expect(v.highDaysFollowSchedule).toBe(false);
  });

  const zig = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 0, carbs: 50, fat: 0 } };
  it('zigzag on fixed weekdays: the high days are Sat and Sun, whatever is scheduled', () => {
    const v = buildWeekView(fixture({ plans: [{ effectiveFrom: d('2026-11-01'), plan: { ...zig, highDaysFrom: 'weekdays' } }] }), THIS);
    expect(v.days.filter((x) => x.kind === 'higher').map((x) => x.date)).toEqual(['2026-12-19', '2026-12-20']);
    expect(v.highDaysFollowSchedule).toBe(false);
  });

  it('zigzag following the schedule: the high days are the scheduled workout days (Mon, Wed, Sat)', () => {
    const plans = [{ effectiveFrom: d('2026-11-01'), plan: { ...zig, highDaysFrom: 'scheduled' as const } }];
    const v = buildWeekView(fixture({ plans }), THIS);
    expect(v.days.filter((x) => x.kind === 'higher').map((x) => x.date)).toEqual(['2026-12-14', '2026-12-16', '2026-12-19']);
    expect(v.highDaysFollowSchedule).toBe(true);
    // the whole week still adds up to 7 x the goal
    expect(buildWeekView(fixture({ today: d('2026-12-21'), plans }), THIS).targetKcal).toBe(2400 * 7);
  });

  it('shows no target when there is no daily goal', () => {
    const v = buildWeekView(fixture({ base: null }), THIS);
    expect(v.hasTarget).toBe(false);
    expect(v.targetKcal).toBeNull();
    expect(day(v, '2026-12-14').targetKcal).toBeNull();
  });

  it('calories without grams (no daily goal here) and a Linear stretch: the stretch days have a target, and the week says so', () => {
    const temp = { id: 't1', startsOn: d('2026-12-14'), endsOn: d('2026-12-20'), label: null, targets: { calories: 2300, protein: null, carbs: null, fat: null }, plan: { pattern: 'linear' as const } };
    const all = buildWeekView(fixture({ base: null, temps: [temp] }), THIS);
    expect(all).toMatchObject({ hasTarget: true, targetKcal: 4 * 2300 });
    const some = buildWeekView(fixture({ base: null, temps: [{ ...temp, startsOn: d('2026-12-16') }] }), THIS);
    expect(some).toMatchObject({ hasTarget: true, targetKcal: null });
    expect(buildWeekView(fixture({ base: null, temps: [temp] }), d('2026-12-07')).hasTarget).toBe(false);
  });

  it('the weekly plan is not named for a week that stretches cover whole', () => {
    const plans = [{ effectiveFrom: d('2026-12-01'), plan: { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 0, carbs: 50, fat: 0 } } }] as unknown as ReturnType<typeof fixture>['plans'];
    const temp = { id: 't1', startsOn: d('2026-12-14'), endsOn: d('2026-12-20'), label: null, targets: { calories: 2300, protein: 150, carbs: 200, fat: 60 }, plan: { pattern: 'linear' as const } };
    expect(buildWeekView(fixture({ plans }), THIS).pattern).toBe('zigzag');
    expect(buildWeekView(fixture({ plans, temps: [temp] }), THIS).pattern).toBeNull();
    expect(buildWeekView(fixture({ plans, temps: [{ ...temp, endsOn: d('2026-12-16') }, { ...temp, id: 't2', startsOn: d('2026-12-17') }] }), THIS).pattern).toBeNull();
    expect(buildWeekView(fixture({ plans, temps: [{ ...temp, endsOn: d('2026-12-19') }] }), THIS).pattern).toBe('zigzag');
  });

  it('a past week is whole: no "so far", all seven days counted', () => {
    const v = buildWeekView(fixture(), d('2026-12-07'));
    expect(v.energy).toMatchObject({ soFar: false, days: 7, through: '2026-12-13', base: 7 * 2160 });
    expect(v.targetKcal).toBe(2400 * 7);
  });
});

describe('base factor', () => {
  it('accepts 1.10 to 1.60 with at most two decimals', () => {
    expect([1.1, 1.2, 1.35, 1.6].every(validFactor)).toBe(true);
    expect([1.09, 1.61, 1.234, NaN, '1.2'].some(validFactor)).toBe(false);
    expect(parseFactor('1,35')).toBe(1.35);
    expect(parseFactor('1.5')).toBe(1.5);
    expect(parseFactor('')).toBeNull();
    expect(parseFactor('2')).toBeNull();
    expect(parseFactor('1.234')).toBeNull();
  });
});

describe('row mapping', () => {
  it('maps a log: cardio vs strength by exercise type, only finished sets, kg/m as stored', () => {
    const l = energyLogOf({
      id: 'l',
      name: 'Run + lift',
      started_at: '2026-12-14T09:00:00Z',
      finished_at: '2026-12-14T10:00:00Z',
      auto_finished: false,
      feel: 4,
      log_blocks: [
        {
          log_exercises: [
            { exercises: { tracking_type: 'cardio' }, log_sets: [{ completed_at: '2026-12-14T09:10:00Z', actual_duration_s: 600, actual_distance_m: 1500, actual_incline_pct: 1 }, { completed_at: null, actual_duration_s: 600, actual_distance_m: 1500, actual_incline_pct: null }] },
            { exercises: { tracking_type: 'weight_reps' }, log_sets: [{ completed_at: '2026-12-14T09:30:00Z', actual_duration_s: null, actual_distance_m: null, actual_incline_pct: null }] },
          ],
        },
      ],
    });
    expect(l.sets).toEqual([
      { kind: 'cardio', completedAt: '2026-12-14T09:10:00Z', durationSec: 600, distanceM: 1500, inclinePct: 1 },
      { kind: 'strength', completedAt: '2026-12-14T09:30:00Z', durationSec: null, distanceM: null, inclinePct: null },
    ]);
    expect(l).toMatchObject({ autoFinished: false, feel: 4 });
  });

  it('maps a zigzag plan row with its "follow the schedule" setting, and a plain row to weekdays', () => {
    const row = { pattern: 'zigzag', high_days: [6, 7], high_days_from: 'scheduled', manual_high_dates: [], extra_protein_g: 0, extra_carbs_g: 40, extra_fat_g: 0 };
    expect(energyPlanOf(row as never)).toEqual({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 40, fat: 0 }, highDaysFrom: 'scheduled' });
    expect(energyPlanOf({ ...row, high_days_from: 'weekdays' } as never)).toMatchObject({ highDaysFrom: 'weekdays' });
    expect(energyPlanOf({ pattern: 'linear' } as never)).toEqual({ pattern: 'linear' });
  });
});

describe('loadEnergy', () => {
  const stub = (results: Record<string, { data: unknown; error: { message: string } | null }>) => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit', 'in', 'gte', 'lte']) q[m] = () => q;
      q.maybeSingle = () => Promise.resolve(results[table]);
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(results[table]).then(ok);
      return q;
    },
  });
  const ok = (data: unknown) => ({ data, error: null });
  const tables = () => ({
    profiles: ok({ time_zone: 'UTC', units: 'lb' }),
    client_energy_settings: ok({ base_factor: '1.35' }),
    nutrition_targets: ok({ calories: 2400, protein_g: 150, carbs_g: 250, fat_g: 70 }),
    nutrition_week_plans: ok([]),
    nutrition_temp_goals: ok([{ id: 't1', starts_on: '2026-12-14', ends_on: '2026-12-20', label: 'Holiday', calories: '2300', protein_g: null, carbs_g: null, fat_g: null, pattern: 'linear', high_days: null, high_days_from: 'weekdays', extra_protein_g: null, extra_carbs_g: null, extra_fat_g: null }]),
    workouts: ok([{ scheduled_on: '2026-12-14', name: 'Lower body' }, { scheduled_on: null, name: 'Loose' }]),
    workout_logs: ok([{ id: 'l1', name: 'Lower body', started_at: '2026-12-14T23:30:00Z', finished_at: '2026-12-15T00:30:00Z', auto_finished: false, feel: 3, log_blocks: [] }]),
    body_measurements: ok([{ measured_on: '2026-12-10', body_measurement_values: [{ metric_key: 'weight_kg', value: 80 }, { metric_key: 'bmr_kcal', value: 1800 }, { metric_key: 'body_fat_pct', value: 18 }] }]),
    nutrition_calculations: ok({ sex: 'female', age: 31, height_cm: '170' }),
  });

  it('maps rows: factor, units, scan and weigh-in from one measurement, profile from the last calculation, local finish day', async () => {
    const e = await loadEnergy(stub(tables()) as never, 'w', 'c');
    expect(e).toMatchObject({ units: 'lb', baseFactor: 1.35, factorIsDefault: false, base: { calories: 2400 } });
    expect(e.weekStarts).toHaveLength(4);
    expect(e.scheduled).toEqual([{ date: '2026-12-14', name: 'Lower body' }]);
    expect(e.scans).toEqual([{ date: '2026-12-10', bmrKcal: 1800, weightKg: 80 }]);
    expect(e.weighIns).toEqual([{ date: '2026-12-10', weightKg: 80 }]);
    expect(e.profile).toEqual({ heightCm: 170, age: 31, sex: 'female', bodyFatPct: 18, leanMassKg: null });
    expect(e.logs[0]?.finishedOn).toBe('2026-12-15'); // 00:30 UTC
    expect(e.temps).toMatchObject([{ id: 't1', startsOn: '2026-12-14', endsOn: '2026-12-20', label: 'Holiday', targets: { calories: 2300 } }]);
  });

  it('uses the default factor when nothing is saved, and kg when the client has kg', async () => {
    const t = { ...tables(), client_energy_settings: ok(null), profiles: ok({ time_zone: 'UTC', units: 'kg' }) };
    const e = await loadEnergy(stub(t) as never, 'w', 'c');
    expect(e).toMatchObject({ baseFactor: 1.2, factorIsDefault: true, units: 'kg' });
  });

  it('temporary weeks: a table that is not there yet is none; any other error fails loudly', async () => {
    const missing = { ...tables(), nutrition_temp_goals: { data: null, error: { code: 'PGRST205', message: 'no table' } } };
    expect((await loadEnergy(stub(missing) as never, 'w', 'c')).temps).toEqual([]);
    const broken = { ...tables(), nutrition_temp_goals: { data: null, error: { message: 'boom' } } };
    await expect(loadEnergy(stub(broken) as never, 'w', 'c')).rejects.toThrow('Could not load the energy temporary goals: boom');
  });

  it('fails loudly on a read error instead of showing partial numbers', async () => {
    const t = { ...tables(), workout_logs: { data: null, error: { message: 'boom' } } };
    await expect(loadEnergy(stub(t) as never, 'w', 'c')).rejects.toThrow('Could not load the energy workout logs: boom');
  });
});
