import { describe, expect, it, vi } from 'vitest';
import { sampleCoachingPlan } from '@caltracker/shared';
import { PLAN_LIMITS, StalePlanError, centsToInput, dropFrequency, frequenciesOf, isDirty, isStaleRevision, moveItem, normalizePlan, parsePriceToCents, removePackage, savePlan, setPrice, validatePlan } from './edit';

let n = 0;
const doc = () => sampleCoachingPlan('Coach Test', () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`);

describe('moveItem', () => {
  it('moves and clamps', () => {
    expect(moveItem([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4]);
    expect(moveItem([1, 2, 3, 4], 3, 0)).toEqual([4, 1, 2, 3]);
    expect(moveItem([1, 2, 3], 1, 99)).toEqual([1, 3, 2]);
    expect(moveItem([1, 2, 3], 1, 1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 9, 0)).toEqual([1, 2, 3]);
  });
});

describe('prices', () => {
  it('parses dollars to cents', () => {
    expect(parsePriceToCents('60')).toBe(6000);
    expect(parsePriceToCents('$62.5')).toBe(6250);
    expect(parsePriceToCents('0')).toBe(0);
    for (const bad of ['', 'abc', '-5', '1.234', '1,5', '1e3', '9999999']) expect(parsePriceToCents(bad)).toBeNull();
    expect(centsToInput(6000)).toBe('60');
    expect(centsToInput(6250)).toBe('62.50');
  });
  it('sets, replaces and clears one price; drops a frequency', () => {
    const d = doc();
    const p = d.packages[0]!.id;
    const o = d.options[0]!.id;
    const a = setPrice(d, p, o, 2, 7000);
    expect(a.prices.filter((x) => x.package_id === p && x.option_id === o && x.sessions_per_week === 2)).toEqual([{ package_id: p, option_id: o, sessions_per_week: 2, price_cents: 7000 }]);
    expect(setPrice(a, p, o, 2, null).prices.some((x) => x.package_id === p && x.option_id === o && x.sessions_per_week === 2)).toBe(false);
    expect(frequenciesOf(setPrice(d, p, o, 3, 100))).toEqual([1, 2, 3]);
    expect(dropFrequency(setPrice(d, p, o, 3, 100), 3).prices.some((x) => x.sessions_per_week === 3)).toBe(false);
  });
  it('removing a package removes its prices, and the last package stays', () => {
    const d = doc();
    const id = d.packages[0]!.id;
    const r = removePackage(d, id);
    expect(r.packages).toHaveLength(2);
    expect(r.prices.some((x) => x.package_id === id)).toBe(false);
    expect(removePackage({ ...d, packages: [d.packages[0]!] }, id).packages).toHaveLength(1);
  });
});

describe('validatePlan', () => {
  it('accepts the sample', () => expect(validatePlan(doc())).toEqual([]));
  it('flags empty, long and control-character text', () => {
    const d = normalizePlan(doc());
    d.packages[0]!.name = '   ';
    d.packages[1]!.subtitle = 'x'.repeat(PLAN_LIMITS.subtitle + 1);
    d.packages[2]!.features[0]!.title = 'bad‮title';
    d.packages[2]!.features[1]!.description = 'd'.repeat(PLAN_LIMITS.featureDescription + 1);
    const paths = validatePlan(d).map((p) => p.path);
    expect(paths).toEqual(expect.arrayContaining([`pkg:${d.packages[0]!.id}:name`, `pkg:${d.packages[1]!.id}:subtitle`, `feature:${d.packages[2]!.features[0]!.id}:title`, `feature:${d.packages[2]!.features[1]!.id}:description`]));
  });
  it('counts characters, not UTF-16 units, and keeps markup as plain text', () => {
    const d = doc();
    d.packages[0]!.name = '🏋'.repeat(PLAN_LIMITS.packageName);
    d.packages[0]!.subtitle = '<img src=x onerror=alert(1)>';
    expect(validatePlan(d)).toEqual([]);
  });
  it('trims before saving', () => {
    const d = doc();
    d.packages[0]!.name = '  Core  ';
    expect(normalizePlan(d).packages[0]!.name).toBe('Core');
  });
  it('detects unsaved changes', () => {
    const d = doc();
    expect(isDirty(d, structuredClone(d))).toBe(false);
    expect(isDirty(d, { ...d, presentation: { ...d.presentation, accent: 'pine' } })).toBe(true);
  });
});

describe('savePlan', () => {
  const rpc = (result: { data: unknown; error: unknown }) => ({ rpc: vi.fn().mockResolvedValue(result) }) as never;
  it('sends the trimmed doc with the revision and returns the new one', async () => {
    const d = doc();
    d.packages[0]!.name = ' Core ';
    const sb = rpc({ data: 4, error: null });
    const saved = await savePlan(sb, 'ws', 3, d);
    expect((sb as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc).toHaveBeenCalledWith('save_coaching_presentation', expect.objectContaining({ p_workspace: 'ws', p_expected_revision: 3 }));
    expect(saved.revision).toBe(4);
    expect(saved.doc.packages[0]!.name).toBe('Core');
  });
  it('turns 40001 into StalePlanError and passes other errors on', async () => {
    await expect(savePlan(rpc({ data: null, error: { code: '40001', message: 'stale revision' } }), 'ws', 1, doc())).rejects.toBeInstanceOf(StalePlanError);
    await expect(savePlan(rpc({ data: null, error: { code: '42501' } }), 'ws', 1, doc())).rejects.toMatchObject({ code: '42501' });
    expect(isStaleRevision({ code: '40001' })).toBe(true);
    expect(isStaleRevision(new Error('x'))).toBe(false);
  });
});
