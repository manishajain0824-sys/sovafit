import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const report = vi.fn<() => Promise<unknown>>();
const message = vi.fn<() => Promise<unknown>>();
const requireCoach = vi.fn<() => Promise<unknown>>();
const reportServerError = vi.fn();
const eqCalls: Array<[string, unknown]> = [];
vi.mock('@/lib/auth', () => ({ requireCoach: () => requireCoach() }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: (e: unknown) => void reportServerError(e) }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () =>
    Promise.resolve({
      rpc: (...a: unknown[]) => rpc(...a) as Promise<unknown>,
      from: (table: string) => {
        const chain = {
          select: () => chain,
          eq: (col: string, val: unknown) => {
            eqCalls.push([`${table}.${col}`, val]);
            return chain;
          },
          maybeSingle: () => (table === 'chat_reports' ? report() : message()),
        };
        return chain;
      },
    }),
}));

import { loadReportEarlierWords } from './earlier-words';

const R = '00000000-0000-4000-8000-000000000001';
const M = '00000000-0000-4000-8000-0000000000aa';
const T = (hhmm: string) => `2026-12-24T${hhmm}:00.000Z`;
const reportRow = { id: R, group_message_id: M, target_body: 'reported words', created_at: T('17:35') };

beforeEach(() => {
  for (const f of [rpc, report, message, requireCoach, reportServerError]) f.mockReset();
  eqCalls.length = 0;
  requireCoach.mockResolvedValue({ userId: 'u', workspaceId: 'w1' });
  report.mockResolvedValue({ data: reportRow, error: null });
  rpc.mockResolvedValue({ data: [{ body: 'older words', replaced_at: T('17:40') }], error: null });
  message.mockResolvedValue({ data: { body: 'now words', sender_id: 's', deleted_at: null, deleted_by: null, edited_at: T('17:40') }, error: null });
});

describe('loadReportEarlierWords', () => {
  it('a person who is not a coach gets nothing: requireCoach throws before any read', async () => {
    requireCoach.mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(loadReportEarlierWords(R)).rejects.toThrow('NEXT_REDIRECT');
    expect(rpc).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });
  it('refuses a bad id without a read', async () => {
    await expect(loadReportEarlierWords('nope')).resolves.toEqual({ ok: false, code: 'request_invalid' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('asks only for a report of the coach own workspace; a report of another workspace looks like a failure', async () => {
    report.mockResolvedValue({ data: null, error: null });
    await expect(loadReportEarlierWords(R)).resolves.toEqual({ ok: false, code: 'report_earlier_words_failed' });
    expect(eqCalls).toContainEqual(['chat_reports.workspace_id', 'w1']);
    expect(rpc).not.toHaveBeenCalled();
  });
  it('a report made by a coach: the database refuses, and it looks like any failure', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Not allowed' } });
    await expect(loadReportEarlierWords(R)).resolves.toEqual({ ok: false, code: 'report_earlier_words_failed' });
  });
  it('a read error is a failure, and the error report carries no words or ids', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'older words reported words' } });
    await expect(loadReportEarlierWords(R)).resolves.toEqual({ ok: false, code: 'report_earlier_words_failed' });
    expect(reportServerError.mock.calls).toEqual([[{ code: 'report_earlier_words_failed', where: 'action:messages.loadReportEarlierWords' }]]);
  });
  it('an exception is a failure too', async () => {
    rpc.mockRejectedValue(new Error('boom'));
    await expect(loadReportEarlierWords(R)).resolves.toEqual({ ok: false, code: 'report_earlier_words_failed' });
  });
  it('a message that cannot be read is a failure', async () => {
    message.mockResolvedValue({ data: null, error: null });
    await expect(loadReportEarlierWords(R)).resolves.toEqual({ ok: false, code: 'report_earlier_words_failed' });
  });
  it('edited after the report: earlier versions, then the words in the chat now', async () => {
    const r = await loadReportEarlierWords(R);
    expect(r).toEqual({
      ok: true,
      rows: [
        { kind: 'until', at: T('17:40'), body: 'older words', asReported: false },
        { kind: 'now', at: null, body: 'now words', asReported: false },
      ],
    });
    expect(rpc).toHaveBeenCalledWith('chat_report_earlier_words', { p_report_id: R });
  });
  it('a deleted message gets the last version row and its current words are not used', async () => {
    rpc.mockResolvedValue({
      data: [
        { body: 'older words', replaced_at: T('17:40') },
        { body: 'last words', replaced_at: T('17:52') },
      ],
      error: null,
    });
    message.mockResolvedValue({ data: { body: '', sender_id: 's', deleted_at: T('17:52'), deleted_by: 's' }, error: null });
    const r = await loadReportEarlierWords(R);
    expect(r).toMatchObject({ ok: true, rows: [{ kind: 'until' }, { kind: 'lastDeleted', body: 'last words', at: T('17:52') }] });
  });
  it('a photo-only report given words later: the words in the chat now are listed as the one edit', async () => {
    report.mockResolvedValue({ data: { ...reportRow, target_body: '' }, error: null });
    rpc.mockResolvedValue({ data: [], error: null });
    message.mockResolvedValue({ data: { body: 'caption', sender_id: 's', deleted_at: null, deleted_by: null, edited_at: T('17:50') }, error: null });
    await expect(loadReportEarlierWords(R)).resolves.toEqual({ ok: true, rows: [{ kind: 'now', at: null, body: 'caption', asReported: false }] });
  });
  it('a removed message says removed', async () => {
    rpc.mockResolvedValue({ data: [{ body: 'last words', replaced_at: T('17:52') }], error: null });
    message.mockResolvedValue({ data: { body: '', sender_id: 's', deleted_at: T('17:52'), deleted_by: 'coach-id' }, error: null });
    await expect(loadReportEarlierWords(R)).resolves.toMatchObject({ rows: [{ kind: 'lastRemoved' }] });
  });
});
