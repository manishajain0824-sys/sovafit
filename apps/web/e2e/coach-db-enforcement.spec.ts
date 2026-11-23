import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { expect, test, type BrowserContext } from '@playwright/test';
import { COACH_EMAIL, WEB_URL, fillSignIn, serviceClient, userIdByEmail } from './helpers';

// Coach two-step enforced by the database (supabase/migrations/20261121010000_coach_db_enforcement.sql). The coach
// website refuses a password-only session; this proves the database does too when the same kind of session goes
// around the website (PostgREST, RPCs, Storage with the public anon key), and that the session the website let
// through reaches the data directly, until it signs out. The pgTAP file covers every table and rule in detail.

const PASSWORD = 'demo-password-123';
const admin = serviceClient();

/** A Supabase client for the public API, with a given access token or a fresh password sign-in. */
function apiClient(accessToken?: string): SupabaseClient<Database> {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(accessToken ? { global: { headers: { Authorization: `Bearer ${accessToken}` } } } : {}),
  });
}

/** The access token of the Supabase session the website keeps in this browser's cookies (@supabase/ssr format). */
async function websiteAccessToken(context: BrowserContext): Promise<string> {
  const cookies = (await context.cookies(WEB_URL)).filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name));
  const ordered = cookies.sort((a, b) => Number(a.name.split('.').pop() ?? 0) - Number(b.name.split('.').pop() ?? 0) || a.name.localeCompare(b.name));
  let raw = ordered.map((c) => c.value).join('');
  if (raw.startsWith('base64-')) raw = Buffer.from(raw.slice('base64-'.length), 'base64url').toString('utf8');
  const token = (JSON.parse(raw) as { access_token?: string }).access_token;
  if (!token) throw new Error('No Supabase session in the website cookies');
  return token;
}

/** What a caller can see of the workspace through the public API. */
async function whatItSees(api: SupabaseClient<Database>, workspaceId: string, seededWorkout: string) {
  const [roster, workouts, programs, profiles, coachOf, files] = await Promise.all([
    api.from('workspace_members').select('user_id').eq('workspace_id', workspaceId),
    api.from('workouts').select('id').eq('workspace_id', workspaceId),
    api.from('programs').select('id').eq('workspace_id', workspaceId),
    api.from('profiles').select('id'),
    api.rpc('is_coach_of', { ws: workspaceId }),
    api.storage.from('avatars').list(),
  ]);
  for (const r of [roster, workouts, programs, profiles, coachOf]) expect(r.error).toBeNull();
  return {
    roster: roster.data?.length ?? 0,
    workouts: workouts.data?.length ?? 0,
    seesSeeded: (workouts.data ?? []).some((w) => w.id === seededWorkout),
    programs: programs.data?.length ?? 0,
    profiles: profiles.data?.length ?? 0,
    coachOf: coachOf.data,
    avatarFolders: files.data?.length ?? 0,
  };
}

test.describe('the database enforces coach two-step', () => {
  test.setTimeout(120_000);

  test('a password-only session calling the API directly gets nothing; the two-step website session gets the data', async ({ browser }) => {
    const coachId = await userIdByEmail(COACH_EMAIL);
    const ws = await admin.from('workspace_members').select('workspace_id').eq('user_id', coachId).eq('role', 'owner').single();
    if (ws.error) throw ws.error;
    const workspaceId = ws.data.workspace_id;
    // A library workout of the demo workspace, so there is something to see (or not).
    const seeded = await admin.from('workouts').insert({ workspace_id: workspaceId, name: `DB two-step ${Date.now()}` }).select('id').single();
    if (seeded.error) throw seeded.error;
    const roster = await admin.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', workspaceId);
    expect(roster.count ?? 0).toBeGreaterThan(1);

    // Someone with only the password signs in straight through Supabase, skipping the website's two-step.
    const intruder = apiClient();
    const signedIn = await intruder.auth.signInWithPassword({ email: COACH_EMAIL, password: PASSWORD });
    expect(signedIn.error).toBeNull();
    expect(signedIn.data.session?.user.id).toBe(coachId);
    const seen = await whatItSees(intruder, workspaceId, seeded.data.id);
    expect(seen).toEqual({ roster: 1, workouts: 0, seesSeeded: false, programs: 0, profiles: 1, coachOf: false, avatarFolders: seen.avatarFolders });
    // The only avatar folder it may list is the coach's own.
    const folders = (await intruder.storage.from('avatars').list()).data ?? [];
    expect(folders.every((f) => f.name === coachId)).toBe(true);
    // Writes and coach RPCs are refused too.
    const note = await intruder.from('client_notes').insert({ workspace_id: workspaceId, client_id: coachId, body: 'x' });
    expect(note.error?.code).toBe('42501');
    const rename = await intruder.rpc('update_workspace_name', { p_name: 'Hacked' });
    expect(rename.error?.code).toBe('42501');
    expect((await intruder.rpc('coach_session_ok')).data).toBe(false);

    // The coach signs in on the website (trusted device: two-step passes). That session's own token now reaches the
    // data directly, as the website's browser code (uploads, live updates) needs.
    const context = await browser.newContext({ baseURL: WEB_URL });
    const page = await context.newPage();
    try {
      await fillSignIn(page, COACH_EMAIL, PASSWORD);
      await expect(page).toHaveURL(/\/home$/);
      await page.goto('/clients');
      // The website itself works: the client list loads (its data comes through the same database rules).
      await expect(page.getByRole('link', { name: /^Demo Rivera/ }).first()).toBeVisible();
      const token = await websiteAccessToken(context);
      const website = apiClient(token);
      const allowed = await whatItSees(website, workspaceId, seeded.data.id);
      // Other specs add and remove rows of the demo workspace at the same time: check presence, not exact counts.
      expect(allowed.roster).toBeGreaterThan(1);
      expect(allowed.seesSeeded).toBe(true);
      expect(allowed.coachOf).toBe(true);
      expect(allowed.profiles).toBeGreaterThan(1);
      expect((await website.rpc('coach_session_ok')).data).toBe(true);

      // The password-only session is still refused: the website vouched for its own session, not every session.
      expect((await whatItSees(intruder, workspaceId, seeded.data.id)).workouts).toBe(0);

      // Signing out on the website ends that session's database access at once, though its token hasn't expired.
      await page.request.post('/auth/sign-out', { maxRedirects: 0 });
      const after = await whatItSees(website, workspaceId, seeded.data.id);
      expect(after.workouts).toBe(0);
      expect(after.coachOf).toBe(false);
    } finally {
      await admin.from('workouts').delete().eq('id', seeded.data.id);
      await context.close();
      await intruder.auth.signOut({ scope: 'local' }).catch(() => undefined);
    }
  });
});
