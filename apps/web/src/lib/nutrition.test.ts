import { describe, expect, it } from 'vitest';
import { heightFromBmi } from './nutrition';

describe('heightFromBmi', () => {
  it('works height out from InBody’s BMI and weight (BMI = kg / m²)', () => {
    // 72.4 kg at BMI 25.65 → 1.68 m
    expect(heightFromBmi(72.4, 25.65)).toBe(168);
  });

  it('is null without both, or with a zero BMI', () => {
    expect(heightFromBmi(null, 25)).toBeNull();
    expect(heightFromBmi(70, null)).toBeNull();
    expect(heightFromBmi(70, 0)).toBeNull();
  });
});
