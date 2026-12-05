import { describe, expect, it } from 'vitest';
import { hasUnsaved, inBodyScanStep, markSaved, savedLine, selectMetric, shownConfirmation, shownValue, startDrafts, typeValue } from './log-metric-drafts';

/** Metric keys as plain strings, so a test can switch between any of them. */
const start = (key: string, value?: string) => startDrafts<string>(key, value);

describe('log metric drafts', () => {
  it('starts empty on the chosen metric', () => {
    const d = start('smm_kg');
    expect(d.key).toBe('smm_kg');
    expect(shownValue(d)).toBe('');
    expect(hasUnsaved(d)).toBe(false);
  });

  it('starts with the entry value when changing an entry', () => {
    expect(shownValue(start('weight_kg', '80.5'))).toBe('80.5');
  });

  it('never carries a typed value to another metric (head coach, 5 Dec 2026)', () => {
    let d = typeValue(start('smm_kg'), '70.3');
    d = selectMetric(d, 'vo2_max');
    expect(shownValue(d)).toBe('');
  });

  it('brings a metric its own value back on switching back', () => {
    let d = typeValue(start('smm_kg'), '70.3');
    d = selectMetric(d, 'vo2_max');
    d = typeValue(d, '50.4');
    d = selectMetric(d, 'smm_kg');
    expect(shownValue(d)).toBe('70.3');
    d = selectMetric(d, 'vo2_max');
    expect(shownValue(d)).toBe('50.4');
  });

  it('typing changes only the selected metric', () => {
    let d = typeValue(start('weight_kg'), '80');
    d = typeValue(selectMetric(d, 'waist_cm'), '90');
    expect(d.values).toEqual({ weight_kg: '80', waist_cm: '90' });
  });

  it('selecting the same chip keeps the state', () => {
    const d = typeValue(start('weight_kg'), '80');
    expect(selectMetric(d, 'weight_kg')).toBe(d);
  });

  it('a save clears that metric only, checks its chip and shows the confirmation', () => {
    let d = typeValue(start('smm_kg'), '70.3');
    d = typeValue(selectMetric(d, 'vo2_max'), '50.4');
    d = selectMetric(d, 'smm_kg');
    d = markSaved(d, 'smm_kg', 'Saved muscle mass 70.3 lb');
    expect(shownValue(d)).toBe('');
    expect(d.saved).toEqual(['smm_kg']);
    expect(shownConfirmation(d)).toBe('Saved muscle mass 70.3 lb');
    expect(d.values).toEqual({ vo2_max: '50.4' });
    expect(hasUnsaved(d)).toBe(true);
    d = markSaved(selectMetric(d, 'vo2_max'), 'vo2_max', 'Saved VO2 max 50.4 mL/kg/min');
    expect(d.saved).toEqual(['smm_kg', 'vo2_max']);
    expect(hasUnsaved(d)).toBe(false);
  });

  it('keeps what was typed while the save was on its way (PR #211 review)', () => {
    let d = typeValue(start('smm_kg'), '70.35');
    d = markSaved(d, 'smm_kg', 'Saved muscle mass 70.3 lb', '70.3');
    expect(shownValue(d)).toBe('70.35');
    expect(d.saved).toEqual(['smm_kg']);
    expect(shownConfirmation(d)).toBeNull();
    d = markSaved(typeValue(d, '70.4'), 'smm_kg', 'Saved muscle mass 70.4 lb', '70.4');
    expect(shownValue(d)).toBe('');
  });

  it('a metric saved twice is listed once', () => {
    let d = markSaved(start('weight_kg'), 'weight_kg', 'Saved weight 80 kg');
    d = markSaved(d, 'weight_kg', 'Saved weight 81 kg');
    expect(d.saved).toEqual(['weight_kg']);
    expect(shownConfirmation(d)).toBe('Saved weight 81 kg');
  });

  it('shows the saved line only on the saved metric, while its field is empty', () => {
    let d = markSaved(typeValue(start('smm_kg'), '70.3'), 'smm_kg', 'Saved muscle mass 70.3 lb');
    expect(shownConfirmation(d)).toBe('Saved muscle mass 70.3 lb');
    d = selectMetric(d, 'vo2_max');
    expect(shownConfirmation(d)).toBeNull();
    d = selectMetric(d, 'smm_kg');
    expect(shownConfirmation(d)).toBe('Saved muscle mass 70.3 lb');
    d = typeValue(d, '7');
    expect(shownConfirmation(d)).toBeNull();
    expect(shownConfirmation(start('smm_kg'))).toBeNull();
  });

  it('whitespace only is not unsaved work', () => {
    expect(hasUnsaved(typeValue(start('weight_kg'), '  '))).toBe(false);
  });

  it('writes the saved line with the unit', () => {
    expect(savedLine('muscle mass', 70.3, 'lb')).toBe('Saved muscle mass 70.3 lb');
    expect(savedLine('VO2 max', 50.4, 'mL/kg/min')).toBe('Saved VO2 max 50.4 mL/kg/min');
    expect(savedLine('weight', 70.30000000001, 'kg')).toBe('Saved weight 70.3 kg');
    expect(savedLine('steps', 9000, '')).toBe('Saved steps 9000');
  });
});

describe('InBody scan › from Log a metric', () => {
  it('asks first when a typed value is not saved yet, else opens straight away', () => {
    const typed = typeValue(startDrafts('weight_kg'), '80.5');
    expect(inBodyScanStep(hasUnsaved(typed))).toBe('ask');
    expect(inBodyScanStep(hasUnsaved(startDrafts('weight_kg')))).toBe('go');
    const saved = markSaved(typed, 'weight_kg', 'Saved weight 80.5 kg');
    expect(inBodyScanStep(hasUnsaved(saved))).toBe('go');
  });
});
