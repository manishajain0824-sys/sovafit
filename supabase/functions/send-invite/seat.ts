import { clientLimitMessage, limitFromDetail } from '@caltracker/shared';

// Writes an invite through public.reserve_invite_seat (20261130060000): insert, rotate or re-activate in one place,
// with the workspace's seat check (only while billing is enforced) and send-invite's compare-and-swap on sent_at.

export type ReserveArgs = {
  p_ws: string;
  p_email: string;
  p_token_hash: string;
  p_expires_at: string;
  p_first_name: string;
  p_last_name: string;
  p_created_by: string;
  /** The invite's sent_at as read before (null = there was none). The write happens only if nothing changed since. */
  p_expect_sent_at: string | null;
};

export type ReserveResult =
  | { kind: 'written'; id: string }
  /** Another send changed the invite first (or it was accepted): nothing written, its link is the good one. */
  | { kind: 'lost' }
  /** No seat left on the coach's plan: nothing written. */
  | { kind: 'limit'; message: string };

type RpcError = { code?: string; message?: string; details?: string | null };
export type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError | null }>;
};

/** Tries this many times on SQLSTATE 40001 (the invite row was locked by a concurrent accept; must-do 12). */
export const RESERVE_ATTEMPTS = 3;

export async function reserveSeat(
  admin: RpcClient,
  args: ReserveArgs,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<ReserveResult> {
  for (let attempt = 1; ; attempt++) {
    const { data, error } = await admin.rpc('reserve_invite_seat', { ...args, p_cas: true });
    if (!error) return typeof data === 'string' ? { kind: 'written', id: data } : { kind: 'lost' };
    if (error.code === 'PT429' && error.message === 'client_limit') {
      return { kind: 'limit', message: clientLimitMessage(limitFromDetail(error.details)) };
    }
    if (error.code === '40001' && attempt < RESERVE_ATTEMPTS) {
      await wait(50 * attempt);
      continue;
    }
    throw Object.assign(new Error(error.message ?? 'reserve_invite_seat failed'), { code: error.code });
  }
}
