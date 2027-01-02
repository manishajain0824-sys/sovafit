import { assertEquals, assertStringIncludes } from '@std/assert';
import { createHandler } from './index.ts';

function setup(opts: { sendFails?: boolean } = {}) {
  const sent: { subject: string; text: string }[] = [];
  const handler = createHandler({
    secret: 's3cret',
    send: (m) => {
      if (opts.sendFails) return Promise.reject(new Error('resend down'));
      sent.push(m);
      return Promise.resolve();
    },
  });
  const post = (body: unknown, secret: string | null = 's3cret', method = 'POST') =>
    handler(new Request('http://x/', { method, headers: secret === null ? {} : { 'x-health-alert-secret': secret }, body: method === 'POST' ? JSON.stringify(body) : undefined }));
  return { sent, post };
}

const alerts = { alerts: [{ key: 'auth_email_limit', detail: { last_hour: 11 } }, { key: 'health_fail', detail: { checks: ['cron_jobs'] } }] };

Deno.test('refuses a wrong or missing secret, and anything but POST', async () => {
  const { sent, post } = setup();
  assertEquals((await post(alerts, 'nope')).status, 401);
  assertEquals((await post(alerts, null)).status, 401);
  assertEquals((await post(alerts, 's3cret', 'GET')).status, 405);
  assertEquals(sent.length, 0);
});

Deno.test('sends one email naming every problem', async () => {
  const { sent, post } = setup();
  assertEquals((await post(alerts)).status, 200);
  assertEquals(sent.length, 1);
  assertStringIncludes(sent[0]!.subject, 'Sovafit alert');
  assertStringIncludes(sent[0]!.text, '11 sign-in emails');
  assertStringIncludes(sent[0]!.text, 'cron_jobs');
});

Deno.test('only known problems are written into the email', async () => {
  const { sent, post } = setup();
  assertEquals((await post({ alerts: [{ key: 'someone@example.com', detail: {} }] })).status, 400);
  assertEquals((await post({ alerts: [{ key: 'health_fail', detail: { checks: ['<a href=x>'] } }] })).status, 200);
  assertEquals(sent.length, 1);
  assertEquals(sent[0]!.text.includes('<a'), false);
});

Deno.test('says so when the email could not be sent', async () => {
  const { post } = setup({ sendFails: true });
  assertEquals((await post(alerts)).status, 502);
});
