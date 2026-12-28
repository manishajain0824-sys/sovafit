import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./use-focus-effect', () => ({ useFocusEffect: () => undefined }));

const result = vi.hoisted((): { error: unknown } => ({ error: null }));
vi.mock('./supabase', () => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.maybeSingle = () => Promise.resolve({ data: null, error: result.error });
  return { supabase: { from: () => chain } };
});
import { FOOD_NOTES_LOAD_FAILED, FOOD_NOTES_LOAD_OFFLINE, fetchMyFoodNotes } from './food-notes-api';

const load = () => fetchMyFoodNotes('u', 'w').catch((e: unknown) => e as { message: string; kind: string });

describe('food notes load', () => {
  beforeEach(() => {
    result.error = null;
  });
  it('no signal says offline (offline kind); a timeout says it could not load and is a plain failure', async () => {
    result.error = { message: 'TypeError: Network request failed', code: '' };
    expect(await load()).toMatchObject({ message: FOOD_NOTES_LOAD_OFFLINE, kind: 'offline' });
    result.error = { message: 'The request timed out.', code: '' };
    expect(await load()).toMatchObject({ message: FOOD_NOTES_LOAD_FAILED, kind: 'failed' });
  });
});
