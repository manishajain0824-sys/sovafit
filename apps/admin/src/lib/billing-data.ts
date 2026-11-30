import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { fromJson } from '@/lib/admin-data';
import type { BillingRow } from '@/lib/billing';

/** Every workspace's billing (admin_billing_coaches), by workspace id. */
export async function loadBillingByWorkspace(supabase: SupabaseClient<Database>): Promise<Map<string, BillingRow>> {
  const { data, error } = await supabase.rpc('admin_billing_coaches');
  if (error) throw new Error(`Could not load billing: ${error.message}`);
  return new Map(fromJson<BillingRow[]>(data).map((r) => [r.workspace_id, r]));
}
