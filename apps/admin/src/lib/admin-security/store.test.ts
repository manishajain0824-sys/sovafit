import { expect, it, vi } from 'vitest';

const updates: { table: string; set: unknown; where: [string, unknown][] }[] = [];
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (table: string) => ({
      update: (set: unknown) => {
        const change = { table, set, where: [] as [string, unknown][] };
        updates.push(change);
        const q = {
          eq: (column: string, value: unknown) => {
            change.where.push([column, value]);
            return q;
          },
          then: (ok: (r: { error: null }) => unknown) => Promise.resolve({ error: null }).then(ok),
        };
        return q;
      },
    }),
  }),
}));
vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://supabase.test');
vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');

const { giveBackAttempt } = await import('./store');

it('a slot goes back only while it is still the last one taken, and a lock is never touched', async () => {
  await giveBackAttempt('u1', 4);
  expect(updates).toEqual([{ table: 'admin_mfa_attempts', set: { failed_attempts: 3 }, where: [['user_id', 'u1'], ['failed_attempts', 4]] }]);
});
