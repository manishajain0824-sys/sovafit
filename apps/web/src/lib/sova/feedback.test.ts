import { describe, expect, it, vi } from 'vitest';
import { mayShare, sendFeedback } from './feedback';

const WS = '0a000000-0000-4000-8000-000000000001';
const fake = (error: unknown = null) => {
  const rpc = vi.fn().mockResolvedValue({ data: null, error });
  return { rpc, db: { rpc } as unknown as Parameters<typeof sendFeedback>[0] };
};

describe('sendFeedback (assistant_send_feedback)', () => {
  it('a thumbs up sends the kind and the thumb only', async () => {
    const { rpc, db } = fake();
    expect(await sendFeedback(db, WS, { kind: 'who_needs_me', thumb: 'up', reason: 'wrong_answer', question: 'Who needs me today?' })).toBe(true);
    expect(rpc).toHaveBeenCalledWith('assistant_send_feedback', { p_workspace: WS, p_kind: 'who_needs_me', p_thumb: 'up' });
  });

  it('a thumbs down adds the reason, and the question only when shared, cut to the cap', async () => {
    const { rpc, db } = fake();
    await sendFeedback(db, WS, { kind: 'ai', thumb: 'down', reason: 'not_what_i_asked' });
    expect(rpc).toHaveBeenLastCalledWith('assistant_send_feedback', { p_workspace: WS, p_kind: 'ai', p_thumb: 'down', p_reason: 'not_what_i_asked' });
    await sendFeedback(db, WS, { kind: 'where', thumb: 'down', question: `  ${'x'.repeat(3000)} ` });
    const args = rpc.mock.lastCall![1] as { p_question: string; p_reason?: string };
    expect(args.p_question).toHaveLength(2000);
    expect(args.p_reason).toBeUndefined();
  });

  it('says when it failed', async () => {
    expect(await sendFeedback(fake({ message: 'rate_limited' }).db, WS, { kind: 'can', thumb: 'up' })).toBe(false);
    const { db, rpc } = fake();
    rpc.mockRejectedValue(new Error('offline'));
    expect(await sendFeedback(db, WS, { kind: 'can', thumb: 'up' })).toBe(false);
  });
});

describe('mayShare', () => {
  const reads = { off: () => Promise.resolve([{ id: 'maya', name: 'Maya Torres' }]) };
  it('not when the question names a client who switched Sova off, or the answer used one', async () => {
    expect(await mayShare(reads, 'How is Maya doing?', [])).toBe(false);
    expect(await mayShare(reads, 'And her week?', ['maya'])).toBe(false);
    expect(await mayShare(reads, 'How is Jordan doing?', ['jordan'])).toBe(true);
  });
  it('not when that can’t be read', async () => {
    expect(await mayShare({ off: () => Promise.reject(new Error('off')) }, 'Hi', [])).toBe(false);
  });
});
