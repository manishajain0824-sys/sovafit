'use server';

import { errorSummary } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// The coach's notifications (coach_notifications: a client logged or changed a metric value). Every action starts with
// requireCoach(); mark_coach_notifications_read marks only the caller's own rows.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Opening a client's Metrics tab marks that client's notifications read (their "New value" goes). Best effort: the
 * page never waits on it or shows an error; a failure is logged (no ids) and the next visit marks them again.
 */
export async function markClientMetricNotificationsRead(clientId: string): Promise<void> {
  await requireCoach();
  if (typeof clientId !== 'string' || !UUID.test(clientId)) return;
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('mark_coach_notifications_read', { p_client: clientId });
  if (error) console.warn(`[notifications] could not mark a client's notifications read: ${errorSummary(error)}`);
}
