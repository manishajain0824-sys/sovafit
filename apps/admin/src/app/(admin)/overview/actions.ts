'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin';
import { createServerSupabase } from '@/lib/supabase/server';

export type RunHealthState = 'idle' | 'ran' | 'recent';

/**
 * "Run now" on the Health card: runs the daily check again. The database ignores repeats within a minute and returns
 * the run it already has; when that happens this says 'recent' so the card can tell the person.
 */
export async function runHealthCheck(_prev: RunHealthState): Promise<RunHealthState> {
  void _prev; // the form state is only ever the last result
  await requireAdmin('support');
  const supabase = await createServerSupabase();
  const before = await supabase.rpc('admin_health_latest');
  const res = await supabase.rpc('admin_run_health_check');
  if (res.error) throw new Error(`Could not run the health check: ${res.error.message}`);
  const runAt = (j: unknown) => (j && typeof j === 'object' && 'run_at' in j ? String((j).run_at) : null);
  const ignored = !before.error && runAt(before.data) !== null && runAt(before.data) === runAt(res.data);
  revalidatePath('/overview');
  revalidatePath('/home/health');
  revalidatePath('/home/business');
  return ignored ? 'recent' : 'ran';
}
