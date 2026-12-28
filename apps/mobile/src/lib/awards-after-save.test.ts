import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AwardResult } from '@caltracker/shared';

// The wiring of the award ask that follows a finished workout's upload (owner decision, 27 Dec 2026). The rules are
// tested in awards-logic.test.ts; this proves awards.ts uses the app's one queue, its one send function and the
// sign-in check, and that Today's own ask joins a request already on its way.
const h = vi.hoisted(() => {
  const map = new Map<string, string>();
  return { map, invoke: vi.fn(), signedInAs: vi.fn<(userId: string) => boolean>(() => true) };
});
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (k: string) => Promise.resolve(h.map.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void h.map.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void h.map.delete(k)),
  },
}));
vi.mock('./supabase', () => ({ supabase: { functions: { invoke: h.invoke } } }));
vi.mock('./me', () => ({ isSignedInAs: h.signedInAs }));

import { askAwardAfterSave, collectPending, pendingQueue } from './awards';

const award: AwardResult = { ladder: null, drop: 'axolotl', rare: [], landmarks: [], milestone: null, prs: [] };
const entry = (logId: string, result: AwardResult | null = null) => ({ logId, at: new Date().toISOString(), volumeKg: 100, result });
const saved = { applied: true, revision: 4, status: 'completed' as const };
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};

describe('askAwardAfterSave', () => {
  beforeEach(() => {
    h.map.clear();
    h.invoke.mockReset();
    h.signedInAs.mockReset();
    h.signedInAs.mockReturnValue(true);
  });

  it('hands the save answer on unchanged and asks award-workout once for the queued workout', async () => {
    h.invoke.mockResolvedValue({ data: award, error: null });
    await pendingQueue('u1').add(entry('a'));
    expect(askAwardAfterSave('u1', 'a', saved)).toBe(saved);
    await settle();
    expect(h.invoke).toHaveBeenCalledTimes(1);
    expect(h.invoke).toHaveBeenCalledWith('award-workout', { body: { logId: 'a' } });
    expect((await pendingQueue('u1').list())[0].result).toEqual(award);
    expect(h.signedInAs).toHaveBeenCalledWith('u1');
  });

  it('asks nothing for a save that is not a finished workout, or one with nothing queued', async () => {
    await pendingQueue('u1').add(entry('a'));
    askAwardAfterSave('u1', 'a', { applied: true, revision: 4, status: 'in_progress' });
    askAwardAfterSave('u1', 'a', { applied: false, revision: 4, status: 'completed' });
    askAwardAfterSave('u1', 'b', saved);
    askAwardAfterSave('u2', 'a', saved); // another account's queue is its own
    await settle();
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it('asks nothing once another account, or nobody, is signed in', async () => {
    h.signedInAs.mockReturnValue(false);
    await pendingQueue('u1').add(entry('a'));
    askAwardAfterSave('u1', 'a', saved);
    await settle();
    expect(h.invoke).not.toHaveBeenCalled();
    expect((await pendingQueue('u1').list())[0].result).toBeNull();
  });

  it('joined a request sent before the upload that ends in "not yet": asks once more and keeps that answer', async () => {
    let older: (v: unknown) => void = () => undefined;
    h.invoke.mockReturnValueOnce(new Promise((resolve) => (older = resolve))).mockResolvedValueOnce({ data: award, error: null });
    await pendingQueue('u1').add(entry('a'));
    const today = collectPending('u1'); // on its way before the workout reached the server
    await settle();
    askAwardAfterSave('u1', 'a', saved);
    await settle();
    expect(h.invoke).toHaveBeenCalledTimes(1);
    older({ data: null, error: new Error('not there yet') }); // answers "later"
    expect(await today).toEqual([]);
    await settle();
    expect(h.invoke).toHaveBeenCalledTimes(2);
    expect((await pendingQueue('u1').list())[0].result).toEqual(award);
  });

  it("joins Today's ask when both happen at the same moment: one request, the surprise ready for Today", async () => {
    let answer: (v: unknown) => void = () => undefined;
    h.invoke.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await pendingQueue('u1').add(entry('a'));
    const today = collectPending('u1');
    askAwardAfterSave('u1', 'a', saved);
    await settle();
    expect(h.invoke).toHaveBeenCalledTimes(1);
    answer({ data: award, error: null });
    expect((await today).map((e) => [e.logId, e.result])).toEqual([['a', award]]);
    await settle();
    expect(h.invoke).toHaveBeenCalledTimes(1);
    expect(await pendingQueue('u1').list()).toHaveLength(1);
  });

  it('a failed ask (no signal) leaves the entry for Today, which asks again', async () => {
    h.invoke.mockRejectedValueOnce(new Error('network'));
    await pendingQueue('u1').add(entry('a'));
    askAwardAfterSave('u1', 'a', saved);
    await settle();
    expect((await pendingQueue('u1').list())[0].result).toBeNull();
    h.invoke.mockResolvedValue({ data: award, error: null });
    expect((await collectPending('u1'))[0].result).toEqual(award);
    expect(h.invoke).toHaveBeenCalledTimes(2);
  });
});

describe('the workout sync sends the award ask after a save', () => {
  it('use-active-log chains it onto every save, for the signed-in user', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const src = fs.readFileSync(path.join(__dirname, 'use-active-log.tsx'), 'utf8');
    expect(src).toContain('save: (doc) => saveLog(doc).then((result) => askAwardAfterSave(userId, doc.id, refreshSavedWeekAfterSave(doc.id, result))),');
  });
});
