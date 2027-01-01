import { assert, assertEquals } from '@std/assert';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { vouchForSession } from '../_shared/coach-session.test-helper.ts';
import { clientSwitch, idsIn, sovaReachesClient } from './client-switch.ts';

// The switch against the real local database, as real signed-in people: once a client turns the assistant off, every
// read Sova has (the calls in apps/web/src/lib/sova/reads.ts) leaves them out, and the proxy refuses their id.

const URL_ = Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const PASSWORD = 'switch-password-123';
const quiet = { auth: { persistSession: false, autoRefreshToken: false } };
const uid = () => crypto.randomUUID().slice(0, 8);
const need = <R extends { data: unknown; error: unknown }>(r: R): NonNullable<Extract<R, { error: null }>['data']> => {
  if (r.error) throw r.error;
  return r.data as NonNullable<Extract<R, { error: null }>['data']>;
};

Deno.test('ids are found anywhere in a conversation, once each, in lower case', () => {
  const id = 'AB000000-0000-4000-8000-00000000000C';
  assertEquals(idsIn([{ content: `a ${id}` }, { content: [{ content: JSON.stringify({ x: id.toLowerCase() }) }] }]), [id.toLowerCase()]);
  assertEquals(idsIn([{ content: 'hi' }]), []);
});

Deno.test('off means off in every read Sova has, and only the client can change it', async () => {
  const admin: SupabaseClient = createClient(URL_, SERVICE, quiet);
  const users: string[] = [];
  let ws = '';
  const person = async (label: string, coach = false) => {
    const email = `switch-${label}-${uid()}@test.local`;
    const made = need(await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true }));
    users.push(made.user.id);
    const db = createClient(URL_, ANON, quiet);
    const signed = need(await db.auth.signInWithPassword({ email, password: PASSWORD }));
    if (coach) await vouchForSession(admin, signed.session.access_token);
    return { id: made.user.id, db };
  };
  try {
    const coach = await person('coach', true);
    const maya = await person('maya');
    const ben = await person('ben');
    ws = need(await admin.from('workspaces').insert({ name: `Switch ${uid()}` }).select('id').single()).id as string;
    need(
      await admin
        .from('workspace_members')
        .insert([
          { workspace_id: ws, user_id: coach.id, role: 'owner' },
          { workspace_id: ws, user_id: maya.id, role: 'client' },
          { workspace_id: ws, user_id: ben.id, role: 'client' },
        ])
        .select('user_id'),
    );
    const today = new Date().toISOString().slice(0, 10);
    for (const c of [maya, ben]) {
      need(await admin.from('workouts').insert({ workspace_id: ws, client_id: c.id, name: 'Legs', scheduled_on: today }).select('id'));
      need(
        await admin
          .from('workout_logs')
          .insert({ workspace_id: ws, client_id: c.id, name: 'Legs', status: 'completed', started_at: new Date().toISOString(), finished_at: new Date().toISOString() })
          .select('id'),
      );
      const conv = need(await c.db.rpc('get_or_create_conversation', { p_client_id: c.id })) as string;
      assertEquals((await c.db.from('messages').insert({ conversation_id: conv, body: 'Hello', image_paths: [], client_msg_id: crypto.randomUUID() })).error, null);
    }

    // What each read returns for each client: 'held' when it holds anything of theirs.
    const reads = async (who: string) => {
      const list = async (fn: string, extra = {}) => need(await coach.db.rpc(fn, { p_workspace: ws, ...extra })) as { client_id: string }[];
      const one = async (fn: string, extra: Record<string, unknown>) => {
        const r = await coach.db.rpc(fn, { p_workspace: ws, p_client: who, ...extra });
        return r.error ? r.error.code : (r.data as unknown[]).length > 0;
      };
      return {
        list_clients: (await list('assistant_read_clients')).some((r) => r.client_id === who),
        finished: (await list('assistant_read_finished', { p_since: new Date(Date.now() - 86_400_000).toISOString() })).some((r) => r.client_id === who),
        inbox: (await list('assistant_read_inbox')).some((r) => r.client_id === who),
        week: await one('assistant_read_week', { p_from: today, p_to: today }),
        messages: await one('assistant_read_messages', { p_limit: 20 }),
        send: need(await coach.db.rpc('assistant_client_allowed', { p_workspace: ws, p_client: who })) as unknown,
        proxy: await clientSwitch(coach.db, ws, [{ role: 'user', content: `about ${who}` }]),
      };
    };
    const held = { list_clients: true, finished: true, inbox: true, week: true, messages: true, send: true, proxy: 'ok' as const };
    assertEquals(await reads(maya.id), held);

    assertEquals((await maya.db.rpc('set_my_assistant_choice', { p_workspace: ws, p_allowed: false })).error, null);
    assertEquals(await reads(ben.id), held);
    assertEquals(await reads(maya.id), { list_clients: false, finished: false, inbox: false, week: '42501', messages: '42501', send: false, proxy: 'client_off' });
    assertEquals(
      (need(await coach.db.rpc('assistant_clients_off', { p_workspace: ws })) as { client_id: string }[]).map((r) => r.client_id),
      [maya.id],
    );

    // Nobody else can turn it back on.
    assertEquals((await coach.db.rpc('set_my_assistant_choice', { p_workspace: ws, p_allowed: true })).error?.code, '42501');
    assert((await coach.db.from('client_assistant_choices').update({ allowed: true }).eq('client_id', maya.id)).error);
    await ben.db.rpc('set_my_assistant_choice', { p_workspace: ws, p_allowed: true });
    assertEquals((await reads(maya.id)).proxy, 'client_off');

    // The phone's question, and callers who can't ask about this workspace.
    // Sova reaches a client only once an admin gave their coach access (assistant_access; the service role here).
    assertEquals(await sovaReachesClient(maya.db), false);
    need(await admin.from('assistant_access').insert({ workspace_id: ws, coach_id: coach.id }).select('coach_id'));
    assertEquals(await sovaReachesClient(maya.db), true);
    assertEquals(await sovaReachesClient(coach.db), false);
    assertEquals(await clientSwitch(ben.db, ws, maya.id), 'error');

    assertEquals((await maya.db.rpc('set_my_assistant_choice', { p_workspace: ws, p_allowed: true })).error, null);
    assertEquals(await reads(maya.id), held);
  } finally {
    if (ws) await admin.from('workspaces').delete().eq('id', ws);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  }
});
