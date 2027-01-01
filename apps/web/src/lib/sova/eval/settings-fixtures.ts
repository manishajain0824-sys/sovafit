import type { SettingsFacts } from '@caltracker/shared';
import { readSettings, type SettingsReads, type SettingsStep, type SettingsWish } from '../settings';
import type { SovaClient } from '../tools';
import { JORDAN, JORDAN_E, TODAY } from './fixtures';

// Made-up calories and plans for the settings skill's tests and its scored set. No real person or data.

/** Jordan as drawn: 2,000 kcal, a week plan, and a meal plan that averages 2,200. */
export const settingsFacts = (more: Partial<SettingsFacts> = {}): SettingsFacts => ({
  today: TODAY,
  target: { calories: 2000, protein: 150, carbs: 200, fat: 67 },
  minCalories: 1200,
  plans: [{ effectiveFrom: '2026-12-07', plan: { pattern: 'zigzag', highDays: [6], extra: { protein: 0, carbs: 30, fat: 0 } } }],
  temps: [],
  trainingDays: [],
  meal: { name: 'Lean and steady', average: 2200 },
  mark: 'mark-1',
  ...more,
});
/** 2,200 kcal every day, and no meal plan. */
export const EVEN = settingsFacts({ target: { calories: 2200, protein: 150, carbs: 250, fat: 67 }, plans: [], meal: null });

export const fakeSettingsReads = (facts: SettingsFacts = settingsFacts(), more: Partial<SettingsReads> = {}): SettingsReads => ({
  facts: () => Promise.resolve(facts),
  lastTrained: () => Promise.resolve(new Map([[JORDAN.id, 1], [JORDAN_E.id, 12]])),
  ...more,
});
/** The step Sova would end on for this change. */
export const settingsStep = (ask: SettingsWish, facts: SettingsFacts = settingsFacts(), client: SovaClient = JORDAN): Promise<SettingsStep> => readSettings(fakeSettingsReads(facts), client, ask);
