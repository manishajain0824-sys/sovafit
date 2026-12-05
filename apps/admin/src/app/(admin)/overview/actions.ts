'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin';
import { createServerSupabase } from '@/lib/supabase/server';

/** "Run now" on the Health card: runs the daily check again (the database ignores repeats within a minute). */
export async function runHealthCheck(): Promise<void> {
  await requireAdmin('support');
  const supabase = await createServerSupabase();
  const res = await supabase.rpc('admin_run_health_check');
  if (res.error) throw new Error(`Could not run the health check: ${res.error.message}`);
  revalidatePath('/overview');
}
