import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { loadProgressPhotos } from './load';

type Result = { data: unknown; error: { code: string; message: string } | null };
// Each table answers with its own result; every query step returns the same chain, awaited at the end.
function client(results: Record<string, Result>): SupabaseClient<Database> {
  const from = (table: string) => {
    const r = results[table]!;
    const q: Record<string, unknown> = {};
    for (const k of ['select', 'eq', 'order', 'limit']) q[k] = () => q;
    q.maybeSingle = () => Promise.resolve(r);
    q.then = (res: (v: Result) => unknown) => Promise.resolve(r).then(res);
    return q;
  };
  return { from } as unknown as SupabaseClient<Database>;
}

const ok: Result = { data: { client_id: 'c' }, error: null };

describe('loadProgressPhotos', () => {
  it('reads a missing consent table (42P01 or PGRST205) as "not turned on", without throwing', async () => {
    for (const code of ['42P01', 'PGRST205']) {
      const db = client({ progress_photo_consents: { data: null, error: { code, message: 'missing' } }, progress_photos: ok });
      expect(await loadProgressPhotos(db, 'ws', 'c')).toEqual({ consented: false, checkIns: [] });
    }
  });

  it('reads a missing photos table as no photos', async () => {
    for (const code of ['42P01', 'PGRST205']) {
      const db = client({ progress_photo_consents: ok, progress_photos: { data: null, error: { code, message: 'missing' } } });
      expect(await loadProgressPhotos(db, 'ws', 'c')).toEqual({ consented: false, checkIns: [] });
    }
  });

  it('still throws on any other error', async () => {
    const bad: Result = { data: null, error: { code: '42501', message: 'denied' } };
    await expect(loadProgressPhotos(client({ progress_photo_consents: bad, progress_photos: ok }), 'ws', 'c')).rejects.toThrow('Could not load photo consent');
    await expect(loadProgressPhotos(client({ progress_photo_consents: ok, progress_photos: bad }), 'ws', 'c')).rejects.toThrow('Could not load progress photos');
  });
});
