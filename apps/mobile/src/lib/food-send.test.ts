import { describe, expect, it, vi } from 'vitest';
import { CLIENT_PAUSED_MESSAGE } from '@caltracker/shared';
import { onPausedRefusal } from './access';
import type { FoodOp } from './food-queue';
import { applyFoodOps, applySentOp } from './food-logic';
import { GONE, SAVE_REFUSED, mealFields, sendFoodOpWith, type FoodBackend } from './food-send';
import { parseFoodQueue } from './food-queue';
import { OutboxSendError } from './outbox';

const photo = { path: 'ws/me/m-p2.webp', thumbPath: 'ws/me/m-p2-thumb.webp', width: 10, height: 10 };
const save = (over: Partial<FoodOp & { kind: 'save' }> = {}): FoodOp => ({
  opId: 'o',
  createdAt: '2026-11-07T12:00:00.000Z',
  state: 'sending',
  kind: 'save',
  meal: {
    id: 'm',
    workspaceId: 'ws',
    eatenAt: '2026-11-07T12:00:00.000Z',
    eatenOn: '2026-11-07',
    name: 'Lunch',
    note: '',
    macros: { calories: 500, protein: null, carbs: null, fat: null },
    photo,
    coachMealId: null,
  },
  localPhoto: { id: 'p2', fullUri: 'p2.webp', thumbUri: 'p2-thumb.webp', ext: 'webp' },
  dropPaths: ['ws/me/m-p1.webp', 'ws/me/m-p1-thumb.webp'],
  ...over,
});

function fakeDb(over: Partial<FoodBackend> = {}) {
  const calls: string[] = [];
  const db: FoodBackend = {
    deleteMeal: (id) => (calls.push(`delete ${id}`), Promise.resolve(null)),
    deleteMealIfEmpty: (id) => (calls.push(`tidy ${id}`), Promise.resolve(null)),
    insertMeal: (row) => (calls.push(`insert ${row.id} ${row.photo_path}`), Promise.resolve(null)),
    updateMeal: (id) => (calls.push(`update ${id}`), Promise.resolve({ error: null, rows: 1 })),
    upload: (path) => (calls.push(`upload ${path}`), Promise.resolve()),
    removeQuietly: (paths) => (calls.push(`remove ${paths.join(',')}`), Promise.resolve()),
    ...over,
  };
  return { db, calls };
}

describe('sendFoodOpWith', () => {
  it('uploads a replacement photo to its own files, saves the meal, then removes the old files', async () => {
    const { db, calls } = fakeDb();
    await sendFoodOpWith(db, save());
    expect(calls).toEqual([
      'upload ws/me/m-p2.webp',
      'upload ws/me/m-p2-thumb.webp',
      'insert m ws/me/m-p2.webp',
      'remove ws/me/m-p1.webp,ws/me/m-p1-thumb.webp',
    ]);
  });

  it('updates a meal that is already there', async () => {
    const { db, calls } = fakeDb({ insertMeal: () => Promise.resolve(({ code: '23505', message: 'duplicate' })) });
    await sendFoodOpWith(db, save({ localPhoto: null }));
    expect(calls).toEqual(['update m', 'remove ws/me/m-p1.webp,ws/me/m-p1-thumb.webp']);
  });

  it('refuses (Retry / Discard) when the update changes nothing, and keeps the old files', async () => {
    const { db, calls } = fakeDb({
      insertMeal: () => Promise.resolve(({ code: '23505', message: 'duplicate' })),
      updateMeal: () => Promise.resolve(({ error: null, rows: 0 })),
    });
    await expect(sendFoodOpWith(db, save({ localPhoto: null }))).rejects.toEqual(new OutboxSendError('refused', GONE));
    expect(calls.some((c) => c.startsWith('remove'))).toBe(false);
  });

  it('sends an edit as an update only', async () => {
    const { db, calls } = fakeDb();
    await sendFoodOpWith(db, save({ localPhoto: null, edit: true }));
    expect(calls).toEqual(['update m', 'remove ws/me/m-p1.webp,ws/me/m-p1-thumb.webp']);
  });

  it('refuses an edit of a meal that is no longer there, without creating it', async () => {
    const { db, calls } = fakeDb({ updateMeal: () => Promise.resolve({ error: null, rows: 0 }) });
    await expect(sendFoodOpWith(db, save({ localPhoto: null, edit: true }))).rejects.toEqual(new OutboxSendError('refused', GONE));
    expect(calls).toEqual([]);
  });

  it('retries later when there is no signal, and refuses other errors', async () => {
    const offline = fakeDb({ insertMeal: () => Promise.resolve(({ code: '', message: 'TypeError: Network request failed' })) });
    await expect(sendFoodOpWith(offline.db, save())).rejects.toMatchObject({ kind: 'network' });
    const refused = fakeDb({ insertMeal: () => Promise.resolve(({ code: '23514', message: 'check' })) });
    await expect(sendFoodOpWith(refused.db, save())).rejects.toEqual(new OutboxSendError('refused', SAVE_REFUSED));
  });

  it('keeps a queued delete the server refuses because the coach paused the account (never taken as done)', async () => {
    const told = vi.fn();
    const off = onPausedRefusal(told);
    const paused = fakeDb({ deleteMeal: () => Promise.resolve({ code: 'PT429', message: 'client_paused', hint: 'client_paused' }) });
    await expect(
      sendFoodOpWith(paused.db, { opId: 'd', createdAt: '', state: 'sending', kind: 'delete', mealId: 'm', dropPaths: ['a.webp'] }),
    ).rejects.toEqual(new OutboxSendError('network', CLIENT_PAUSED_MESSAGE));
    // Its photo files stay too: the meal is still there.
    expect(paused.calls).toEqual([]);
    expect(told).toHaveBeenCalledTimes(1);
    off();
  });

  it('never drops a meal refused because the coach paused the account: it waits like no signal, and the paused screen is told', async () => {
    const told = vi.fn();
    const off = onPausedRefusal(told);
    const paused = fakeDb({ insertMeal: () => Promise.resolve({ code: 'PT429', message: 'client_paused', hint: 'client_paused' }) });
    await expect(sendFoodOpWith(paused.db, save())).rejects.toEqual(new OutboxSendError('network', CLIENT_PAUSED_MESSAGE));
    expect(told).toHaveBeenCalledTimes(1);
    off();
  });

  it('deletes a meal, then its photo files', async () => {
    const { db, calls } = fakeDb();
    await sendFoodOpWith(db, { opId: 'd', createdAt: '', state: 'sending', kind: 'delete', mealId: 'm', dropPaths: ['a.webp'] });
    expect(calls).toEqual(['delete m', 'remove a.webp']);
  });
});

describe('tidy: the meal an Undo may have emptied', () => {
  const tidy: FoodOp = { opId: 't', createdAt: '', state: 'sending', kind: 'tidy', mealId: 'm', dropPaths: [] };
  it('only ever asks for the delete that keeps a meal with anything in it', async () => {
    const { db, calls } = fakeDb();
    await sendFoodOpWith(db, tidy);
    expect(calls).toEqual(['tidy m']);
  });
  it('waits for signal, and for a paused account', async () => {
    const offline = fakeDb({ deleteMealIfEmpty: () => Promise.resolve({ code: '', message: 'TypeError: Network request failed' }) });
    await expect(sendFoodOpWith(offline.db, tidy)).rejects.toMatchObject({ kind: 'network' });
    const paused = fakeDb({ deleteMealIfEmpty: () => Promise.resolve({ code: 'PT429', message: 'client_paused', hint: 'client_paused' }) });
    await expect(sendFoodOpWith(paused.db, tidy)).rejects.toMatchObject({ kind: 'network' });
  });
  it('a refusal is let go: the person did not ask for a delete, so there is nothing to retry or discard', async () => {
    const { db } = fakeDb({ deleteMealIfEmpty: () => Promise.resolve({ code: '42501', message: 'no' }) });
    await expect(sendFoodOpWith(db, tidy)).resolves.toBeUndefined();
  });
  it('survives a restart of the app', () => {
    expect(parseFoodQueue(JSON.stringify([tidy]))).toEqual([tidy]);
  });
  it('changes nothing on screen by itself: the day is read again', () => {
    const meal = (save() as FoodOp & { kind: 'save' }).meal;
    expect(applyFoodOps([meal], [tidy]).map((m) => m.id)).toEqual(['m']);
    const days = { '2026-11-07': { meals: [meal], status: 'ready' as const } };
    expect(applySentOp(days, tidy)).toEqual(days);
  });
});

describe('mealFields', () => {
  it('sends the label numbers that were typed, under their columns, and nothing for the rest', () => {
    const op = save() as FoodOp & { kind: 'save' };
    const f = mealFields({ ...op, meal: { ...op.meal, label: { sugar: 18, addedSugar: 6, sodium: 480 } } });
    expect(f).toMatchObject({ sugar_g: 18, added_sugar_g: 6, sodium_mg: 480 });
    expect('fiber_g' in f).toBe(false);
    expect('sat_fat_g' in f).toBe(false);
  });
  it('sends no label columns for a meal without a label, so an update never clears stored ones', () => {
    const f = mealFields(save() as FoodOp & { kind: 'save' });
    expect(Object.keys(f).filter((k) => /sugar|fiber|sat_fat|sodium/.test(k))).toEqual([]);
  });
  it('clears a stored number only when the client saved the meal without it', () => {
    const op = save() as FoodOp & { kind: 'save' };
    const f = mealFields({ ...op, meal: { ...op.meal, label: { fiber: 3 }, labelOff: ['sugar'] } });
    expect(f).toMatchObject({ fiber_g: 3, sugar_g: null });
    expect('sodium_mg' in f).toBe(false);
  });
  it('sends the coach link', () => {
    const op = save() as FoodOp & { kind: 'save' };
    expect(mealFields({ ...op, meal: { ...op.meal, coachMealId: 'c1' } }).coach_meal_id).toBe('c1');
  });
  it('sends no link for a save queued by the previous app version', () => {
    const op = save() as FoodOp & { kind: 'save' };
    const oldMeal: Record<string, unknown> = { ...op.meal };
    delete oldMeal.coachMealId;
    const [parsed] = parseFoodQueue(JSON.stringify([{ ...op, meal: oldMeal }]));
    expect(parsed?.kind === 'save' && mealFields(parsed).coach_meal_id).toBeNull();
  });
});

describe('sendFoodOpWith: an edit refused because the writer changed', () => {
  const dup = { code: '23505', message: 'duplicate' };
  it('waits when the writer is gone by the time the update changes nothing', async () => {
    let here = true;
    const { db } = fakeDb({ insertMeal: () => Promise.resolve(dup), updateMeal: () => ((here = false), Promise.resolve({ error: null, rows: 0 })) });
    const err = await sendFoodOpWith(db, save({ localPhoto: null }), () => here).catch((e: unknown) => e);
    expect((err as OutboxSendError).kind).toBe('network');
  });
  it('still gives GONE while the writer is signed in', async () => {
    const { db } = fakeDb({ insertMeal: () => Promise.resolve(dup), updateMeal: () => Promise.resolve({ error: null, rows: 0 }) });
    const err = await sendFoodOpWith(db, save({ localPhoto: null }), () => true).catch((e: unknown) => e);
    expect([(err as OutboxSendError).kind, (err as OutboxSendError).message]).toEqual(['refused', GONE]);
  });
});

describe('sendFoodOpWith: the writer is checked again after the photo upload', () => {
  it('saves nothing when someone else is signed in by then, and waits like no signal', async () => {
    const { db, calls } = fakeDb();
    let here = true;
    const withSwap = { ...db, upload: (p: string) => (calls.push(`upload ${p}`), (here = false), Promise.resolve()) };
    const insert = vi.spyOn(withSwap, 'insertMeal');
    const update = vi.spyOn(withSwap, 'updateMeal');
    const err = await sendFoodOpWith(withSwap, save(), () => here).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OutboxSendError);
    expect((err as OutboxSendError).kind).toBe('network');
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('saves as before while the writer is still here', async () => {
    const { db, calls } = fakeDb();
    await sendFoodOpWith(db, save(), () => true);
    expect(calls).toContain('insert m ws/me/m-p2.webp');
  });
});
