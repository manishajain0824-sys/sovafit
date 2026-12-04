/**
 * Skinfold (caliper) body fat: body density from the sum of skinfolds, then body fat % with the Siri equation.
 * Pure math, no storage. Every equation names its source; unit tests check each against worked numbers.
 *
 * - Jackson & Pollock 3-site and 7-site (men: Jackson AS, Pollock ML. Br J Nutr 1978;40:497-504; women: Jackson AS,
 *   Pollock ML, Ward A. Med Sci Sports Exerc 1980;12:175-181). Quadratic in the sum, plus age.
 * - Durnin & Womersley 4-site (Br J Nutr 1974;32:77-97): log10 of the sum, by sex and age band. The coefficients are
 *   the ones Omni Calculator's skinfold body fat calculator uses (omnicalculator.com/health/skinfold-body-fat).
 * - Siri WE (1961): body fat % = 495 / density − 450 (the same step Omni uses).
 * - Category bands: American Council on Exercise (ACE) body fat chart.
 */

export type Sex = 'male' | 'female';

export const SKINFOLD_SITES = {
  chest: { label: 'Chest', hint: 'Diagonal fold halfway between the armpit crease and the nipple (women: one third of the way).' },
  abdomen: { label: 'Abdomen', hint: 'Vertical fold 2 cm to the right of the belly button.' },
  thigh: { label: 'Thigh', hint: 'Vertical fold on the front of the thigh, halfway between hip crease and kneecap.' },
  triceps: { label: 'Triceps', hint: 'Vertical fold on the back of the upper arm, halfway between shoulder and elbow.' },
  biceps: { label: 'Biceps', hint: 'Vertical fold on the front of the upper arm, over the biceps, halfway down.' },
  subscapular: { label: 'Subscapular', hint: 'Diagonal fold (45°) just below the lower tip of the shoulder blade.' },
  suprailiac: { label: 'Suprailiac', hint: 'Diagonal fold just above the top of the hip bone, in line with the front of the armpit.' },
  midaxillary: { label: 'Midaxillary', hint: 'Vertical fold on the side of the body, level with the bottom of the breastbone.' },
} as const satisfies Record<string, { label: string; hint: string }>;

export type SkinfoldSite = keyof typeof SKINFOLD_SITES;

export const SKINFOLD_METHODS = {
  jp3: {
    name: 'Jackson–Pollock 3-site',
    source: 'Jackson & Pollock (1978, men); Jackson, Pollock & Ward (1980, women); Siri (1961)',
    minAge: 18,
  },
  jp7: {
    name: 'Jackson–Pollock 7-site',
    source: 'Jackson & Pollock (1978, men); Jackson, Pollock & Ward (1980, women); Siri (1961)',
    minAge: 18,
  },
  dw4: {
    name: 'Durnin–Womersley 4-site',
    source: 'Durnin & Womersley (1974); Siri (1961)',
    minAge: 16,
  },
} as const;

export type SkinfoldMethod = keyof typeof SKINFOLD_METHODS;
export const SKINFOLD_METHOD_KEYS = Object.keys(SKINFOLD_METHODS) as SkinfoldMethod[];

const JP7_SITES: readonly SkinfoldSite[] = ['chest', 'midaxillary', 'triceps', 'subscapular', 'abdomen', 'suprailiac', 'thigh'];

/** The sites a method measures, in the order to take them. */
export function skinfoldSites(method: SkinfoldMethod, sex: Sex): readonly SkinfoldSite[] {
  if (method === 'jp3') return sex === 'male' ? ['chest', 'abdomen', 'thigh'] : ['triceps', 'suprailiac', 'thigh'];
  if (method === 'jp7') return JP7_SITES;
  return ['triceps', 'biceps', 'subscapular', 'suprailiac'];
}

/** Durnin & Womersley (1974): D = c − m · log10(sum of 4), by sex and age band. */
const DW_BANDS: Record<Sex, readonly { below: number; c: number; m: number }[]> = {
  male: [
    { below: 17, c: 1.1533, m: 0.0643 },
    { below: 20, c: 1.162, m: 0.063 },
    { below: 30, c: 1.1631, m: 0.0632 },
    { below: 40, c: 1.1422, m: 0.0544 },
    { below: 50, c: 1.162, m: 0.07 },
    { below: Infinity, c: 1.1715, m: 0.0779 },
  ],
  female: [
    { below: 17, c: 1.1369, m: 0.0598 },
    { below: 20, c: 1.1549, m: 0.0678 },
    { below: 30, c: 1.1599, m: 0.0717 },
    { below: 40, c: 1.1423, m: 0.0632 },
    { below: 50, c: 1.1333, m: 0.0612 },
    { below: Infinity, c: 1.1339, m: 0.0645 },
  ],
};

/** Body density (g/cm³) from the sum of a method's skinfolds (mm) and age (years). */
export function bodyDensity(method: SkinfoldMethod, sex: Sex, age: number, sumMm: number): number {
  const s = sumMm;
  if (method === 'jp3') {
    return sex === 'male'
      ? 1.10938 - 0.0008267 * s + 0.0000016 * s * s - 0.0002574 * age
      : 1.0994921 - 0.0009929 * s + 0.0000023 * s * s - 0.0001392 * age;
  }
  if (method === 'jp7') {
    return sex === 'male'
      ? 1.112 - 0.00043499 * s + 0.00000055 * s * s - 0.00028826 * age
      : 1.097 - 0.00046971 * s + 0.00000056 * s * s - 0.00012828 * age;
  }
  const band = DW_BANDS[sex].find((b) => age < b.below) ?? DW_BANDS[sex][DW_BANDS[sex].length - 1]!;
  return band.c - band.m * Math.log10(s);
}

/** Siri (1961): body fat % from body density. */
export const siriBodyFat = (density: number): number => 495 / density - 450;

/** ACE body fat chart: the lowest % of each band, by sex. Under the first band reads "Below essential fat". */
export const BODY_FAT_BANDS: Record<Sex, readonly { from: number; label: string }[]> = {
  female: [
    { from: 10, label: 'Essential fat' },
    { from: 14, label: 'Athletes' },
    { from: 21, label: 'Fitness' },
    { from: 25, label: 'Average' },
    { from: 32, label: 'Obese' },
  ],
  male: [
    { from: 2, label: 'Essential fat' },
    { from: 6, label: 'Athletes' },
    { from: 14, label: 'Fitness' },
    { from: 18, label: 'Average' },
    { from: 25, label: 'Obese' },
  ],
};
export const BODY_FAT_BANDS_SOURCE = 'American Council on Exercise (ACE) body fat chart';

/** The ACE band for a body fat % (compared at the 1 decimal shown). */
export function bodyFatBand(sex: Sex, pct: number): string {
  const shown = Math.round(pct * 10) / 10;
  let label = 'Below essential fat';
  for (const b of BODY_FAT_BANDS[sex]) if (shown >= b.from) label = b.label;
  return label;
}

/** Allowed input ranges (inclusive). */
export const BODY_FAT_LIMITS = {
  age: { max: 90 },
  skinfoldMm: { min: 1, max: 80 },
  weightKg: { min: 20, max: 400 },
} as const;

export type BodyFatInput = {
  method: SkinfoldMethod;
  sex: Sex;
  age: number;
  /** Millimetres; only the method's sites are read. */
  skinfoldsMm: Partial<Record<SkinfoldSite, number>>;
  /** Optional, for fat and lean mass. */
  weightKg?: number | undefined;
};

export type BodyFatResult = {
  sumMm: number;
  density: number;
  bodyFatPct: number;
  band: string;
  fatMassKg: number | null;
  leanMassKg: number | null;
};

/**
 * Body fat from skinfolds. null when an input is missing or out of range (check with the form's own validation first),
 * or when the result is outside 1–75 % (measurements that can't be right).
 */
export function estimateBodyFat(input: BodyFatInput): BodyFatResult | null {
  const { method, sex, age, skinfoldsMm, weightKg } = input;
  if (!Number.isFinite(age) || age < SKINFOLD_METHODS[method].minAge || age > BODY_FAT_LIMITS.age.max) return null;
  let sumMm = 0;
  for (const site of skinfoldSites(method, sex)) {
    const v = skinfoldsMm[site];
    if (v === undefined || !Number.isFinite(v) || v < BODY_FAT_LIMITS.skinfoldMm.min || v > BODY_FAT_LIMITS.skinfoldMm.max) return null;
    sumMm += v;
  }
  if (weightKg !== undefined && (!Number.isFinite(weightKg) || weightKg < BODY_FAT_LIMITS.weightKg.min || weightKg > BODY_FAT_LIMITS.weightKg.max)) {
    return null;
  }
  const density = bodyDensity(method, sex, age, sumMm);
  const bodyFatPct = siriBodyFat(density);
  if (!Number.isFinite(bodyFatPct) || bodyFatPct < 1 || bodyFatPct > 75) return null;
  const fatMassKg = weightKg === undefined ? null : (weightKg * bodyFatPct) / 100;
  return {
    sumMm,
    density,
    bodyFatPct,
    band: bodyFatBand(sex, bodyFatPct),
    fatMassKg,
    leanMassKg: fatMassKg === null || weightKg === undefined ? null : weightKg - fatMassKg,
  };
}
