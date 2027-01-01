import { describe, expect, it, vi } from 'vitest';
import { sendSovaCard } from './send';

const WS = '0a000000-0000-4000-8000-000000000001';
const OTHER_WS = '0b000000-0000-4000-8000-000000000002';
const SAM = '1c000000-0000-4000-8000-000000000003';
const CONV = '3c000000-0000-4000-8000-00000000000c';
const MSG = '4d000000-0000-4000-8000-00000000000d';

// A fake client: no conversation yet in the Sova workspace, so the rpc makes (or finds) one; `madeIn` is the workspace
// that conversation really sits in.
function fake(madeIn: string, off: { data: string[] | null; error: unknown } = { data: [], error: null }) {
  const insert = vi.fn(() => Promise.resolve({ error: null }));
  const from = vi.fn((table: string) => {
    if (table === 'messages') return { insert };
    const q = {
      filters: {} as Record<string, string>,
      select: () => q,
      eq: (col: string, val: string) => ((q.filters[col] = val), q),
      maybeSingle: () =>
        Promise.resolve({
          data: q.filters.id === CONV && q.filters.workspace_id === madeIn ? { id: CONV } : null,
          error: null,
        }),
    };
    return q;
  });
  const rpc = vi.fn((fn: string) => Promise.resolve(fn === 'assistant_ids_off' ? off : { data: CONV, error: null }));
  return { supabase: { from, rpc } as never, insert };
}

describe('sendSovaCard', () => {
  it('sends into a conversation of the Sova workspace', async () => {
    const { supabase, insert } = fake(WS);
    expect(await sendSovaCard(supabase, WS, { clientId: SAM, body: 'Hi Sam', clientMsgId: MSG })).toBe('sent');
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it('never sends a draft for a client who switched Sova off, or when that can’t be checked', async () => {
    const off = fake(WS, { data: [SAM], error: null });
    expect(await sendSovaCard(off.supabase, WS, { clientId: SAM, body: 'Hi Sam', clientMsgId: MSG })).toBe('off');
    const down = fake(WS, { data: null, error: { code: '500' } });
    expect(await sendSovaCard(down.supabase, WS, { clientId: SAM, body: 'Hi Sam', clientMsgId: MSG })).toBe('failed');
    expect(off.insert).not.toHaveBeenCalled();
    expect(down.insert).not.toHaveBeenCalled();
  });

  it('never sends into a conversation of another workspace (the rpc picks the client’s first)', async () => {
    const { supabase, insert } = fake(OTHER_WS);
    expect(await sendSovaCard(supabase, WS, { clientId: SAM, body: 'Hi Sam', clientMsgId: MSG })).toBe('not_client');
    expect(insert).not.toHaveBeenCalled();
  });
});
