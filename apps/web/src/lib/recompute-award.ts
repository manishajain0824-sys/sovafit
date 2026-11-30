import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { errorSummary } from '@/lib/error-summary';

/**
 * Asks the award-workout function to work a log's personal bests, totals and streak out again after a coach
 * correction. It never rolls and never takes a sticker away: a workout keeps the sticker it was given, and one with
 * none may get its animal once the volume reaches one (never a second sticker for a workout under the one-sticker rule;
 * a workout finished before that rule keeps the old one, so nothing it earned changes). The correction is already
 * saved, so a failure here is logged and swallowed: the hourly catch-up and the client's next workout bring the
 * numbers right. A removed client answers 403 not_a_client, which is expected and silent.
 */
export async function recomputeAward(supabase: SupabaseClient<Database>, logId: string): Promise<void> {
  try {
    const result = (await supabase.functions.invoke('award-workout', { body: { logId, recompute: true } })) as {
      error: (Error & { context?: unknown }) | null;
    };
    const error = result.error;
    if (!error) return;
    const response = error.context;
    if (response instanceof Response && response.status === 403) {
      const body = (await response.clone().json().catch(() => null)) as { hint?: string } | null;
      if (body?.hint === 'not_a_client') return;
    }
    console.error('recomputeAward failed', errorSummary(error));
  } catch (err) {
    console.error('recomputeAward failed', errorSummary(err));
  }
}
