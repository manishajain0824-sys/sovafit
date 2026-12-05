import { describe, expect, it } from 'vitest';
import { estimateVo2Max, rockportVo2Max, vo2AgeBand, vo2Category, walkMinutes } from '../../src/calculators/vo2-max';
import { KG_PER_LB } from '../../src/units/units';

describe('rockportVo2Max (Kline et al. 1987)', () => {
  it("Omni's worked example: man, 32, 78 kg, 16 min 10 s, 20 beats in 10 s (120 bpm) → 42 mL/kg/min", () => {
    const v = rockportVo2Max({ sex: 'male', age: 32, weightKg: 78, timeMin: walkMinutes(16, 10), heartRate: 20 * 6 });
    expect(v).toBeCloseTo(41.975, 3);
    expect(Math.round(v)).toBe(42);
  });
  it('woman, 40, 150 lb, 15:00, 140 bpm: 132.853 − 11.535 − 15.508 − 48.9735 − 21.91 = 34.93', () => {
    expect(rockportVo2Max({ sex: 'female', age: 40, weightKg: 150 * KG_PER_LB, timeMin: 15, heartRate: 140 })).toBeCloseTo(34.9265, 4);
  });
  it('sex adds 6.315 for men', () => {
    const base = { age: 40, weightKg: 70, timeMin: 15, heartRate: 140 };
    expect(rockportVo2Max({ ...base, sex: 'male' }) - rockportVo2Max({ ...base, sex: 'female' })).toBeCloseTo(6.315, 10);
  });
});

describe('walkMinutes', () => {
  it('turns minutes and seconds into decimal minutes', () => {
    expect(walkMinutes(16, 10)).toBeCloseTo(16.1667, 4);
    expect(walkMinutes(15, 0)).toBe(15);
    expect(walkMinutes(12, 30)).toBe(12.5);
  });
});

describe('vo2Category (Cooper Institute)', () => {
  it('man 30–39 band edges', () => {
    expect(vo2Category('male', 32, 31.4)).toBe('Very poor');
    expect(vo2Category('male', 32, 31.5)).toBe('Poor');
    expect(vo2Category('male', 32, 40.9)).toBe('Fair');
    expect(vo2Category('male', 32, 41.975)).toBe('Good'); // Omni example: 42.0
    expect(vo2Category('male', 32, 49.4)).toBe('Excellent');
    expect(vo2Category('male', 32, 49.5)).toBe('Superior');
  });
  it('woman 40–49 and 60+', () => {
    expect(vo2Category('female', 40, 34.93)).toBe('Excellent');
    expect(vo2Category('female', 49, 28.9)).toBe('Fair');
    expect(vo2Category('female', 75, 17.4)).toBe('Very poor');
    expect(vo2Category('female', 75, 31.5)).toBe('Superior');
  });
  it('rounds to the shown decimal before comparing (31.46 shows 31.5)', () => {
    expect(vo2Category('male', 35, 31.46)).toBe('Poor');
  });
  it('no category under 13', () => {
    expect(vo2Category('male', 12, 50)).toBeNull();
  });
});

describe('estimateVo2Max', () => {
  const ok = { sex: 'male' as const, age: 32, weightKg: 78, timeMin: walkMinutes(16, 10), heartRate: 120 };
  it('gives the value and category', () => {
    const r = estimateVo2Max(ok);
    expect(r?.vo2Max).toBeCloseTo(41.975, 3);
    expect(r?.category).toBe('Good');
  });
  it('rejects out-of-range inputs', () => {
    expect(estimateVo2Max({ ...ok, age: 17 })).toBeNull();
    expect(estimateVo2Max({ ...ok, age: 91 })).toBeNull();
    expect(estimateVo2Max({ ...ok, weightKg: 29 })).toBeNull();
    expect(estimateVo2Max({ ...ok, timeMin: 7.9 })).toBeNull();
    expect(estimateVo2Max({ ...ok, timeMin: 40.1 })).toBeNull();
    expect(estimateVo2Max({ ...ok, heartRate: 59 })).toBeNull();
    expect(estimateVo2Max({ ...ok, heartRate: 221 })).toBeNull();
    expect(estimateVo2Max({ ...ok, heartRate: Number.NaN })).toBeNull();
  });
  it('rejects a result under 10 (implausible inputs together)', () => {
    expect(estimateVo2Max({ sex: 'female', age: 90, weightKg: 250, timeMin: 40, heartRate: 220 })).toBeNull();
  });
});

describe('vo2AgeBand', () => {
  it('names the table row', () => {
    expect(vo2AgeBand(12)).toBeNull();
    expect(vo2AgeBand(13)).toBe('13–19');
    expect(vo2AgeBand(19)).toBe('13–19');
    expect(vo2AgeBand(20)).toBe('20–29');
    expect(vo2AgeBand(32)).toBe('30–39');
    expect(vo2AgeBand(59)).toBe('50–59');
    expect(vo2AgeBand(60)).toBe('60+');
    expect(vo2AgeBand(90)).toBe('60+');
  });
});
