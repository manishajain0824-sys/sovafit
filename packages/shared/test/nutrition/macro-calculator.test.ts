import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_LEVELS,
  KCAL_PER_LB,
  MACRO_PRESETS,
  activityFactor,
  adjustPercent,
  calculateMacros,
  calorieAdjustment,
  clientGoalProblems,
  cmToFeetInches,
  feetInchesToCm,
  goalChangeSummary,
  goalRateOptions,
  goalWarnings,
  gramsFromPercents,
  katchMcArdle,
  kcalFromGrams,
  leanMassKg,
  macroRanges,
  mifflinStJeor,
  percentsFromGrams,
  pickBmrMethod,
  recommendedMinimum,
  ratePercentOfWeight,
  roundCalories,
  safeRateLb,
  suggestedRateLb,
  suggestionNotes,
  setMacroGrams,
  setMacroPercent,
  tdee,
  typeIntoGoal,
  typedGoal,
  type GoalField,
  type GoalTyping,
  type MacroCalcInput,
} from '../../src/nutrition/macro-calculator';

const clientA: MacroCalcInput = {
  weightKg: 72.4,
  bodyFatPct: 28.5,
  heightCm: 168,
  age: 34,
  sex: 'female',
  activity: 'moderate',
  direction: 'lose',
  rateLbPerWeek: 1,
  preset: 'balanced',
};

describe('BMR equations', () => {
  it('Mifflin-St Jeor, men: 10·kg + 6.25·cm − 5·age + 5', () => {
    // 10·80 + 6.25·180 − 5·30 + 5 = 800 + 1125 − 150 + 5 = 1780
    expect(mifflinStJeor({ weightKg: 80, heightCm: 180, age: 30, sex: 'male' })).toBe(1780);
  });

  it('Mifflin-St Jeor, women: 10·kg + 6.25·cm − 5·age − 161', () => {
    // 724 + 1050 − 170 − 161 = 1443
    expect(mifflinStJeor({ weightKg: 72.4, heightCm: 168, age: 34, sex: 'female' })).toBe(1443);
  });

  it('Katch-McArdle: 370 + 21.6 · lean mass (kg)', () => {
    expect(katchMcArdle(60)).toBe(1666);
    expect(katchMcArdle(51.766)).toBeCloseTo(1488.15, 2);
  });

  it('lean mass from weight and body fat %', () => {
    expect(leanMassKg(72.4, 28.5)).toBeCloseTo(51.766, 3);
    expect(leanMassKg(100, 0)).toBe(100);
  });

  it('Katch-McArdle when body fat or lean mass is known, else Mifflin-St Jeor', () => {
    expect(pickBmrMethod({ bodyFatPct: 20, leanMassKg: null })).toBe('katch_mcardle');
    expect(pickBmrMethod({ bodyFatPct: null, leanMassKg: 55 })).toBe('katch_mcardle');
    expect(pickBmrMethod({ bodyFatPct: null, leanMassKg: null })).toBe('mifflin_st_jeor');
  });
});

describe('TDEE', () => {
  it('has the five activity levels with their factors', () => {
    expect(ACTIVITY_LEVELS.map((a) => a.factor)).toEqual([1.2, 1.375, 1.55, 1.725, 1.9]);
    expect(activityFactor('sedentary')).toBe(1.2);
    expect(activityFactor('extra')).toBe(1.9);
  });

  it('multiplies BMR by the factor', () => {
    expect(tdee(1500, 'moderate')).toBe(2325);
    expect(tdee(1488, 'light')).toBeCloseTo(2046, 0);
  });
});

describe('goal rate', () => {
  it('3,500 kcal per lb, spread over 7 days', () => {
    expect(KCAL_PER_LB).toBe(3500);
    expect(calorieAdjustment('lose', 1)).toBe(-500);
    expect(calorieAdjustment('lose', 0.5)).toBe(-250);
    expect(calorieAdjustment('gain', 0.5)).toBe(250);
    expect(calorieAdjustment('maintain', 1)).toBe(0);
  });

  it('only takes 0.5 lb steps (a typed 0.7 snaps to 0.5)', () => {
    expect(calorieAdjustment('lose', 0.7)).toBe(-250);
    expect(calorieAdjustment('lose', 0.8)).toBe(-500);
    expect(calorieAdjustment('lose', -1)).toBe(0);
  });

  it('offers 0.5 to 2 lb per week', () => {
    expect(goalRateOptions()).toEqual([0.5, 1, 1.5, 2]);
  });

  it('rounds daily calories to the nearest 50', () => {
    expect(roundCalories(1824)).toBe(1800);
    expect(roundCalories(1825)).toBe(1850);
    expect(roundCalories(2049.9)).toBe(2050);
  });
});

describe('recommended minimum', () => {
  it('is BMR or 1,200 (women) / 1,500 (men), whichever is higher', () => {
    expect(recommendedMinimum(1100, 'female')).toBe(1200);
    expect(recommendedMinimum(1100, 'male')).toBe(1500);
    expect(recommendedMinimum(1650.4, 'female')).toBe(1650);
    expect(recommendedMinimum(1720, 'male')).toBe(1720);
  });
});

describe('goal warnings (never a block)', () => {
  it('warns below the recommended minimum', () => {
    const w = goalWarnings({ calories: 1150, bmr: 1100, sex: 'female', weightKg: 60, direction: 'lose', rateLbPerWeek: 1 });
    expect(w.map((x) => x.code)).toContain('below_minimum');
    expect(w.find((x) => x.code === 'below_minimum')?.text).toMatch(/1,200 kcal/);
  });

  it('warns when losing more than 1% of body weight a week', () => {
    // 45 kg ≈ 99.2 lb, 1% ≈ 0.99 lb: 1 lb is too fast, 0.5 is fine.
    expect(goalWarnings({ calories: 1600, bmr: 1200, sex: 'female', weightKg: 45, direction: 'lose', rateLbPerWeek: 1 }).map((x) => x.code)).toEqual([
      'rate_too_fast',
    ]);
    expect(goalWarnings({ calories: 1600, bmr: 1200, sex: 'female', weightKg: 45, direction: 'lose', rateLbPerWeek: 0.5 })).toEqual([]);
  });

  it('warns when gaining more than 0.5% of body weight a week', () => {
    // 80 kg ≈ 176 lb, 0.5% ≈ 0.88 lb.
    expect(goalWarnings({ calories: 3000, bmr: 1800, sex: 'male', weightKg: 80, direction: 'gain', rateLbPerWeek: 1 }).map((x) => x.code)).toEqual([
      'rate_too_fast',
    ]);
    expect(goalWarnings({ calories: 3000, bmr: 1800, sex: 'male', weightKg: 80, direction: 'gain', rateLbPerWeek: 0.5 })).toEqual([]);
  });

  it('nothing to say when maintaining above the minimum', () => {
    expect(goalWarnings({ calories: 2000, bmr: 1400, sex: 'female', weightKg: 70, direction: 'maintain', rateLbPerWeek: 2 })).toEqual([]);
  });
});

describe('% ↔ grams (4 / 4 / 9 kcal per gram)', () => {
  it('kcal from grams', () => {
    expect(kcalFromGrams({ protein: 130, carbs: 202, fat: 58 })).toBe(130 * 4 + 202 * 4 + 58 * 9);
  });

  it('grams from percents add up to the calories exactly (fat nudged, carbs take the rest)', () => {
    const g = gramsFromPercents(2000, { protein: 30, carbs: 40, fat: 30 });
    expect(g).toEqual({ protein: 150, carbs: 197, fat: 68 });
    expect(kcalFromGrams(g)).toBe(2000);
  });

  it('800 kcal adds up to 800, not 799', () => {
    const g = gramsFromPercents(800, { protein: 30, carbs: 40, fat: 30 });
    expect(g).toEqual({ protein: 60, carbs: 77, fat: 28 });
    expect(kcalFromGrams(g)).toBe(800);
  });

  it('any whole calories, not only multiples of 50', () => {
    for (const kcal of [1201, 1202, 1203, 1999, 2345]) expect(kcalFromGrams(gramsFromPercents(kcal, { protein: 30, carbs: 40, fat: 30 }))).toBe(kcal);
  });

  it('every preset lands within a few kcal of the target, for many targets', () => {
    for (const preset of MACRO_PRESETS.filter((p) => p.percents)) {
      for (let kcal = 1200; kcal <= 4000; kcal += 50) {
        const g = gramsFromPercents(kcal, preset.percents!);
        expect(kcalFromGrams(g)).toBe(kcal);
        expect(Object.values(g).every((v) => Number.isInteger(v) && v >= 0)).toBe(true);
      }
    }
  });

  it('percents from grams always add up to 100', () => {
    const p = percentsFromGrams({ protein: 133, carbs: 211, fat: 61 });
    expect(p.protein + p.carbs + p.fat).toBe(100);
    for (let i = 0; i < 200; i++) {
      const g = { protein: 50 + ((i * 7) % 200), carbs: 20 + ((i * 13) % 300), fat: 10 + ((i * 3) % 90) };
      const q = percentsFromGrams(g);
      expect(q.protein + q.carbs + q.fat).toBe(100);
    }
  });

  it('percents of nothing are 0, 0, 0', () => {
    expect(percentsFromGrams({ protein: 0, carbs: 0, fat: 0 })).toEqual({ protein: 0, carbs: 0, fat: 0 });
  });

  it('presets add up to 100 (Custom has none)', () => {
    expect(MACRO_PRESETS.map((p) => p.key)).toEqual(['balanced', 'low_fat', 'low_carb', 'high_protein', 'custom']);
    for (const p of MACRO_PRESETS) {
      if (p.percents) expect(p.percents.protein + p.percents.carbs + p.percents.fat).toBe(100);
    }
  });
});

describe('linked editing', () => {
  it('a new percent moves the other two in proportion, still adding to 100', () => {
    const p = adjustPercent({ protein: 30, carbs: 40, fat: 30 }, 'protein', 40);
    expect(p.protein).toBe(40);
    expect(p.protein + p.carbs + p.fat).toBe(100);
    // 40 / 30 split of the remaining 60
    expect(p.carbs).toBeCloseTo(34, 0);
    expect(p.fat).toBeCloseTo(26, 0);
  });

  it('clamps a percent to 0–100', () => {
    expect(adjustPercent({ protein: 30, carbs: 40, fat: 30 }, 'fat', 130)).toEqual({ protein: 0, carbs: 0, fat: 100 });
    const p = adjustPercent({ protein: 30, carbs: 40, fat: 30 }, 'fat', -5);
    expect(p.fat).toBe(0);
    expect(p.protein + p.carbs).toBe(100);
  });

  it('splits evenly when the others were both 0', () => {
    expect(adjustPercent({ protein: 100, carbs: 0, fat: 0 }, 'protein', 60)).toEqual({ protein: 60, carbs: 20, fat: 20 });
  });

  it('setMacroPercent keeps the calories and gives grams for the new split', () => {
    const goal = setMacroPercent({ calories: 2000, protein: 150, carbs: 200, fat: 67 }, 'protein', 40);
    expect(goal.calories).toBe(2000);
    expect(goal.protein).toBe(200);
    expect(kcalFromGrams(goal)).toBe(2000);
  });

  it('setMacroGrams changes calories to match the grams', () => {
    const goal = setMacroGrams({ calories: 1850, protein: 130, carbs: 202, fat: 58 }, 'carbs', 235);
    expect(goal).toEqual({ calories: 130 * 4 + 235 * 4 + 58 * 9, protein: 130, carbs: 235, fat: 58 });
  });

  it('setMacroGrams rounds to whole grams and never goes negative', () => {
    expect(setMacroGrams({ calories: 1850, protein: 130, carbs: 202, fat: 58 }, 'fat', -3).fat).toBe(0);
    expect(setMacroGrams({ calories: 1850, protein: 130, carbs: 202, fat: 58 }, 'fat', 60.6).fat).toBe(61);
  });

  // My goals (PR #289) runs every keystroke through typeIntoGoal: each one starts from the goal as it was when typing
  // in that box began, so the small numbers on the way ("2", "20", "200") never change the split the final number gets.
  const baseline = { calories: 1850, protein: 130, carbs: 202, fat: 58 };
  const typeAll = (field: GoalField, keys: number[], start: GoalTyping = { goal: baseline, typing: null }) =>
    keys.reduce((s, n) => typeIntoGoal(s, field, n), start);

  it('typing calories 2 → 20 → 200 → 2000 gives the same goal as a direct 2000, with the split kept', () => {
    const { goal } = typeAll('calories', [2, 20, 200, 2000]);
    expect(goal).toEqual(typedGoal(baseline, 'calories', 2000));
    // Whole grams at the new calories: each percent within 1 of the baseline's.
    const [now, was] = [percentsFromGrams(goal), percentsFromGrams(baseline)];
    for (const k of ['protein', 'carbs', 'fat'] as const) expect(Math.abs(now[k] - was[k])).toBeLessThanOrEqual(1);
  });

  it('typing back to the baseline calories (2000 → 20 → 200 → 1850) gives the baseline grams', () => {
    expect(typeAll('calories', [2000, 20, 200, 1850]).goal).toEqual(baseline);
  });

  it('typing a macro percent 2 → 26 gives the same goal as a direct 26', () => {
    const { goal } = typeAll('protein-pct', [2, 26]);
    expect(goal).toEqual(typedGoal(baseline, 'protein-pct', 26));
    expect(goal.calories).toBe(1850);
    expect(percentsFromGrams(goal).protein).toBe(26);
  });

  it('typing macro grams 2 → 24 → 240 gives the same goal as a direct 240', () => {
    expect(typeAll('carbs-g', [2, 24, 240]).goal).toEqual(typedGoal(baseline, 'carbs-g', 240));
  });

  it('a new box starts from the current goal, keeping the earlier box’s change', () => {
    const afterCalories = typeAll('calories', [2, 20, 200, 2000]);
    const { goal, typing } = typeAll('protein-pct', [2, 26], afterCalories);
    expect(typing?.from).toEqual(afterCalories.goal);
    expect(goal).toEqual(typedGoal(afterCalories.goal, 'protein-pct', 26));
    expect(goal.calories).toBe(2000);
  });

  it('applying each keystroke to the last rounded result would break the split (why the baseline is kept)', () => {
    let goal = baseline;
    for (const typed of [2, 20, 200, 2000]) goal = typedGoal(goal, 'calories', typed);
    expect(percentsFromGrams(goal)).not.toEqual(percentsFromGrams(baseline));
  });
});

describe('calculateMacros', () => {
  it('Client A (mockup): Katch-McArdle, moderate, lose 1 lb a week', () => {
    const r = calculateMacros(clientA)!;
    expect(r.method).toBe('katch_mcardle');
    expect(r.leanMassKg).toBeCloseTo(51.8, 1);
    expect(r.bmr).toBe(1488);
    expect(r.bmrMifflin).toBe(1443);
    expect(r.tdee).toBe(2306);
    expect(r.adjustment).toBe(-500);
    expect(r.calories).toBe(1800);
    expect(r.minimum).toBe(1488);
    expect(r.percents).toEqual({ protein: 30, carbs: 40, fat: 30 });
    expect(kcalFromGrams(r.grams)).toBe(r.calories);
    expect(r.warnings).toEqual([]);
  });

  it('Mifflin-St Jeor without body fat', () => {
    const r = calculateMacros({ ...clientA, bodyFatPct: null })!;
    expect(r.method).toBe('mifflin_st_jeor');
    expect(r.leanMassKg).toBeNull();
    expect(r.bmr).toBe(1443);
    expect(r.bmrMifflin).toBe(1443);
  });

  it('Katch-McArdle from a typed lean mass even without body fat', () => {
    const r = calculateMacros({ ...clientA, bodyFatPct: null, leanMassKg: 60 })!;
    expect(r.method).toBe('katch_mcardle');
    expect(r.bmr).toBe(1666);
  });

  it('Mifflin can be missing for comparison when height or age is unknown', () => {
    const r = calculateMacros({ ...clientA, heightCm: null })!;
    expect(r.method).toBe('katch_mcardle');
    expect(r.bmrMifflin).toBeNull();
  });

  it('null for a weight that is not a positive number (NaN, Infinity, 0, negative)', () => {
    for (const weightKg of [Number.NaN, Number.POSITIVE_INFINITY, 0, -10]) {
      expect(calculateMacros({ ...clientA, weightKg })).toBeNull();
      expect(calculateMacros({ ...clientA, bodyFatPct: null, weightKg })).toBeNull();
    }
  });

  it('null when the BMR is not finite (NaN body fat, lean mass, height or age)', () => {
    expect(calculateMacros({ ...clientA, bodyFatPct: Number.NaN })).toBeNull();
    expect(calculateMacros({ ...clientA, bodyFatPct: null, leanMassKg: Number.NaN })).toBeNull();
    expect(calculateMacros({ ...clientA, bodyFatPct: null, heightCm: Number.NaN })).toBeNull();
    expect(calculateMacros({ ...clientA, bodyFatPct: null, age: Number.POSITIVE_INFINITY })).toBeNull();
  });

  it('null when there is not enough to work with', () => {
    expect(calculateMacros({ ...clientA, bodyFatPct: null, heightCm: null })).toBeNull();
    expect(calculateMacros({ ...clientA, bodyFatPct: null, age: null })).toBeNull();
  });

  it('never suggests below the recommended minimum (audit-04 F5): raised and noted, no below_minimum warning', () => {
    const r = calculateMacros({ ...clientA, activity: 'sedentary', rateLbPerWeek: 2 })!;
    expect(r.calories).toBeGreaterThanOrEqual(r.minimum);
    expect(r.calories).toBe(1500); // minimum 1,488 (BMR), rounded up to the next 50
    expect(r.warnings.map((w) => w.code)).not.toContain('below_minimum');
    expect(r.notes.map((n) => n.code)).toContain('raised_to_minimum');
    expect(kcalFromGrams(r.grams)).toBe(r.calories);
  });

  it('Custom keeps the given percents', () => {
    const r = calculateMacros({ ...clientA, preset: 'custom', customPercents: { protein: 35, carbs: 35, fat: 30 } })!;
    expect(r.percents).toEqual({ protein: 35, carbs: 35, fat: 30 });
  });

  it('a gain adds calories', () => {
    const r = calculateMacros({ ...clientA, direction: 'gain', rateLbPerWeek: 0.5 })!;
    expect(r.adjustment).toBe(250);
    expect(r.calories).toBe(roundCalories(2306 + 250));
  });
});

describe('macro ranges', () => {
  it('protein 1.6–2.2 g/kg, carbs 40–55%, fat 20–35%', () => {
    const r = macroRanges(1800, 72.4);
    expect(r.protein).toEqual({ min: 116, max: 159 });
    expect(r.carbs).toEqual({ min: 180, max: 248 });
    expect(r.fat).toEqual({ min: 40, max: 70 });
  });
});

describe('client goal edits', () => {
  it('may not go below the coach’s floor', () => {
    expect(clientGoalProblems({ calories: 1400, protein: 100, carbs: 150, fat: 50 }, 1500)).toEqual([
      'Lowest allowed: 1,500 kcal (set by your coach).',
    ]);
    expect(clientGoalProblems({ calories: 1500, protein: 100, carbs: 150, fat: 50 }, 1500)).toEqual([]);
    expect(clientGoalProblems({ calories: 1100, protein: 100, carbs: 150, fat: 50 }, null)).toEqual([]);
  });

  it('refuses out-of-range numbers', () => {
    expect(clientGoalProblems({ calories: 20000, protein: 100, carbs: 150, fat: 50 }, null)).toHaveLength(1);
    expect(clientGoalProblems({ calories: 2000, protein: 1001, carbs: 150, fat: 50 }, null)).toHaveLength(1);
  });
});

describe('goalChangeSummary', () => {
  it('lists what changed, old → new', () => {
    expect(
      goalChangeSummary({ calories: 1850, protein: 130, carbs: 202, fat: 58 }, { calories: 2000, protein: 130, carbs: 235, fat: 60 }),
    ).toEqual(['Calories 1,850 → 2,000 kcal', 'Carbs 202 → 235 g', 'Fat 58 → 60 g']);
  });

  it('says when there was nothing before', () => {
    expect(goalChangeSummary(null, { calories: 2000, protein: 150, carbs: 200, fat: 67 })).toEqual([
      'Calories 2,000 kcal',
      'Protein 150 g',
      'Carbs 200 g',
      'Fat 67 g',
    ]);
  });

  it('empty when nothing changed', () => {
    const g = { calories: 2000, protein: 150, carbs: 200, fat: 67 };
    expect(goalChangeSummary(g, g)).toEqual([]);
  });
});

describe('feet and inches', () => {
  it('converts both ways, stored in cm', () => {
    expect(feetInchesToCm(5, 6)).toBe(167.6);
    expect(cmToFeetInches(167.6)).toEqual({ ft: 5, inch: 6 });
    expect(cmToFeetInches(180)).toEqual({ ft: 5, inch: 10.9 });
  });

  it('never shows 12 inches', () => {
    expect(cmToFeetInches(182.8)).toEqual({ ft: 6, inch: 0 });
  });
});

describe('safe rate for this client', () => {
  it('1% of body weight a week to lose, 0.5% to gain, in lb', () => {
    // 72.4 kg = 159.6 lb
    expect(safeRateLb(72.4, 'lose')).toBe(1.6);
    expect(safeRateLb(72.4, 'gain')).toBe(0.8);
    expect(safeRateLb(72.4, 'maintain')).toBe(0);
  });

  it('a rate as % of body weight a week', () => {
    expect(ratePercentOfWeight(72.4, 1)).toBe(0.63);
    expect(ratePercentOfWeight(72.4, 0)).toBe(0);
  });
});

const smallWoman: MacroCalcInput = {
  weightKg: 45,
  bodyFatPct: null,
  heightCm: 150,
  age: 60,
  sex: 'female',
  activity: 'sedentary',
  direction: 'lose',
  rateLbPerWeek: 2,
  preset: 'balanced',
};

describe('suggestion floor and pace cap (audit-04 F5)', () => {
  it('45 kg woman, 150 cm, 60 y, sedentary, lose 2 lb a week: 1,200 kcal, not 100', () => {
    const r = calculateMacros(smallWoman)!;
    expect(r.bmr).toBe(927);
    expect(r.tdee).toBe(1112);
    expect(r.minimum).toBe(1200);
    expect(r.calories).toBe(1200);
    expect(r.rateLbPerWeek).toBe(0.5); // 1% of 99.2 lb is 0.99 lb, so the 0.5 lb step
    expect(r.adjustment).toBe(-250);
    expect(r.warnings).toEqual([]);
    expect(r.notes.map((n) => n.code)).toEqual(['rate_capped', 'raised_to_minimum']);
    expect(r.grams).toEqual({ protein: 90, carbs: 120, fat: 40 });
    expect(kcalFromGrams(r.grams)).toBe(1200);
  });

  it('a man never gets below 1,500 kcal', () => {
    const r = calculateMacros({ ...smallWoman, sex: 'male' })!;
    expect(r.minimum).toBe(1500);
    expect(r.calories).toBe(1500);
  });

  it('BMR is the minimum when it is higher than the sex floor', () => {
    const big = { ...smallWoman, weightKg: 120, heightCm: 190, age: 30, sex: 'male' as const };
    const r = calculateMacros(big)!;
    expect(r.minimum).toBe(r.bmr);
    expect(r.calories).toBeGreaterThanOrEqual(r.bmr);
  });

  it('the loss pace is capped at the 0.5 lb step at or under 1% of body weight', () => {
    expect(suggestedRateLb(45, 'lose', 2)).toBe(0.5);
    expect(suggestedRateLb(72.4, 'lose', 2)).toBe(1.5); // 1% = 1.6 lb
    expect(suggestedRateLb(100, 'lose', 2)).toBe(2); // 1% = 2.2 lb
    expect(suggestedRateLb(25, 'lose', 2)).toBe(0.5); // lightest allowed weight: 1% = 0.55 lb
    expect(suggestedRateLb(72.4, 'lose', 1)).toBe(1); // under the cap: unchanged
    expect(suggestedRateLb(45, 'gain', 2)).toBe(2); // gain is only warned about, not capped
    expect(suggestedRateLb(45, 'maintain', 2)).toBe(0);
  });

  it('no notes when the pick is within pace and above the minimum (Client A)', () => {
    const r = calculateMacros(clientA)!;
    expect(r.rateLbPerWeek).toBe(1);
    expect(r.notes).toEqual([]);
  });

  it('maintaining under the minimum is raised too', () => {
    const r = calculateMacros({ ...smallWoman, direction: 'maintain' })!;
    expect(r.calories).toBe(1200);
    expect(r.notes.map((n) => n.code)).toEqual(['raised_to_minimum']);
  });

  it('a coach can still type a lower number by hand: a warning, never a block', () => {
    const r = calculateMacros(smallWoman)!;
    const w = goalWarnings({ calories: 1000, bmr: r.bmr, sex: 'female', weightKg: 45, direction: 'lose', rateLbPerWeek: r.rateLbPerWeek });
    expect(w.map((x) => x.code)).toEqual(['below_minimum']);
  });

  it('note wording: neutral, coach can type by hand, client is pointed to the coach, never safe/unsafe', () => {
    const r = calculateMacros(smallWoman)!;
    const coach = suggestionNotes(r.notes, 'coach');
    const client = suggestionNotes(r.notes, 'client');
    expect(coach).toHaveLength(2);
    expect(coach.join(' ')).toContain('1,200 kcal');
    expect(coach.join(' ')).toContain('0.5 lb');
    expect(coach.every((t) => /by hand/.test(t))).toBe(true);
    expect(client.every((t) => /talk to your coach/i.test(t))).toBe(true);
    for (const t of [...coach, ...client]) {
      expect(t).not.toMatch(/\b(un)?safe\b|dangerous|too low|must|should/i);
    }
  });
});
