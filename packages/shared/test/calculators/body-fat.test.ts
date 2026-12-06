import { describe, expect, it } from 'vitest';
import {
  bodyDensity,
  bodyFatBand,
  estimateBodyFat,
  siriBodyFat,
  skinfoldSites,
  SKINFOLD_METHOD_KEYS,
  SKINFOLD_SITES,
} from '../../src/calculators/body-fat';

describe('siriBodyFat', () => {
  it('is 495 / D − 450', () => {
    expect(siriBodyFat(1.1)).toBeCloseTo(0, 10);
    expect(siriBodyFat(1.0)).toBeCloseTo(45, 10);
    expect(siriBodyFat(1.05)).toBeCloseTo(21.4286, 4);
  });
});

describe('skinfoldSites', () => {
  it('Jackson–Pollock 3-site: chest, abdomen, thigh for men; triceps, suprailiac, thigh for women', () => {
    expect(skinfoldSites('jp3', 'male')).toEqual(['chest', 'abdomen', 'thigh']);
    expect(skinfoldSites('jp3', 'female')).toEqual(['triceps', 'suprailiac', 'thigh']);
  });
  it('7-site uses the same seven for both sexes', () => {
    const seven = ['chest', 'midaxillary', 'triceps', 'subscapular', 'abdomen', 'suprailiac', 'thigh'];
    expect(skinfoldSites('jp7', 'male')).toEqual(seven);
    expect(skinfoldSites('jp7', 'female')).toEqual(seven);
  });
  it('Durnin–Womersley: triceps, biceps, subscapular, suprailiac (as on Omni)', () => {
    expect(skinfoldSites('dw4', 'female')).toEqual(['triceps', 'biceps', 'subscapular', 'suprailiac']);
  });
  it('every site of every method has a label and hint', () => {
    for (const m of SKINFOLD_METHOD_KEYS) for (const sex of ['male', 'female'] as const) for (const s of skinfoldSites(m, sex)) {
      expect(SKINFOLD_SITES[s].label).toBeTruthy();
      expect(SKINFOLD_SITES[s].hint).toBeTruthy();
    }
  });
});

describe('bodyDensity (worked by hand from the published equations)', () => {
  it('JP3 man, 30, sum 60 mm: D = 1.10938 − 0.0008267·60 + 0.0000016·60² − 0.0002574·30 = 1.057816 → 17.9 %', () => {
    const d = bodyDensity('jp3', 'male', 30, 60);
    expect(d).toBeCloseTo(1.057816, 6);
    expect(siriBodyFat(d)).toBeCloseTo(17.95, 2);
  });
  it('JP3 woman, 30, sum 60 mm → D 1.0440221, 24.1 %', () => {
    const d = bodyDensity('jp3', 'female', 30, 60);
    expect(d).toBeCloseTo(1.0440221, 7);
    expect(siriBodyFat(d)).toBeCloseTo(24.13, 2);
  });
  it('JP7 man, 35, sum 100 mm → D 1.0639119, 15.3 %', () => {
    const d = bodyDensity('jp7', 'male', 35, 100);
    expect(d).toBeCloseTo(1.0639119, 7);
    expect(siriBodyFat(d)).toBeCloseTo(15.26, 2);
  });
  it('JP7 woman, 40, sum 120 mm → D 1.0435676, 24.3 %', () => {
    const d = bodyDensity('jp7', 'female', 40, 120);
    expect(d).toBeCloseTo(1.0435676, 7);
    expect(siriBodyFat(d)).toBeCloseTo(24.33, 2);
  });
  it("DW woman, 28 (Omni's FAQ: the 20–29 row, 1.1599 and 0.0717), sum 40 mm → 23.7 %", () => {
    const d = bodyDensity('dw4', 'female', 28, 40);
    expect(d).toBeCloseTo(1.1599 - 0.0717 * Math.log10(40), 10);
    expect(siriBodyFat(d)).toBeCloseTo(23.67, 2);
  });
  it('DW picks the age band: 16 → under 17, 17 and 19 → 17–19, 50 and 80 → 50+', () => {
    const L = Math.log10(50);
    expect(bodyDensity('dw4', 'male', 16, 50)).toBeCloseTo(1.1533 - 0.0643 * L, 10);
    expect(bodyDensity('dw4', 'male', 17, 50)).toBeCloseTo(1.162 - 0.063 * L, 10);
    expect(bodyDensity('dw4', 'male', 19, 50)).toBeCloseTo(1.162 - 0.063 * L, 10);
    expect(bodyDensity('dw4', 'male', 25, 50)).toBeCloseTo(1.1631 - 0.0632 * L, 10);
    expect(bodyDensity('dw4', 'male', 39, 50)).toBeCloseTo(1.1422 - 0.0544 * L, 10);
    expect(bodyDensity('dw4', 'male', 40, 50)).toBeCloseTo(1.162 - 0.07 * L, 10);
    expect(bodyDensity('dw4', 'male', 50, 50)).toBeCloseTo(1.1715 - 0.0779 * L, 10);
    expect(bodyDensity('dw4', 'female', 80, 50)).toBeCloseTo(1.1339 - 0.0645 * L, 10);
  });
  it('more fat (bigger sum) and older age both mean lower density', () => {
    expect(bodyDensity('jp3', 'male', 30, 80)).toBeLessThan(bodyDensity('jp3', 'male', 30, 60));
    expect(bodyDensity('jp3', 'male', 50, 60)).toBeLessThan(bodyDensity('jp3', 'male', 30, 60));
  });
});

describe('bodyFatBand (ACE)', () => {
  it('men', () => {
    expect(bodyFatBand('male', 1.5)).toBe('Below essential fat');
    expect(bodyFatBand('male', 4)).toBe('Essential fat');
    expect(bodyFatBand('male', 6)).toBe('Athletes');
    expect(bodyFatBand('male', 13.96)).toBe('Fitness'); // shown as 14.0
    expect(bodyFatBand('male', 17.9)).toBe('Fitness');
    expect(bodyFatBand('male', 18)).toBe('Average');
    expect(bodyFatBand('male', 25)).toBe('Obese');
  });
  it('women', () => {
    expect(bodyFatBand('female', 9.9)).toBe('Below essential fat');
    expect(bodyFatBand('female', 12)).toBe('Essential fat');
    expect(bodyFatBand('female', 20.9)).toBe('Athletes');
    expect(bodyFatBand('female', 24.1)).toBe('Fitness');
    expect(bodyFatBand('female', 31.9)).toBe('Average');
    expect(bodyFatBand('female', 32)).toBe('Obese');
  });
});

describe('estimateBodyFat', () => {
  const man = { method: 'jp3' as const, sex: 'male' as const, age: 30, skinfoldsMm: { chest: 15, abdomen: 25, thigh: 20 } };
  it('sums the sites, gives %, band, and fat/lean mass with a weight', () => {
    const r = estimateBodyFat({ ...man, weightKg: 80 });
    expect(r?.sumMm).toBe(60);
    expect(r?.bodyFatPct).toBeCloseTo(17.95, 2);
    expect(r?.band).toBe('Fitness');
    expect(r?.fatMassKg).toBeCloseTo(14.36, 2);
    expect(r?.leanMassKg).toBeCloseTo(65.64, 2);
  });
  it('no weight → no masses', () => {
    const r = estimateBodyFat(man);
    expect(r?.fatMassKg).toBeNull();
    expect(r?.leanMassKg).toBeNull();
  });
  it('ignores sites the method does not use, and needs every one it does', () => {
    expect(estimateBodyFat({ ...man, skinfoldsMm: { ...man.skinfoldsMm, triceps: 70 } })?.sumMm).toBe(60);
    expect(estimateBodyFat({ ...man, skinfoldsMm: { chest: 15, abdomen: 25 } })).toBeNull();
  });
  it('rejects out-of-range inputs', () => {
    expect(estimateBodyFat({ ...man, age: 17 })).toBeNull(); // JP from 18
    expect(estimateBodyFat({ ...man, method: 'dw4', skinfoldsMm: { triceps: 10, biceps: 5, subscapular: 12, suprailiac: 10 }, age: 16 })).not.toBeNull();
    expect(estimateBodyFat({ ...man, age: 91 })).toBeNull();
    expect(estimateBodyFat({ ...man, age: Number.NaN })).toBeNull();
    expect(estimateBodyFat({ ...man, skinfoldsMm: { chest: 0, abdomen: 25, thigh: 20 } })).toBeNull();
    expect(estimateBodyFat({ ...man, skinfoldsMm: { chest: 81, abdomen: 25, thigh: 20 } })).toBeNull();
    expect(estimateBodyFat({ ...man, weightKg: 19 })).toBeNull();
    expect(estimateBodyFat({ ...man, weightKg: 401 })).toBeNull();
  });
  it('rejects a result under 1 % (folds too thin for this age)', () => {
    expect(estimateBodyFat({ ...man, age: 18, skinfoldsMm: { chest: 1, abdomen: 1, thigh: 1 } })).toBeNull();
  });
});
