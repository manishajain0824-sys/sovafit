import { assertEquals } from '@std/assert';
import { DEFAULT_PUSH_PREFS } from '@caltracker/shared';
import { loadMessagePreviews, planWithPreviews, type WantedPreviews } from './message-preview.ts';
import type { SenderRow, UserContext } from './plan.ts';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const C1 = '44444444-4444-4444-8444-444444444441';
const C2 = '44444444-4444-4444-8444-444444444442';
const noon = new Date('2026-11-09T12:01:00.000Z');
const night = new Date('2026-11-09T23:00:00.000Z');

const user = (prefs = {}): UserContext => ({ prefs: { ...DEFAULT_PUSH_PREFS, ...prefs }, timeZone: 'UTC', badge: 1, tokens: ['a'.repeat(64)] });
let n = 0;
const row = (userId: string, conv: string): SenderRow => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  userId,
  type: 'message',
  groupKey: `message:${conv}`,
  data: { actorName: 'Luca', conversationId: conv },
  createdAt: '2026-11-09T11:59:00.000Z',
  attempts: 0,
});

Deno.test('two clients in one batch each get their own text', async () => {
  const ctx = new Map([[U1, user()], [U2, user()]]);
  const { sends } = await planWithPreviews([row(U1, C1), row(U2, C2)], ctx, noon, (w: WantedPreviews) => {
    assertEquals([...w].sort(), [[C1, U1], [C2, U2]]);
    return Promise.resolve(new Map([[C1, { text: 'one', photos: 0 }], [C2, { text: 'two', photos: 0 }]]));
  });
  assertEquals(sends.map((s) => s.payload.body), ['one', 'two']);
});

Deno.test('a read that found nothing (or failed) falls back to the generic text', async () => {
  const { sends } = await planWithPreviews([row(U1, C1)], new Map([[U1, user()]]), noon, () => Promise.resolve(new Map()));
  assertEquals(sends[0]!.payload.body, 'Luca sent you a message.');
});

Deno.test('a skipped row never triggers a read', async () => {
  let reads = 0;
  const load = () => {
    reads++;
    return Promise.resolve(new Map());
  };
  const rows = [row(U1, C1), row(U2, C2)];
  // U1 has messages switched off; U2 is in quiet hours at 23:00 UTC; no device for a third.
  const ctx = new Map([
    [U1, user({ messages: false })],
    [U2, user({ quietEnabled: true, quietStart: '22:00', quietEnd: '07:00' })],
  ]);
  const r = await planWithPreviews(rows, ctx, night, load);
  assertEquals(r.sends, []);
  assertEquals(reads, 0);
});

Deno.test('a group chat push never reads message text and names no one', async () => {
  let reads = 0;
  const G = '55555555-5555-4555-8555-555555555555';
  const groupRow: SenderRow = {
    id: '00000000-0000-4000-8000-999999999999',
    userId: U1,
    type: 'group_message',
    groupKey: `group_message:${G}`,
    data: { groupId: G, groupName: 'Morning runners' },
    createdAt: '2026-11-09T11:59:00.000Z',
    attempts: 0,
  };
  const { sends } = await planWithPreviews([groupRow], new Map([[U1, { ...user(), builds: [19] }]]), noon, () => {
    reads++;
    return Promise.resolve(new Map());
  });
  assertEquals(reads, 0);
  assertEquals([sends[0]!.payload.title, sends[0]!.payload.body], ['Morning runners', 'New messages in Morning runners.']);
});

function fakeAdmin(calls: Array<Record<string, string>>, result: { data: unknown; error: { message: string } | null } | 'throw') {
  const q: Record<string, string> = {};
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: (_c: string, v: string) => ((q.conversation = v), chain),
    neq: (_c: string, v: string) => ((q.notSender = v), chain),
    order: () => chain,
    limit: () => {
      calls.push(q);
      return result === 'throw' ? Promise.reject(new Error('down')) : Promise.resolve(result);
    },
  };
  return { from: () => chain } as never;
}

Deno.test('the read excludes the client\'s own messages', async () => {
  const calls: Array<Record<string, string>> = [];
  const out = await loadMessagePreviews(fakeAdmin(calls, { data: [{ body: 'hi', image_paths: ['p'], deleted_at: null }], error: null }), new Map([[C1, U1]]), () => {});
  assertEquals(calls, [{ conversation: C1, notSender: U1 }]);
  assertEquals(out.get(C1), { text: 'hi', photos: 1 });
});

Deno.test('a newest message that was deleted meanwhile gives no preview: the push stays generic, never the message before it', async () => {
  const logged: unknown[] = [];
  const gone = { data: [{ body: 'This message was deleted', image_paths: [], deleted_at: '2026-11-09T12:00:30.000Z' }], error: null };
  const load = (w: WantedPreviews) => loadMessagePreviews(fakeAdmin([], gone), w, (_s, e) => logged.push(e));
  assertEquals((await load(new Map([[C1, U1]]))).size, 0);
  const { sends } = await planWithPreviews([row(U1, C1)], new Map([[U1, user()]]), noon, load);
  assertEquals(sends.map((s) => s.payload.body), ['Luca sent you a message.']);
  assertEquals(logged, []);
});

Deno.test('read failures are logged without text and give no preview', async () => {
  const logged: unknown[] = [];
  const log = (_s: string, e: unknown) => logged.push(e);
  assertEquals((await loadMessagePreviews(fakeAdmin([], { data: null, error: { message: 'boom' } }), new Map([[C1, U1]]), log)).size, 0);
  assertEquals((await loadMessagePreviews(fakeAdmin([], 'throw'), new Map([[C1, U1]]), log)).size, 0);
  assertEquals(logged.length, 2);
});
