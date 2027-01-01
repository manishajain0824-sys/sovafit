import type { SupabaseClient } from '@supabase/supabase-js';
import { assistantTool, sendMessageActionInput, type Database, type SendMessageToolArgs } from '@caltracker/shared';

// The one write Sova can lead to: a message to one client, sent with the coach's own sign-in (RLS lets a coach post
// only to a conversation of a current client of their workspace; the sender is always the caller). Only the Confirm
// button's click handler calls this (components/sova/confirm-card.tsx; sova-imports.test.ts checks the import graph).
// The recipient is the card's fixed client id, scoped to the Sova workspace; the message id is made once when the card
// is drawn, so a double click or a retry stores one message.

type Db = SupabaseClient<Database>;
export type SendOutcome = 'sent' | 'not_client' | 'off' | 'failed';

export async function sendSovaCard(supabase: Db, workspaceId: string, card: { clientId: string; body: string; clientMsgId: string }): Promise<SendOutcome> {
  const parsed = assistantTool('send_message')!.args.safeParse({ client_id: card.clientId, body: card.body });
  if (!parsed.success) return 'failed';
  const args = parsed.data as SendMessageToolArgs;
  // The client may have switched the assistant off after the card was drawn: its draft is then not sent.
  const off = await supabase.rpc('assistant_ids_off', { p_workspace: workspaceId, p_ids: [args.client_id] });
  if (off.error || !Array.isArray(off.data)) return 'failed';
  if (off.data.length > 0) return 'off';
  const found = await supabase.from('conversations').select('id').eq('workspace_id', workspaceId).eq('client_id', args.client_id).maybeSingle();
  if (found.error) return 'failed';
  let conversationId = found.data?.id ?? null;
  if (!conversationId) {
    const made = await supabase.rpc('get_or_create_conversation', { p_client_id: args.client_id });
    if (made.error || typeof made.data !== 'string') return made.error?.code === '42501' ? 'not_client' : 'failed';
    // The rpc picks the client's first workspace, which for a client of two coaches may not be the Sova one: send only
    // into a conversation that sits in the Sova workspace.
    const inWs = await supabase.from('conversations').select('id').eq('id', made.data).eq('workspace_id', workspaceId).maybeSingle();
    if (inWs.error) return 'failed';
    if (!inWs.data) return 'not_client';
    conversationId = made.data;
  }
  const row = sendMessageActionInput(args, { conversationId, clientMsgId: card.clientMsgId });
  // workspace_id is set by a trigger from the conversation (no caller may set it), so the narrow row is cast.
  const { error } = await supabase.from('messages').insert(row as Database['public']['Tables']['messages']['Insert']);
  if (!error || error.code === '23505') return 'sent'; // 23505: stored by an earlier try of this same card
  if (error.code === '42501') return 'not_client';
  return 'failed';
}
