import type { SupabaseClient } from '@supabase/supabase-js';
import { ASSISTANT_FEEDBACK_QUESTION_MAX, type AssistantFeedbackKind, type AssistantFeedbackReason, type Database, namesAnyOf } from '@caltracker/shared';
import type { SovaReads } from './tools';

// Thumbs on Sova's answers (drawing free-v1 screens 5 to 7; migration 20261231290000). Only the kind of answer, the
// thumb and the reason picked are sent; the question only when the coach ticked "Also share my question with
// Sovafit", and only with a thumbs down. Never the answer text or client data.

export type SovaFeedback = { kind: AssistantFeedbackKind; thumb: 'up' | 'down'; reason?: AssistantFeedbackReason | null; question?: string | null };

/**
 * May the coach be offered to share this question? Not when it names a client who switched Sova off, or the answer used
 * one's data. Asked when the thumb goes down, so a switch turned off since the answer counts. Not known: no. The
 * database leaves such a question out as well (migration 20270101020000).
 */
export async function mayShare(reads: Pick<SovaReads, 'off'>, question: string, clientIds: readonly string[]): Promise<boolean> {
  try {
    const off = await reads.off();
    return !namesAnyOf(question, off) && !off.some((c) => clientIds.includes(c.id));
  } catch {
    return false;
  }
}

export async function sendFeedback(supabase: SupabaseClient<Database>, workspaceId: string, f: SovaFeedback): Promise<boolean> {
  const down = f.thumb === 'down';
  const question = down ? f.question?.trim().slice(0, ASSISTANT_FEEDBACK_QUESTION_MAX) : '';
  try {
    const { error } = await supabase.rpc('assistant_send_feedback', {
      p_workspace: workspaceId,
      p_kind: f.kind,
      p_thumb: f.thumb,
      ...(down && f.reason ? { p_reason: f.reason } : {}),
      ...(question ? { p_question: question } : {}),
    });
    return !error;
  } catch {
    return false;
  }
}
