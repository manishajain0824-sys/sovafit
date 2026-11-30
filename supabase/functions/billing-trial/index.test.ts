import { assertEquals, assertStringIncludes } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Mailer } from '../send-invite/mailer.ts';
import { createHandler } from './index.ts';

// Mocked client and mailer: the database half is proven by supabase/tests/billing_trial_jobs.test.sql.

type Row = { workspace_id: string; kind: string; about: string; email: string; first_name: string; timezone: string | null };
type Call = { name: string; args?: unknown };

const ENDING: Row = { workspace_id: 'w1', kind: 'trial_ending', about: '2026-12-31T20:00:00Z', email: 'a@t.local', first_name: 'Ana', timezone: 'Asia/Kolkata' };
const ENDED: Row = { workspace_id: 'w2', kind: 'trial_ended', about: '2026-11-30T10:00:00Z', email: 'b@t.local', first_name: 'Ben', timezone: null };

function fakeAdmin(rows: Row[], calls: Call[], claimError: { message: string } | null = null) {
  return {
    rpc: (name: string, args?: unknown) => {
      calls.push({ name, args });
      if (name === 'claim_trial_emails') return Promise.resolve({ data: claimError ? null : rows, error: claimError });
      return Promise.resolve({ data: null, error: null });
    },
  } as unknown as SupabaseClient;
}

function fakeMailer(sent: { to: string; subject: string; text: string }[], failFor: string[] = []): Mailer {
  return {
    send: (msg) => {
      if (failFor.includes(msg.to)) return Promise.reject(new Error('resend down'));
      sent.push(msg);
      return Promise.resolve();
    },
  };
}

const post = (secret: string | null) =>
  new Request('http://x/billing-trial', { method: 'POST', headers: secret ? { 'x-billing-secret': secret } : {}, body: '{}' });

Deno.test('refuses without the right secret, or with none configured', async () => {
  const calls: Call[] = [];
  const handler = createHandler({ supabaseAdmin: fakeAdmin([ENDING], calls), cronSecret: 's3cret', mailer: fakeMailer([]), coachSiteUrl: 'https://coach.sovafit.app' });
  assertEquals((await handler(post(null))).status, 401);
  assertEquals((await handler(post('wrong'))).status, 401);
  const unset = createHandler({ supabaseAdmin: fakeAdmin([ENDING], calls), cronSecret: '', mailer: fakeMailer([]), coachSiteUrl: 'https://coach.sovafit.app' });
  assertEquals((await unset(post(''))).status, 401);
  assertEquals(calls.length, 0);
});

Deno.test('only POST', async () => {
  const handler = createHandler({ supabaseAdmin: fakeAdmin([], []), cronSecret: 's', mailer: fakeMailer([]), coachSiteUrl: 'https://c' });
  assertEquals((await handler(new Request('http://x', { method: 'GET' }))).status, 405);
});

Deno.test('sends the ending and ended emails with the subscription link', async () => {
  const sent: { to: string; subject: string; text: string }[] = [];
  const calls: Call[] = [];
  const handler = createHandler({ supabaseAdmin: fakeAdmin([ENDING, ENDED], calls), cronSecret: 's', mailer: fakeMailer(sent), coachSiteUrl: 'https://coach.sovafit.app/' });
  const res = await handler(post('s'));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { sent: 2, failed: 0 });
  assertEquals(sent.map((m) => [m.to, m.subject]), [
    ['a@t.local', 'Your Sovafit trial ends soon'],
    ['b@t.local', 'Your Sovafit trial has ended'],
  ]);
  assertStringIncludes(sent[0]!.text, '1 January 2027');
  assertStringIncludes(sent[1]!.text, 'https://coach.sovafit.app/subscription');
  assertEquals(calls.filter((c) => c.name === 'unclaim_trial_email').length, 0);
});

Deno.test('a failed send is unclaimed so the next run retries it', async () => {
  const calls: Call[] = [];
  const handler = createHandler({ supabaseAdmin: fakeAdmin([ENDING, ENDED], calls), cronSecret: 's', mailer: fakeMailer([], ['a@t.local']), coachSiteUrl: 'https://c' });
  const res = await handler(post('s'));
  assertEquals(await res.json(), { sent: 1, failed: 1 });
  assertEquals(calls.find((c) => c.name === 'unclaim_trial_email')?.args, { p_workspace: 'w1', p_kind: 'trial_ending', p_about: ENDING.about });
});

Deno.test('a database error is a 500', async () => {
  const handler = createHandler({ supabaseAdmin: fakeAdmin([], [], { message: 'down' }), cronSecret: 's', mailer: fakeMailer([]), coachSiteUrl: 'https://c' });
  assertEquals((await handler(post('s'))).status, 500);
});
