import type { SupabaseClient } from '@supabase/supabase-js';
import type { MessagePreview } from '@caltracker/shared';
import { planBatch, type PlannedSend, type FinishResult, type SenderRow, type UserContext } from './plan.ts';

/** The conversations whose coach message text we may need: conversation id -> the client who receives it. */
export type WantedPreviews = ReadonlyMap<string, string>;
export type PreviewLoader = (wanted: WantedPreviews) => Promise<Map<string, MessagePreview>>;

/**
 * Plans the batch, then reads message text only for the message groups that will actually send (rows that are
 * disabled, expired, deferred by quiet hours or have no device never load text), and plans again with it.
 */
export async function planWithPreviews(
  rows: readonly SenderRow[],
  ctx: ReadonlyMap<string, UserContext>,
  now: Date,
  load: PreviewLoader,
): Promise<{ results: FinishResult[]; sends: PlannedSend[] }> {
  const first = planBatch(rows, ctx, now);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const wanted = new Map<string, string>();
  for (const send of first.sends) {
    if (send.payload.type !== 'message') continue;
    const r = byId.get(send.ids[0]!);
    const conversationId = (r?.data as { conversationId?: unknown } | null)?.conversationId;
    if (r && typeof conversationId === 'string') wanted.set(conversationId, r.userId);
  }
  if (wanted.size === 0) return first;
  return planBatch(rows, ctx, now, await load(wanted));
}

/**
 * The newest message the coach sent into each conversation (text and photo count). Read at send time, never stored or
 * logged. A failed read just means the generic text for that conversation, and so does a newest message the coach has
 * deleted since the push was queued: the one before it isn't news.
 */
export async function loadMessagePreviews(
  admin: SupabaseClient,
  wanted: WantedPreviews,
  logFailure: (step: string, err: unknown) => void,
): Promise<Map<string, MessagePreview>> {
  const out = new Map<string, MessagePreview>();
  await Promise.all(
    [...wanted].map(async ([conversationId, clientId]) => {
      try {
        const { data, error } = await admin
          .from('messages')
          .select('body, image_paths, deleted_at')
          .eq('conversation_id', conversationId)
          .neq('sender_id', clientId)
          .order('created_at', { ascending: false })
          .limit(1);
        if (error) {
          logFailure('message preview', { message: error.message });
          return;
        }
        const m = (data ?? [])[0] as { body: string | null; image_paths: string[] | null; deleted_at: string | null } | undefined;
        if (m && m.deleted_at === null) out.set(conversationId, { text: m.body ?? '', photos: m.image_paths?.length ?? 0 });
      } catch (e) {
        logFailure('message preview', e);
      }
    }),
  );
  return out;
}
