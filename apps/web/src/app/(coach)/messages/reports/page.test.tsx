import { beforeEach, describe, expect, it, vi } from 'vitest';

type Result = { data: unknown; error: unknown };
const tables: Record<string, Result> = {};
const rpc = vi.fn();
const selects: string[] = [];
let messageErrors: Array<{ code: string }> = [];
vi.mock('next/link', () => ({ default: () => null }));
vi.mock('@/components/ui', () => ({ Card: () => null, ParentLink: () => null, Button: () => null, ErrorText: () => null }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ userId: 'u', workspaceId: 'w' }) }));
vi.mock('@/lib/live-refresh', () => ({ renderTime: () => new Date('2026-12-24T20:00:00Z') }));
vi.mock('@/lib/page-titles', () => ({ pageTitle: () => ({}) }));
vi.mock('./report-actions', () => ({ ChatReportActions: () => null }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () =>
    Promise.resolve({
      rpc,
      from: (table: string) => {
        const chain: Record<string, unknown> = {
          select: (cols: string) => {
            if (table === 'group_messages') selects.push(cols);
            return chain;
          },
          eq: () => chain,
          in: () => chain,
          order: () => chain,
          limit: () => chain,
          then: (res: (v: Result) => void) => {
            if (table === 'group_messages' && messageErrors.length > 0) return res({ data: null, error: messageErrors.shift() });
            return res(tables[table] ?? { data: [], error: null });
          },
        };
        return chain;
      },
    }),
}));

import ChatReportsPage from './page';

const T = (hhmm: string) => `2026-12-24T${hhmm}:00.000Z`;
const report = (over: Record<string, unknown>) => ({
  id: 'r1', group_id: 'g1', group_message_id: 'm1', reporter_id: 'p1', target_author_id: 'a1', target_body: 'SECRET reported words',
  target_image_count: 0, reason: 'bullying', note: null, created_at: T('17:35'), resolved_at: null, resolution: null, ...over,
});

beforeEach(() => {
  rpc.mockReset();
  selects.length = 0;
  messageErrors = [];
  tables['profiles'] = { data: [{ id: 'p1', first_name: 'Priya', last_name: null }, { id: 'a1', first_name: 'Marco', last_name: null }], error: null };
  tables['group_chats'] = { data: [{ id: 'g1', name: 'Morning crew' }], error: null };
  tables['group_messages'] = { data: [{ id: 'm1', sender_id: 'a1', deleted_at: null, deleted_by: null, edited_at: T('17:40') }], error: null };
});

/** Everything the server sends the browser: the element tree with its props. */
const sent = async () => JSON.stringify(await ChatReportsPage());

describe('Reports page, first page data', () => {
  it('carries the line and the number, and no earlier or current words', async () => {
    tables['chat_reports'] = { data: [report({})], error: null };
    rpc.mockResolvedValue({ data: [{ body: 'SECRET older words', replaced_at: T('17:20') }, { body: 'SECRET newer words', replaced_at: T('17:50') }], error: null });
    const out = await sent();
    expect(out).toContain('Edited 2 times, also after the report');
    expect(out).not.toContain('older words');
    expect(out).not.toContain('newer words');
    // The reported words stay in the card, as before.
    expect(out).toContain('SECRET reported words');
    expect(out).toContain('"label":"Edited 2 times, also after the report"');
  });
  it('a message a coach already removed: says so, with only Mark as handled and no link to it', async () => {
    tables['chat_reports'] = { data: [report({})], error: null };
    tables['group_messages'] = { data: [{ id: 'm1', sender_id: 'a1', deleted_at: T('18:00'), deleted_by: 'u', edited_at: null }], error: null };
    let out = await sent();
    expect(out).toContain('This message was already removed.');
    expect(out).toContain('"handledOnly":true');
    expect(out).not.toContain('Open the group');
    expect(out).not.toContain('deleted this message.');
    tables['group_messages'] = { data: [{ id: 'm1', sender_id: 'a1', deleted_at: null, deleted_by: null, edited_at: null }], error: null };
    out = await sent();
    expect(out).not.toContain('already removed');
    expect(out).toContain('"handledOnly":false');
    expect(out).toContain('Open the group');
  });
  it('a failed read says just Edited', async () => {
    tables['chat_reports'] = { data: [report({})], error: null };
    rpc.mockResolvedValue({ data: null, error: { code: 'XX000' } });
    expect(await sent()).toContain('"label":"Edited"');
  });
  it('no line: never edited, a coach-made report, or versions gone', async () => {
    tables['chat_reports'] = { data: [report({})], error: null };
    tables['group_messages'] = { data: [{ id: 'm1', sender_id: 'a1', deleted_at: null, deleted_by: null, edited_at: null }], error: null };
    expect(await sent()).not.toContain('"label":"Edited');
    tables['group_messages'] = { data: [{ id: 'm1', sender_id: 'a1', deleted_at: null, deleted_by: null, edited_at: T('17:40') }], error: null };
    rpc.mockResolvedValue({ data: null, error: { code: '42501' } });
    expect(await sent()).not.toContain('"label":"Edited');
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await sent()).not.toContain('"label":"Edited');
  });
  it('photo wording: 1 photo, 3 photos, and the drawn sentence for a deleted photo-only message', async () => {
    tables['group_messages'] = { data: [{ id: 'm1', sender_id: 'a1', deleted_at: T('18:00'), deleted_by: 'a1', edited_at: null }], error: null };
    tables['chat_reports'] = { data: [report({ target_body: '', target_image_count: 1 })], error: null };
    let out = await sent();
    expect(out).toContain('1 photo');
    expect(out).not.toContain('photo(s)');
    expect(out).toContain('It was a photo without words, and reports don’t keep photos.');
    tables['chat_reports'] = { data: [report({ target_body: null, target_image_count: 3 })], error: null };
    out = await sent();
    expect(out).toContain('3 photos');
    expect(out).toContain('It was 3 photos without words, and reports don’t keep photos.');
  });
  it('a database without edited_at (42703): reads again without it, no edited line, the page works as before', async () => {
    tables['chat_reports'] = { data: [report({})], error: null };
    messageErrors = [{ code: '42703' }];
    const out = await sent();
    expect(selects).toHaveLength(2);
    expect(selects[0]).toContain('edited_at');
    expect(selects[1]).not.toContain('edited_at');
    expect(out).toContain('SECRET reported words');
    expect(out).not.toContain('"label":"Edited');
    expect(rpc).not.toHaveBeenCalled();
  });
  it('any other error reading the messages still throws', async () => {
    tables['chat_reports'] = { data: [report({})], error: null };
    messageErrors = [{ code: '57014' }];
    await expect(ChatReportsPage()).rejects.toThrow('Could not load reported messages');
  });
  it('photo reported, words added later, then deleted: the plain sentence, no "without words"', async () => {
    tables['group_messages'] = { data: [{ id: 'm1', sender_id: 'a1', deleted_at: T('18:00'), deleted_by: 'a1', edited_at: T('17:50') }], error: null };
    tables['chat_reports'] = { data: [report({ target_body: '', target_image_count: 1 })], error: null };
    rpc.mockResolvedValue({ data: [{ body: 'SECRET kept caption', replaced_at: T('18:00') }], error: null });
    const out = await sent();
    expect(out).toContain('Edited once, after the report');
    expect(out).not.toContain('without words');
    expect(out).not.toContain('kept caption');
    expect(out).toContain('It’s gone from the chat.');
  });
  it('a coach-made photo report edited later: no line and no "without words"', async () => {
    tables['group_messages'] = { data: [{ id: 'm1', sender_id: 'a1', deleted_at: T('18:00'), deleted_by: 'a1', edited_at: T('17:50') }], error: null };
    tables['chat_reports'] = { data: [report({ target_body: '', target_image_count: 1 })], error: null };
    rpc.mockResolvedValue({ data: null, error: { code: '42501' } });
    const out = await sent();
    expect(out).not.toContain('"label":"Edited');
    expect(out).not.toContain('without words');
  });
});
