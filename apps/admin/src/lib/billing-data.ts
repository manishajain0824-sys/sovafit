import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { fromJson } from '@/lib/admin-data';
import type { BillingRow } from '@/lib/billing';
import { roleAtLeast, type AdminRole } from '@/lib/roles';

/** Every workspace's billing (admin_billing_coaches), by workspace id. Billing is owner-only: any other role gets an empty map. */
export async function loadBillingByWorkspace(supabase: SupabaseClient<Database>, role: AdminRole): Promise<Map<string, BillingRow>> {
  if (!roleAtLeast(role, 'owner')) return new Map();
  const { data, error } = await supabase.rpc('admin_billing_coaches');
  if (error) throw new Error(`Could not load billing: ${error.message}`);
  return new Map(fromJson<BillingRow[]>(data).map((r) => [r.workspace_id, r]));
}
