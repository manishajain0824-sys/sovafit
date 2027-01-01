import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, IsoDate } from '@caltracker/shared';
import type { MealAssign, MealOutcome } from './meal-cards';

// The meal plan cards' two writes, with the coach's own sign-in and no AI call or question count: save a plan and give
// it to the chosen clients, all or nothing; and end one client's plan. Only the Confirm buttons' click handlers call
// them (components/sova/meal-confirm-card.tsx, meal-end-card.tsx; sova-imports.test.ts checks the import graph). The
// database checks everything again: whose clients and recipes these are, that no one switched Sova off, that the
// clients' plans, notes and lowest calories are still what the card showed, and the day.

type Args = Database['public']['Functions']['assistant_assign_meal_plan']['Args'];
type Refusal = { code?: string; hint?: string };
/** A database refusal has a five-character code; anything else never got an answer. */
const refused = (e: Refusal): { kind: 'failed'; why?: 'past_day' } | { kind: 'unknown' } =>
  /^[0-9A-Z]{5}$/.test(e.code ?? '') ? { kind: 'failed', ...(e.hint === 'past_day' ? { why: 'past_day' as const } : {}) } : { kind: 'unknown' };
const ids = (v: unknown): string[] | null => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null);

export async function confirmSovaMealPlan(supabase: SupabaseClient<Database>, workspaceId: string, card: MealAssign): Promise<MealOutcome> {
  if (card.clients.length === 0) return { kind: 'failed' };
  try {
    const { data, error } = await supabase.rpc('assistant_assign_meal_plan', {
      p_workspace: workspaceId,
      p_plan: card.plan as Args['p_plan'],
      p_clients: card.clients.map((c) => ({ client_id: c.clientId, mark: c.mark })),
      p_starts_on: card.start,
      p_weeks: card.weeks,
    });
    if (error) return refused(error);
    const out = data as { status?: unknown; off?: unknown; changed?: unknown } | null;
    const [off, changed] = [ids(out?.off), ids(out?.changed)];
    if (out?.status === 'assigned') return { kind: 'assigned' };
    if (out?.status === 'off' && off) return { kind: 'off', clientIds: off };
    if (out?.status === 'changed' && changed) return { kind: 'changed', clientIds: changed };
    return { kind: 'unknown' };
  } catch {
    return { kind: 'unknown' };
  }
}

export type EndOutcome = 'ended' | 'off' | 'failed' | 'unknown';
export async function endSovaMealPlan(supabase: SupabaseClient<Database>, workspaceId: string, end: { clientId: string; assignmentId: string; lastDay: IsoDate }): Promise<EndOutcome> {
  try {
    const { data, error } = await supabase.rpc('assistant_end_meal_plan', { p_workspace: workspaceId, p_client: end.clientId, p_assignment: end.assignmentId, p_last_day: end.lastDay });
    if (error) return refused(error).kind;
    const status = (data as { status?: unknown } | null)?.status;
    return status === 'ended' || status === 'off' ? status : 'unknown';
  } catch {
    return 'unknown';
  }
}
