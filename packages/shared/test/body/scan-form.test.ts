import { describe, expect, it } from 'vitest';
import { DEFAULT_SCAN_FIELDS, inputsFor, parseScanForm, scanFieldChoice, scanFieldToggles, scanFields, type CustomMetric } from '../../src/body/scan-form';

const waist: CustomMetric = { id: '11111111-1111-1111-1111-111111111111', name: 'Waist', kind: 'number', unit_label: 'in', min: 15, max: 80, decimals: 1, archived_at: null };
const old: CustomMetric = { id: '22222222-2222-2222-2222-222222222222', name: 'Neck', kind: 'number', unit_label: '', min: 5, max: 30, decimals: 1, archived_at: '2026-01-01T00:00:00Z' };

describe('scanFields', () => {
  it('lists only the InBody results-sheet measures, labelled with the viewer units; no custom measures', () => {
    const f = scanFields([waist, old], 'lb');
    expect(f.map((x) => x.label)).toEqual([
      'Weight (lb)', 'Body fat (%)', 'Body fat mass (lb)', 'Skeletal muscle mass (lb)', 'Lean body mass (lb)', 'Total body water (lb)', 'BMI',
      'BMR (kcal)', 'Visceral fat level', 'InBody score',
      'Right arm lean (lb)', 'Left arm lean (lb)', 'Trunk lean (lb)', 'Right leg lean (lb)', 'Left leg lean (lb)',
    ]);
    expect(f.filter((x) => x.label.includes('BMR'))).toHaveLength(1);
  });
  it('marks whole-number fields and groups the segmental lean values', () => {
    const f = scanFields([], 'kg');
    expect(f.filter((x) => x.whole).map((x) => x.key)).toEqual(['visceral_fat', 'inbody_score']);
    expect(f.filter((x) => x.group === 'segmental').map((x) => x.key)).toEqual(['seg_lean_ra_kg', 'seg_lean_la_kg', 'seg_lean_trunk_kg', 'seg_lean_rl_kg', 'seg_lean_ll_kg']);
  });
  it('shows a custom measure (archived or not) only when the scan being edited has a value for it', () => {
    const f = scanFields([waist, old], 'kg', new Set([`custom:${old.id}`]));
    expect(f.at(-1)).toEqual({ key: `custom:${old.id}`, label: 'Neck' });
    expect(f.some((x) => x.key === `custom:${waist.id}`)).toBe(false);
  });
});

describe('parseScanForm', () => {
  const customs = [waist];
  const fields = scanFields(customs, 'lb', new Set([`custom:${waist.id}`]));
  it('converts lb to stored kg and leaves blanks out', () => {
    const r = parseScanForm({ weight_kg: '176.4', body_fat_pct: '18.2', bmi: '' }, fields, customs, 'lb');
    expect(r).toEqual({ ok: true, values: { weight_kg: 80.014, body_fat_pct: 18.2 } });
  });
  it('needs at least one value', () => {
    expect(parseScanForm({ weight_kg: ' ' }, fields, customs, 'lb')).toEqual({ ok: false, errors: {}, form: 'Enter at least one value.' });
  });
  it('reports out-of-range and non-numbers per field, in the coach units', () => {
    const r = parseScanForm({ body_fat_pct: '80', weight_kg: 'abc', [`custom:${waist.id}`]: '5' }, fields, customs, 'lb');
    expect(r).toMatchObject({ ok: false });
    if (r.ok) return;
    expect(r.errors.body_fat_pct).toBe('Body fat (%) must be between 2 and 75.');
    expect(r.errors.weight_kg).toBe('Weight (lb): enter a number.');
    expect(r.errors[`custom:${waist.id}`]).toBe('Waist (in) must be between 15 and 80.');
  });

  it('quotes limits rounded inwards, so the quoted numbers are accepted', () => {
    // Skeletal muscle mass 5–120 kg is 11.02–264.55 lb: quoted as 11.1 and 264.5 (not 11.0 / 264.6, which are refused).
    const r = parseScanForm({ smm_kg: '300' }, fields, customs, 'lb');
    expect(r.ok ? null : r.errors.smm_kg).toBe('Skeletal muscle mass (lb) must be between 11.1 and 264.5.');
    expect(parseScanForm({ smm_kg: '11.1' }, fields, customs, 'lb').ok).toBe(true);
    expect(parseScanForm({ smm_kg: '264.5' }, fields, customs, 'lb').ok).toBe(true);
  });
  it('keeps the stored value of a box left as it was', () => {
    const values = { weight_kg: 80.123 };
    const inputs = inputsFor(values, 'lb');
    const r = parseScanForm(inputs, fields, customs, 'lb', { values, inputs });
    expect(r).toEqual({ ok: true, values: { weight_kg: 80.123 } });
  });
});

describe('parseScanForm: InBody sheet values', () => {
  const fields = scanFields([], 'kg');
  it('visceral fat takes a whole number and says so clearly', () => {
    const bad = parseScanForm({ visceral_fat: 'level 2' }, fields, [], 'kg');
    expect(bad.ok ? null : bad.errors.visceral_fat).toBe('Visceral fat level: enter a whole number from 1 to 20, like 2.');
    expect(parseScanForm({ visceral_fat: '7.5' }, fields, [], 'kg').ok).toBe(false);
    expect(parseScanForm({ visceral_fat: '2' }, fields, [], 'kg')).toEqual({ ok: true, values: { visceral_fat: 2 } });
    expect(parseScanForm({ visceral_fat: '21' }, fields, [], 'kg').ok).toBe(false);
  });
  it('takes the new sheet values in range, segmental lean in the viewer units, and a decimal comma', () => {
    expect(parseScanForm({ inbody_score: '78', bfm_kg: '15,2', tbw_kg: '42', seg_lean_ra_kg: '3.1' }, fields, [], 'kg')).toEqual({
      ok: true, values: { inbody_score: 78, bfm_kg: 15.2, tbw_kg: 42, seg_lean_ra_kg: 3.1 },
    });
    const lb = parseScanForm({ seg_lean_trunk_kg: '55' }, scanFields([], 'lb'), [], 'lb');
    expect(lb.ok && lb.values.seg_lean_trunk_kg).toBeCloseTo(24.948, 3);
    expect(parseScanForm({ ecw_tbw: '0.5' }, fields, [], 'kg')).toMatchObject({ ok: false, form: 'Enter at least one value.' });
    expect(parseScanForm({ inbody_score: '101' }, fields, [], 'kg').ok).toBe(false);
  });
  it('refuses text with a number in it', () => {
    expect(parseScanForm({ weight_kg: '80kg' }, fields, [], 'kg')).toMatchObject({ ok: false, errors: { weight_kg: 'Weight (kg): enter a number.' } });
  });
});

describe('the coach\'s choice of InBody fields', () => {
  it('defaults to the seven the form always had; segmental lean, body fat mass, water, score and segmental lean start off', () => {
    expect(scanFieldChoice(null)).toEqual(['weight_kg', 'body_fat_pct', 'smm_kg', 'lbm_kg', 'bmi', 'bmr_kcal', 'visceral_fat']);
    expect(scanFieldChoice([])).toEqual([...DEFAULT_SCAN_FIELDS]);
    expect(scanFieldChoice(['nonsense'])).toEqual([...DEFAULT_SCAN_FIELDS]);
    const t = scanFieldToggles(null, 'kg');
    expect(t.filter((x) => !x.on).map((x) => x.key)).toEqual(['bfm_kg', 'tbw_kg', 'inbody_score', 'seg_lean_ra_kg', 'seg_lean_la_kg', 'seg_lean_trunk_kg', 'seg_lean_rl_kg', 'seg_lean_ll_kg']);
    expect(t.filter((x) => x.group === 'segmental').map((x) => x.label)).toEqual([
      'Segmental lean: right arm (kg)', 'Segmental lean: left arm (kg)', 'Segmental lean: trunk (kg)', 'Segmental lean: right leg (kg)', 'Segmental lean: left leg (kg)',
    ]);
  });
  it('keeps the sheet order and drops unknown or repeated keys', () => {
    expect(scanFieldChoice(['bmr_kcal', 'weight_kg', 'weight_kg', 'shoe'])).toEqual(['weight_kg', 'bmr_kcal']);
  });
  it('the form shows only the fields that are on, plus any the edited scan already has', () => {
    const on = scanFieldChoice(['weight_kg', 'body_fat_pct']);
    expect(scanFields([], 'kg', new Set(), on).map((f) => f.key)).toEqual(['weight_kg', 'body_fat_pct']);
    expect(scanFields([], 'kg', new Set(['bmr_kcal', 'seg_lean_ra_kg']), on).map((f) => f.key)).toEqual(['weight_kg', 'body_fat_pct', 'bmr_kcal', 'seg_lean_ra_kg']);
  });
});
