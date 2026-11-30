import { assertEquals, assertRejects } from '@std/assert';
import { RESERVE_ATTEMPTS, reserveSeat, type ReserveArgs, type RpcClient } from './seat.ts';

const ARGS: ReserveArgs = {
  p_ws: 'ws', p_email: 'a@x.com', p_token_hash: 'h', p_expires_at: '2026-12-14T00:00:00Z',
  p_first_name: 'A', p_last_name: '', p_created_by: 'coach', p_expect_sent_at: null,
};

function fake(answers: { data: unknown; error: { code?: string; message?: string; details?: string } | null }[]) {
  const calls: Record<string, unknown>[] = [];
  const client: RpcClient = {
    rpc(fn, args) {
      assertEquals(fn, 'reserve_invite_seat');
      calls.push(args);
      return Promise.resolve(answers[Math.min(calls.length - 1, answers.length - 1)]!);
    },
  };
  return { client, calls };
}
const noWait = () => Promise.resolve();

Deno.test('written: returns the id and always asks for the compare-and-swap', async () => {
  const { client, calls } = fake([{ data: 'inv-1', error: null }]);
  assertEquals(await reserveSeat(client, ARGS, noWait), { kind: 'written', id: 'inv-1' });
  assertEquals(calls[0]!.p_cas, true);
  assertEquals(calls[0]!.p_expect_sent_at, null);
});

Deno.test('lost: null from the database means another send won', async () => {
  const { client } = fake([{ data: null, error: null }]);
  assertEquals(await reserveSeat(client, ARGS, noWait), { kind: 'lost' });
});

Deno.test('client_limit: the plain-words message with the limit from the detail', async () => {
  const { client } = fake([{ data: null, error: { code: 'PT429', message: 'client_limit',
    details: 'This workspace can have at most 15 active clients and open invites.' } }]);
  assertEquals(await reserveSeat(client, ARGS, noWait), {
    kind: 'limit',
    message: 'Your plan allows 15 clients. Upgrade, remove a client or cancel an invite to free a seat.',
  });
});

Deno.test('40001 (row locked by a concurrent accept) is retried, then succeeds', async () => {
  const waits: number[] = [];
  const { client, calls } = fake([
    { data: null, error: { code: '40001', message: 'invite is being changed, try again' } },
    { data: 'inv-2', error: null },
  ]);
  assertEquals(await reserveSeat(client, ARGS, (ms) => { waits.push(ms); return Promise.resolve(); }), { kind: 'written', id: 'inv-2' });
  assertEquals(calls.length, 2);
  assertEquals(waits, [50]);
});

Deno.test('40001 every time gives up after the last attempt', async () => {
  const { client, calls } = fake([{ data: null, error: { code: '40001', message: 'invite is being changed, try again' } }]);
  await assertRejects(() => reserveSeat(client, ARGS, noWait));
  assertEquals(calls.length, RESERVE_ATTEMPTS);
});

Deno.test('any other error is thrown at once', async () => {
  const { client, calls } = fake([{ data: null, error: { code: '23514', message: 'check' } }]);
  await assertRejects(() => reserveSeat(client, ARGS, noWait));
  assertEquals(calls.length, 1);
});
