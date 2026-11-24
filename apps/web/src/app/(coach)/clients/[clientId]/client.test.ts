import { describe, expect, it } from 'vitest';
import { roundsDb } from '@/lib/test-rounds-db';
import { loadClient, loadClientWithDetails } from './client';

const ID = '00000000-0000-4000-8000-0000000000c2';

describe('loadClientWithDetails', () => {
  it('reads membership, past-client row and profile in the same trip to the database', async () => {
    const { db, asked } = roundsDb({
      workspace_members: [{ user_id: ID, created_at: '2026-11-01T00:00:00Z' }],
      profiles: [{ full_name: 'Cleo Client', first_name: 'Cleo', time_zone: 'Europe/Madrid' }],
    });
    const out = await loadClientWithDetails(db, 'ws', ID);
    expect(out).toEqual({
      client: { id: ID, name: 'Cleo Client', firstName: 'Cleo', removedAt: null, avatarPath: null, avatarUpdatedAt: null },
      details: { timeZone: 'Europe/Madrid', joinedAt: '2026-11-01T00:00:00Z', pastEmail: null },
    });
    expect(asked).toEqual({ workspace_members: [0], past_clients: [0], profiles: [0] });
  });

  it('a past client comes from past_clients (their profile is hidden)', async () => {
    const { db } = roundsDb({
      past_clients: [{ full_name: '', first_name: '', email: 'past@example.test', removed_at: '2026-11-20T00:00:00Z', joined_at: '2026-10-01T00:00:00Z' }],
    });
    expect(await loadClientWithDetails(db, 'ws', ID)).toEqual({
      client: { id: ID, name: 'past@example.test', firstName: 'past@example.test', removedAt: '2026-11-20T00:00:00Z' },
      details: { timeZone: null, joinedAt: '2026-10-01T00:00:00Z', pastEmail: 'past@example.test' },
    });
  });

  it('is null for someone who was never a client, and for a non-uuid without asking the database', async () => {
    const { db, asked } = roundsDb();
    expect(await loadClientWithDetails(db, 'ws', ID)).toBeNull();
    const none = roundsDb();
    expect(await loadClient(none.db, 'ws', 'not-a-uuid')).toBeNull();
    expect(none.asked).toEqual({});
    expect(Object.keys(asked)).toHaveLength(3);
  });

  it("a profile error only matters for a current client (as before: a past client's profile isn't used)", async () => {
    const past = roundsDb({ past_clients: [{ full_name: 'P', first_name: 'P', email: 'p@example.test', removed_at: '2026-11-20T00:00:00Z', joined_at: null }] }, { profiles: 'boom' });
    expect((await loadClient(past.db, 'ws', ID))?.name).toBe('P');
    const current = roundsDb({ workspace_members: [{ user_id: ID, created_at: null }] }, { profiles: 'boom' });
    await expect(loadClient(current.db, 'ws', ID)).rejects.toThrow("Could not load the client's name: boom");
  });
});
