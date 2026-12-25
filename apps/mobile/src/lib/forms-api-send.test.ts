import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the server answered, in order: one entry per awaited call (the database error, the HTTP status, the rows).
type Reply = { error: { code?: string; message: string; hint?: string } | null; status: number; data?: unknown };
const replies: Reply[] = [];
const reportPaused = vi.fn();

vi.mock('./supabase', () => {
  const chain = (): Record<string, unknown> => {
    const b: Record<string, unknown> = {};
    for (const m of ['upsert', 'update', 'select', 'eq', 'neq', 'maybeSingle']) b[m] = () => b;
    // awaited like a PostgREST builder
    b.then = (ok: (r: Reply) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(replies.shift() ?? { error: null, status: 200, data: [] }).then(ok, bad);
    return b;
  };
  return { supabase: { from: () => chain() } };
});
vi.mock('./access', () => ({
  isPausedRefusal: (e: { code?: string; message?: string; hint?: string }) => e.code === 'PT429' && (e.message === 'client_paused' || e.hint === 'client_paused'),
  reportPausedRefusal: () => {
    reportPaused();
  },
}));

import { FormRefusedError } from './form-queue';
import { sendFormOp } from './forms-api';

const answer = { kind: 'answer', opId: 'o1', formId: 'f1', questionId: 'q1', value: { n: 1 } } as unknown as Parameters<typeof sendFormOp>[0];
const submit = { kind: 'submit', opId: 'o2', formId: 'f1' } as unknown as Parameters<typeof sendFormOp>[0];
const rls = { code: '42501', message: 'permission denied for table client_form_answers' };

/** 'sent', 'dropped' (a refusal: the queue deletes it) or 'kept' (any other error: the queue retries). */
async function outcome(op: Parameters<typeof sendFormOp>[0]): Promise<'sent' | 'dropped' | 'kept'> {
  try {
    await sendFormOp(op);
    return 'sent';
  } catch (e) {
    return e instanceof FormRefusedError ? 'dropped' : 'kept';
  }
}

describe('sending a queued form operation', () => {
  beforeEach(() => {
    replies.length = 0;
    reportPaused.mockClear();
  });

  it('keeps an answer on a server error (500)', async () => {
    replies.push({ error: { code: '', message: 'Internal Server Error' }, status: 500 });
    expect(await outcome(answer)).toBe('kept');
  });

  it('keeps an answer when the sign-in could not be refreshed: the request went out signed out (401 + 42501)', async () => {
    replies.push({ error: rls, status: 401 });
    expect(await outcome(answer)).toBe('kept');
  });

  it('keeps Send on that same signed-out answer, without asking whether the form was sent', async () => {
    replies.push({ error: rls, status: 401 });
    expect(await outcome(submit)).toBe('kept');
    expect(replies).toEqual([]);
  });

  it('keeps Send when the look-up after a refusal is itself signed out', async () => {
    replies.push({ error: rls, status: 403 }, { error: rls, status: 401 });
    expect(await outcome(submit)).toBe('kept');
  });

  it('drops an answer the server refuses while signed in (403 + 42501)', async () => {
    replies.push({ error: rls, status: 403 });
    expect(await outcome(answer)).toBe('dropped');
  });

  it('counts Send as done when the form is already sent (403 + 42501, then status submitted)', async () => {
    replies.push({ error: rls, status: 403 }, { error: null, status: 200, data: { status: 'submitted' } });
    expect(await outcome(submit)).toBe('sent');
  });

  it('keeps an answer while the coach has paused the account', async () => {
    replies.push({ error: { code: 'PT429', message: 'client_paused' }, status: 429 });
    expect(await outcome(answer)).toBe('kept');
    expect(reportPaused).toHaveBeenCalledTimes(1);
  });

  it('keeps an answer on a gateway page without a database code (403 or 404)', async () => {
    replies.push({ error: { message: '<html>Forbidden</html>' }, status: 403 });
    expect(await outcome(answer)).toBe('kept');
    replies.push({ error: { message: 'Not Found' }, status: 404 });
    expect(await outcome(answer)).toBe('kept');
  });

  it('sends when the server says yes', async () => {
    replies.push({ error: null, status: 201 });
    expect(await outcome(answer)).toBe('sent');
  });
});
