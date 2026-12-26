import { describe, expect, it, vi } from 'vitest';
import { createSaveRunner, type ChainInput } from './meal-plan-save';

const ok = { ok: true as const };
function chain(over: Partial<ChainInput> = {}) {
  const s1 = vi.fn(() => Promise.resolve({ ok: true as const, planId: 'plan-1' }));
  const s2 = vi.fn((...args: [string, string[]]) => { void args; return Promise.resolve(ok); });
  const s3 = vi.fn((...args: [string]) => { void args; return Promise.resolve(ok); });
  const input: ChainInput = { sig: 'a', s1, ids: () => ['c1', 'c2'], s2, s3, ...over };
  return { input, s1, s2, s3 };
}

describe('save chain: S1 saves, S2 assigns, S3 changes her weekly plan', () => {
  it('runs all three once and reports the plan id', async () => {
    const r = createSaveRunner();
    const c = chain();
    expect(await r.run(c.input)).toEqual({ kind: 'ok', planId: 'plan-1' });
    expect(c.s1).toHaveBeenCalledTimes(1);
    expect(c.s2).toHaveBeenCalledWith('plan-1', ['c1', 'c2']);
    expect(c.s3).toHaveBeenCalledWith('plan-1');
  });

  it('a template (nobody to assign) runs S1 only; no S3 when it is off', async () => {
    const r = createSaveRunner();
    const c = chain({ ids: () => [], s3: null });
    expect(await r.run(c.input)).toEqual({ kind: 'ok', planId: 'plan-1' });
    expect(c.s2).not.toHaveBeenCalled();
  });

  it('a name only edit assigns nobody: no ids, no S2', async () => {
    const r = createSaveRunner();
    const c = chain({ ids: () => [], s3: null });
    await r.run(c.input);
    expect(c.s1).toHaveBeenCalledTimes(1);
    expect(c.s2).not.toHaveBeenCalled();
  });

  describe('failure at S1', () => {
    it('a refusal stops everything; the retry runs S1 again', async () => {
      const r = createSaveRunner();
      const c = chain();
      c.s1.mockResolvedValueOnce({ ok: false, code: 'meal_plan_invalid' } as never);
      expect(await r.run(c.input)).toEqual({ kind: 's1', code: 'meal_plan_invalid' });
      expect(c.s2).not.toHaveBeenCalled();
      expect(await r.run(c.input)).toEqual({ kind: 'ok', planId: 'plan-1' });
      expect(c.s1).toHaveBeenCalledTimes(2);
    });
    it('a dropped connection is a failure with no code, not a stuck Saving', async () => {
      const r = createSaveRunner();
      const c = chain();
      c.s1.mockRejectedValueOnce(new Error('network'));
      expect(await r.run(c.input)).toEqual({ kind: 's1', code: null });
      expect(await r.run(c.input)).toMatchObject({ kind: 'ok' });
    });
  });

  describe('failure at S2', () => {
    it('keeps the plan; the retry runs S2 and S3 only, with the same ids', async () => {
      const r = createSaveRunner();
      const c = chain();
      c.s2.mockResolvedValueOnce({ ok: false, code: 'meal_plan_assign_failed' } as never);
      expect(await r.run(c.input)).toEqual({ kind: 's2', planId: 'plan-1', ids: ['c1', 'c2'], code: 'meal_plan_assign_failed' });
      expect(c.s3).not.toHaveBeenCalled();
      expect(await r.run(c.input)).toEqual({ kind: 'ok', planId: 'plan-1' });
      expect(c.s1).toHaveBeenCalledTimes(1);
      expect(c.s2).toHaveBeenCalledTimes(2);
      expect(c.s2).toHaveBeenLastCalledWith('plan-1', ['c1', 'c2']);
      expect(c.s3).toHaveBeenCalledTimes(1);
    });
    it('a thrown S2 is the same failure', async () => {
      const r = createSaveRunner();
      const c = chain();
      c.s2.mockRejectedValueOnce(new Error('network'));
      expect(await r.run(c.input)).toMatchObject({ kind: 's2', code: null });
    });
  });

  describe('failure at S3', () => {
    it('keeps the plan and the assignment; the retry runs S3 only', async () => {
      const r = createSaveRunner();
      const c = chain();
      c.s3.mockResolvedValueOnce({ ok: false, code: 'request_invalid' } as never);
      expect(await r.run(c.input)).toEqual({ kind: 's3', planId: 'plan-1', code: 'request_invalid' });
      expect(await r.run(c.input)).toEqual({ kind: 'ok', planId: 'plan-1' });
      expect(c.s1).toHaveBeenCalledTimes(1);
      expect(c.s2).toHaveBeenCalledTimes(1);
      expect(c.s3).toHaveBeenCalledTimes(2);
    });
  });

  it('after the form changes, a retry starts again from S1', async () => {
    const r = createSaveRunner();
    const c = chain();
    c.s2.mockResolvedValueOnce({ ok: false, code: 'meal_plan_assign_failed' } as never);
    await r.run(c.input);
    await r.run({ ...c.input, sig: 'b' });
    expect(c.s1).toHaveBeenCalledTimes(2);
  });

  it('double click: the second press while one is running does nothing', async () => {
    const r = createSaveRunner();
    let release: () => void = () => {};
    const gate = new Promise<void>((res) => { release = res; });
    const c = chain();
    c.s1.mockImplementationOnce(async () => { await gate; return { ok: true as const, planId: 'plan-1' }; });
    const first = r.run(c.input);
    const second = await r.run(c.input);
    expect(second).toEqual({ kind: 'busy' });
    release();
    expect(await first).toEqual({ kind: 'ok', planId: 'plan-1' });
    expect(c.s1).toHaveBeenCalledTimes(1);
    expect(c.s2).toHaveBeenCalledTimes(1);
  });

  it('the lock is released after a failure', async () => {
    const r = createSaveRunner();
    const c = chain();
    c.s1.mockRejectedValueOnce(new Error('x'));
    await r.run(c.input);
    expect(await r.run(c.input)).toMatchObject({ kind: 'ok' });
  });
});
