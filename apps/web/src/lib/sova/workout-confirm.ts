import type { SupabaseClient } from '@supabase/supabase-js';
import { WorkoutDoc, type Database } from '@caltracker/shared';
import type { ConfirmOutcome, WorkoutConfirm } from './workout-cards';

// The workout card's one write: save the workout to the library and give it to the chosen clients, all or nothing,
// with the coach's own sign-in. Only the Confirm button's click handler calls this (components/sova/workout-confirm-card.tsx;
// sova-imports.test.ts checks the import graph). The database checks everything again (assistant_create_workout): whose
// clients and exercises these are, that no one switched Sova off, and the day. No AI call and no question count here.

type Args = Database['public']['Functions']['assistant_create_workout']['Args'];

export async function confirmSovaWorkout(supabase: SupabaseClient<Database>, workspaceId: string, card: WorkoutConfirm): Promise<ConfirmOutcome> {
  const doc = WorkoutDoc.safeParse(card.doc);
  if (!doc.success || card.targets.length === 0) return { kind: 'failed' };
  try {
    const { data, error } = await supabase.rpc('assistant_create_workout', {
      p_workspace: workspaceId,
      p_doc: doc.data as unknown as Args['p_doc'],
      // The generated type does not know that a date may be null (any day).
      p_date: card.date as Args['p_date'],
      p_targets: card.targets.map((t) => ({ client_id: t.clientId, new_id: t.newId })),
    });
    // A database refusal has a five-character code; anything else never got an answer.
    if (error) return /^[0-9A-Z]{5}$/.test(error.code ?? '') ? { kind: 'failed', ...(error.hint === 'past_day' ? { why: 'past_day' as const } : {}) } : { kind: 'unknown' };
    const out = data as { status?: unknown; off?: unknown } | null;
    if (out?.status === 'assigned') return { kind: 'assigned' };
    if (out?.status === 'off' && Array.isArray(out.off)) return { kind: 'off', clientIds: out.off.filter((x): x is string => typeof x === 'string') };
    return { kind: 'unknown' };
  } catch {
    return { kind: 'unknown' };
  }
}
