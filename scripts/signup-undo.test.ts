import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The website's coach sign-up undo (apps/web/src/lib/marketing/signup-db.ts) on the real database: it must not erase
// client invites sent to the same email. Here because apps/web's own tests have no database.
type Account = { ok: true; userId: string } | { ok: false; reason: string; accountStays?: true };
type SignupDb = {
  createCoachAccount(a: { email: string; password: string; firstName: string; lastName: string; dateOfBirth: string | null }): Promise<Account>;
  deleteAccount(userId: string): Promise<boolean>;
};
type Service = { siteServiceClient(): ReturnType<typeof createClient<Database>> | null };
// Imported by path, so this package's typecheck doesn't pull in the web app's files.
const web = (path: string): Promise<unknown> => import(/* @vite-ignore */ fileURLToPath(new URL(`../apps/web/src/${path}`, import.meta.url)));

const admin = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
let signup: SignupDb;
let service: Service;
let workspaceId = '';
const emails: string[] = [];

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', process.env.SUPABASE_URL);
  vi.stubEnv('SUPABASE_SECRET_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY);
  signup = (await web('lib/marketing/signup-db.ts')) as SignupDb;
  service = (await web('lib/marketing/service.ts')) as Service;
  const { data, error } = await admin.from('workspaces').insert({ name: 'Signup undo' }).select('id').single();
  if (error) throw error;
  workspaceId = data.id;
});
afterAll(async () => {
  if (workspaceId) await admin.from('workspaces').delete().eq('id', workspaceId);
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const u of data.users) if (u.email && emails.includes(u.email)) await admin.auth.admin.deleteUser(u.id);
  vi.unstubAllEnvs();
});

/** An email with an open client invite from another coach. */
async function invited(): Promise<string> {
  const email = `signup-${randomUUID()}@example.test`;
  emails.push(email);
  const { error } = await admin.from('client_invites').insert({
    workspace_id: workspaceId,
    email,
    first_name: 'Kay',
    last_name: '',
    token_hash: randomUUID(),
    sent_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  if (error) throw error;
  return email;
}
async function invites(email: string): Promise<number> {
  const { data, error } = await admin.from('client_invites').select('id').eq('email', email);
  if (error) throw error;
  return data.length;
}
async function hasAccount(email: string): Promise<boolean> {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.some((u) => u.email === email);
}
const create = (email: string, dateOfBirth: string | null = null) =>
  signup.createCoachAccount({ email, password: 'a-good-long-password', firstName: 'Kay', lastName: 'B', dateOfBirth });
const idOf = (a: Account) => {
  if (!a.ok) throw new Error(a.reason);
  return a.userId;
};

describe('coach sign-up undo', () => {
  it('the workspace step failed: the account goes, the client invite stays, the same email can try again', async () => {
    const email = await invited();
    expect(await signup.deleteAccount(idOf(await create(email)))).toBe(true);
    expect(await hasAccount(email)).toBe(false);
    expect(await invites(email)).toBe(1);
    const again = idOf(await create(email));
    // Really deleting the account still erases the invite.
    await admin.auth.admin.deleteUser(again);
    expect(await invites(email)).toBe(0);
  });

  it('the date of birth is refused, also for under 18: same answer, no account, the invite stays', async () => {
    for (const [date, reason] of [['1890-01-01', 'unavailable'], [`${new Date().getUTCFullYear() - 10}-01-01`, 'under_18']] as const) {
      const email = await invited();
      expect(await create(email, date)).toEqual({ ok: false, reason });
      expect(await hasAccount(email)).toBe(false);
      expect(await invites(email), reason).toBe(1);
    }
  });

  it('the address can’t be released: nothing is deleted, and the caller is told', async () => {
    const email = await invited();
    const refused = vi
      .spyOn(service.siteServiceClient()!.auth.admin, 'updateUserById')
      .mockResolvedValue({ data: { user: null }, error: Object.assign(new Error('down'), { status: 500 }) } as never);
    try {
      expect(await create(email, '1890-01-01')).toEqual({ ok: false, reason: 'not_undone' });
    } finally {
      refused.mockRestore();
    }
    expect(await hasAccount(email)).toBe(true);
    expect(await invites(email)).toBe(1);
  });

  it('under 18 and the address can’t be released: same answer, the caller is told, and the account is marked without its date', async () => {
    const email = await invited();
    const refused = vi
      .spyOn(service.siteServiceClient()!.auth.admin, 'updateUserById')
      .mockResolvedValueOnce({ data: { user: null }, error: Object.assign(new Error('down'), { status: 500 }) } as never);
    try {
      expect(await create(email, `${new Date().getUTCFullYear() - 10}-01-01`)).toEqual({ ok: false, reason: 'under_18', accountStays: true });
    } finally {
      refused.mockRestore();
    }
    const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
    expect(data.users.find((u) => u.email === email)?.app_metadata.dob_pending).toBe(true);
    expect(await invites(email)).toBe(1);
  });
});
