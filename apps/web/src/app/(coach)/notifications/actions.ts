'use server';

import { errorSummary } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// The coach's notifications (coach_notifications: a client logged or changed a metric value). Every action starts with
// requireCoach(); mark_coach_notifications_read marks only the caller's own rows, and only in the workspace the coach is
// working in (requireCoach's workspaceId): another workspace's lines stay unread there.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Opening a client's Metrics tab marks that client's notifications read (their "New value" goes). Best effort: the
 * page never waits on it or shows an error; a failure is logged (no ids) and the next visit marks them again.
 */
export async function markClientMetricNotificationsRead(clientId: string): Promise<void> {
  const { workspaceId } = await requireCoach();
  if (typeof clientId !== 'string' || !UUID.test(clientId)) return;
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('mark_coach_notifications_read', { p_client: clientId, p_workspace: workspaceId });
  if (error) console.warn(`[notifications] could not mark a client's notifications read: ${errorSummary(error)}`);
}

/** Tapping a line in the bell marks that line read. Best effort, like opening Metrics (logged, never shown). */
export async function markNotificationRead(id: string): Promise<void> {
  const { workspaceId } = await requireCoach();
  if (typeof id !== 'string' || !UUID.test(id)) return;
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('mark_coach_notifications_read', { p_ids: [id], p_workspace: workspaceId });
  if (error) console.warn(`[notifications] could not mark a notification read: ${errorSummary(error)}`);
}

/** "Mark all read": every unread line of this coach in the active workspace. Throws on failure, so the bell can say so. */
export async function markAllNotificationsRead(): Promise<void> {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('mark_coach_notifications_read', { p_workspace: workspaceId });
  if (error) {
    console.warn(`[notifications] could not mark all notifications read: ${errorSummary(error)}`);
    throw new Error('mark_all_failed');
  }
}
