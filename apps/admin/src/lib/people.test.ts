import { beforeEach, describe, expect, it, vi } from 'vitest';

const reply = { data: [] as unknown[] | null, error: null as { message: string } | null };
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc: vi.fn(() => Promise.resolve(reply)) }) }));

import { loadPeople } from './people';

beforeEach(() => {
  reply.data = [];
  reply.error = null;
});

describe('loadPeople', () => {
  it('turns missing names, emails and coach links into empty strings / null (emails stay as the database masked them)', async () => {
    reply.data = [
      { user_id: 'u1', kind: 'client', name: null, email: null, coach_name: null, coach_id: null },
      { user_id: 'u2', kind: 'coach', name: 'Ann', email: 'a***@x.test', coach_name: 'Ann Fit', coach_id: 'c1' },
    ];
    expect(await loadPeople()).toEqual([
      { user_id: 'u1', kind: 'client', name: '', email: '', coach_name: null, coach_id: null },
      { user_id: 'u2', kind: 'coach', name: 'Ann', email: 'a***@x.test', coach_name: 'Ann Fit', coach_id: 'c1' },
    ]);
  });

  it('throws (never an empty search) when the database refuses', async () => {
    reply.error = { message: 'admin: not authorised' };
    await expect(loadPeople()).rejects.toThrow('Could not load people: admin: not authorised');
  });
});
