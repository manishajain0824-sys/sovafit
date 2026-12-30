// Food notes API: save and clear go only through their RPCs (never a table write), and refusals come back as the
// message to show: paused (PT429 client_paused), offline, or failed.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_PAUSED_MESSAGE, EMPTY_FOOD_NOTES } from '@caltracker/shared';

type Err = { code?: string; message: string; hint?: string } | null;
const h = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]>, error: null as Err, paused: 0, row: null as Record<string, unknown> | null }));

vi.mock('./use-focus-effect', () => ({ useFocusEffect: () => undefined }));
vi.mock('./access', async (orig) => ({ ...(await orig<typeof import('./access')>()), reportPausedRefusal: () => void h.paused++ }));
vi.mock('./supabase', () => ({
  supabase: {
    rpc: (name: string, args: unknown) => {
      h.calls.push([name, args]);
      return Promise.resolve({ data: null, error: h.error });
    },
    from: (table: string) => {
      h.calls.push(['from', table]);
      const q = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: h.error ? null : h.row, error: h.error }) };
      return q;
    },
  },
}));

import {
  FOOD_NOTES_CLEAR_FAILED,
  FOOD_NOTES_LOAD_FAILED,
  FOOD_NOTES_LOAD_OFFLINE,
  FOOD_NOTES_OFFLINE,
  FoodNotesError,
  clearMyFoodNotes,
  fetchMyFoodNotes,
  foodNotesSent,
  saveMyFoodNotes,
} from './food-notes-api';

beforeEach(() => {
  h.calls = [];
  h.error = null;
  h.paused = 0;
  h.row = null;
});

describe('foodNotesSent (the Food tab card shows until notes are sent)', () => {
  it('false when none are sent, true once a row exists', async () => {
    expect(await foodNotesSent('u1', 'w1')).toBe(false);
    h.row = { diet: ['vegan'], diet_own: [], cannot_eat: [], cannot_eat_own: [], leave_out: [], leave_out_own: [], like_proteins: [], like_meals: [], weeknight_minutes: 30 };
    expect(await foodNotesSent('u1', 'w1')).toBe(true);
  });

  it('null (no card) when the check fails, offline or not', async () => {
    h.error = { message: 'TypeError: Network request failed' };
    expect(await foodNotesSent('u1', 'w1')).toBeNull();
    h.error = { code: '42501', message: 'denied' };
    expect(await foodNotesSent('u1', 'w1')).toBeNull();
  });

  it('null with no signed-in client or workspace, and nothing is read', async () => {
    expect(await foodNotesSent(null, 'w1')).toBeNull();
    expect(await foodNotesSent('u1', null)).toBeNull();
    expect(h.calls).toEqual([]);
  });
});

describe('clearMyFoodNotes', () => {
  it('calls clear_my_food_notes for the workspace (no client id: always the caller)', async () => {
    await clearMyFoodNotes('w1');
    expect(h.calls).toEqual([['clear_my_food_notes', { p_workspace_id: 'w1' }]]);
  });

  it('a paused client gets the paused message and the app is told', async () => {
    h.error = { code: 'PT429', message: 'client_paused', hint: 'client_paused' };
    await expect(clearMyFoodNotes('w1')).rejects.toMatchObject({ kind: 'paused', message: CLIENT_PAUSED_MESSAGE });
    expect(h.paused).toBe(1);
  });

  it('offline and other refusals come back as friendly messages', async () => {
    h.error = { message: 'TypeError: Network request failed' };
    await expect(clearMyFoodNotes('w1')).rejects.toMatchObject({ kind: 'offline', message: FOOD_NOTES_OFFLINE });
    h.error = { code: '42501', message: 'You cannot clear food notes here.' };
    const e = await clearMyFoodNotes('w1').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(FoodNotesError);
    expect(e).toMatchObject({ kind: 'failed', message: FOOD_NOTES_CLEAR_FAILED });
  });
});

describe('fetchMyFoodNotes', () => {
  it('reads the caller’s row; none sent is null', async () => {
    expect(await fetchMyFoodNotes('u1', 'w1')).toBeNull();
    expect(h.calls).toEqual([['from', 'client_food_notes']]);
  });

  it('offline says the answers could not load (not the save wording)', async () => {
    h.error = { message: 'TypeError: Network request failed' };
    await expect(fetchMyFoodNotes('u1', 'w1')).rejects.toMatchObject({ kind: 'offline', message: FOOD_NOTES_LOAD_OFFLINE });
    expect(FOOD_NOTES_LOAD_OFFLINE).not.toBe(FOOD_NOTES_OFFLINE);
    expect(FOOD_NOTES_LOAD_OFFLINE).toMatch(/can’t load your answers/);
  });

  it('another failure says it could not load', async () => {
    h.error = { code: '500', message: 'boom' };
    await expect(fetchMyFoodNotes('u1', 'w1')).rejects.toMatchObject({ kind: 'failed', message: FOOD_NOTES_LOAD_FAILED });
  });
});

describe('saveMyFoodNotes', () => {
  it('sends the normalised notes through save_my_food_notes', async () => {
    await saveMyFoodNotes('w1', { ...EMPTY_FOOD_NOTES, cannotEatOwn: [' Kiwi '], weeknightMinutes: 30 });
    expect(h.calls[0][0]).toBe('save_my_food_notes');
    expect(h.calls[0][1]).toMatchObject({ p_workspace_id: 'w1', p_cannot_eat_own: ['Kiwi'], p_weeknight_minutes: 30 });
  });
});
