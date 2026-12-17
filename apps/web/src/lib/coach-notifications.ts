import type { SupabaseClient } from '@supabase/supabase-js';
import {
  coachNotificationLine,
  goalChangeSummary,
  handBackRequestHref,
  handBackRequestLine,
  HAND_BACK_REQUEST,
  customMetricDefinition,
  isCustomMetricKey,
  isMetricKey,
  notificationWhen,
  WORKOUT_SWAPPED,
  workoutSwappedHref,
  workoutSwappedLine,
  type CoachNotificationKind,
  type CustomMetricRecord,
  type Database,
  type MetricRef,
} from '@caltracker/shared';
import { coachUnits } from '@/lib/coach-units';
import { draftBellLine, draftHref, insightBellLine, insightHref } from '@/lib/insights';
import { initials } from '@/app/(coach)/clients/avatar';

// The coach's bell (coach_notifications, migration 20261203100300): a client typed in or changed a metric value. All
// reads run with the coach's own token, so RLS keeps them to the coach's own lines; the server layout and the browser
// (the bell's list, its live count) share these.

type Db = SupabaseClient<Database>;

/** One line of the bell's list. */
export type CoachNotificationItem = {
  id: string;
  clientId: string;
  clientFirstName: string;
  initials: string;
  /** "Maya logged Hips 38.2 in" (in the coach's units). */
  line: string;
  /** Where the line leads: the client's Metrics, or for a hand-back request the session. */
  href: string;
  /** "2h ago", "Yesterday", "Fri 27 Nov". */
  when: string;
  unread: boolean;
  /** A client's nutrition goal change (N1): old → new lines, their note, and whether it still waits for Keep / Restore. */
  goal?: { changeId: string; summary: string[]; note: string; pending: boolean; /** What Restore puts back (the coach's newest calories); null: nothing to restore. */ restoreKcal: number | null };
};

/** The coach's unread lines in the workspace they are working in (the bell's badge). */
export async function loadNotificationCount(supabase: Db, userId: string, workspaceId: string): Promise<number> {
  const { count, error } = await supabase
    .from('coach_notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_id', userId)
    .eq('workspace_id', workspaceId)
    .is('read_at', null);
  if (error) throw new Error(`Could not count notifications: ${error.message}`);
  return count ?? 0;
}

/**
 * The newest `limit` lines of the workspace the coach is working in (another workspace's clients would open nothing),
 * newest first. Names come from the clients' profiles, a coach's own metric's name from
 * custom_metrics (a line whose metric is gone or unknown is left out), values show in the coach's units. `timeZone` is
 * the coach's (pass it on a server: it runs in UTC).
 */
export async function loadNotifications(
  supabase: Db,
  userId: string,
  workspaceId: string,
  limit = 30,
  { now = new Date(), timeZone }: { now?: Date; timeZone?: string | undefined } = {},
): Promise<CoachNotificationItem[]> {
  const [rows, me] = await Promise.all([
    supabase
      .from('coach_notifications')
      .select('id, client_id, kind, metric_key, value, log_id, workout_id, swap_name, goal_change_id, insight_id, draft_id, created_at, read_at')
      .eq('recipient_id', userId)
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(limit),
    supabase.from('profiles').select('units').eq('id', userId).maybeSingle(),
  ]);
  if (rows.error) throw new Error(`Could not load notifications: ${rows.error.message}`);
  if (rows.data.length === 0) return [];
  const { units } = coachUnits(me.data);

  const clientIds = [...new Set(rows.data.map((r) => r.client_id))];
  const customIds = [...new Set(rows.data.flatMap((r) => (r.metric_key && isCustomMetricKey(r.metric_key) ? [r.metric_key.slice('custom:'.length)] : [])))];
  const logIds = [...new Set(rows.data.flatMap((r) => (r.kind === HAND_BACK_REQUEST && r.log_id ? [r.log_id] : [])))];
  const swappedIds = [...new Set(rows.data.flatMap((r) => (r.kind === WORKOUT_SWAPPED && r.workout_id ? [r.workout_id] : [])))];
  const goalClients = [...new Set(rows.data.flatMap((r) => (r.kind === 'nutrition_goal_changed' ? [r.client_id] : [])))];
  const goalIds = [...new Set(rows.data.flatMap((r) => (r.kind === 'nutrition_goal_changed' && r.goal_change_id ? [r.goal_change_id] : [])))];
  // I1: the new insight / weekly draft lines. Titles come from the insight itself (coach-only rows, RLS).
  const insightIds = [...new Set(rows.data.flatMap((r) => (r.kind === 'insight' && r.insight_id ? [r.insight_id] : [])))];
  const [profiles, customs, logs, swapped, goals, coachGoals, insights] = await Promise.all([
    supabase.from('profiles').select('id, first_name, last_name').in('id', clientIds),
    customIds.length > 0
      ? supabase.from('custom_metrics').select('id, name, kind, unit_label, min, max, decimals, archived_at').in('id', customIds)
      : Promise.resolve({ data: [], error: null }),
    logIds.length > 0 ? supabase.from('workout_logs').select('id, workout_id').in('id', logIds) : Promise.resolve({ data: [], error: null }),
    swappedIds.length > 0 ? supabase.from('workouts').select('id, name').in('id', swappedIds) : Promise.resolve({ data: [], error: null }),
    goalIds.length > 0
      ? supabase
          .from('nutrition_goal_changes')
          .select('id, note, review, old_calories, old_protein_g, old_carbs_g, old_fat_g, new_calories, new_protein_g, new_carbs_g, new_fat_g')
          .in('id', goalIds)
      : Promise.resolve({ data: [], error: null }),
    // What Restore puts back: each client's newest coach change (as review_nutrition_goal_change does).
    // One newest row per notified client (at most the list's 30), so a busy client never hides another's.
    Promise.all(
      goalClients.map((clientId) =>
        supabase
          .from('nutrition_goal_changes')
          .select('client_id, new_calories')
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .eq('changed_by_role', 'coach')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ),
    ),
    insightIds.length > 0 ? supabase.from('client_insights').select('id, title').in('id', insightIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (insights.error) throw new Error(`Could not load insights: ${insights.error.message}`);
  const insightTitle = new Map(insights.data.map((i) => [i.id, i.title]));
  const coachKcalOf = new Map<string, number | null>();
  for (const c of coachGoals) {
    if (c.error) throw new Error(`Could not load coach goals: ${c.error.message}`);
    if (c.data) coachKcalOf.set(c.data.client_id, c.data.new_calories === null ? null : Number(c.data.new_calories));
  }
  if (goals.error) throw new Error(`Could not load goal changes: ${goals.error.message}`);
  const goalOf = new Map(goals.data.map((g) => [g.id, g]));
  if (profiles.error) throw new Error(`Could not load client names: ${profiles.error.message}`);
  if (customs.error) throw new Error(`Could not load metric names: ${customs.error.message}`);
  if (logs.error) throw new Error(`Could not load sessions: ${logs.error.message}`);
  if (swapped.error) throw new Error(`Could not load swapped workouts: ${swapped.error.message}`);
  const plannedName = new Map(swapped.data.map((w) => [w.id, w.name]));
  const workoutOf = new Map(logs.data.map((l) => [l.id, l.workout_id]));
  const nameOf = new Map(profiles.data.map((p) => [p.id, { first: p.first_name?.trim() ?? '', last: p.last_name?.trim() ?? '' }]));
  const customOf = new Map((customs.data as CustomMetricRecord[]).map((c) => [`custom:${c.id}`, customMetricDefinition(c)]));

  return rows.data.flatMap((r) => {
    const name = nameOf.get(r.client_id) ?? { first: '', last: '' };
    if (r.kind === HAND_BACK_REQUEST) {
      if (!r.log_id) return [];
      return [
        {
          id: r.id,
          clientId: r.client_id,
          clientFirstName: name.first,
          initials: initials(`${name.first} ${name.last}`.trim() || 'Client'),
          line: handBackRequestLine(name.first),
          href: handBackRequestHref(r.client_id, r.log_id, workoutOf.get(r.log_id) ?? null),
          when: notificationWhen(r.created_at, now, timeZone),
          unread: r.read_at === null,
        },
      ];
    }
    if (r.kind === WORKOUT_SWAPPED) {
      if (!r.workout_id || !r.swap_name) return [];
      return [
        {
          id: r.id,
          clientId: r.client_id,
          clientFirstName: name.first,
          initials: initials(`${name.first} ${name.last}`.trim() || 'Client'),
          line: workoutSwappedLine(name.first, plannedName.get(r.workout_id) ?? null, r.swap_name),
          href: workoutSwappedHref(r.client_id),
          when: notificationWhen(r.created_at, now, timeZone),
          unread: r.read_at === null,
        },
      ];
    }
    if (r.kind === 'insight' || r.kind === 'weekly_draft') {
      const title = r.kind === 'insight' && r.insight_id ? insightTitle.get(r.insight_id) : undefined;
      const target = r.kind === 'insight' ? r.insight_id : r.draft_id;
      if (!target || (r.kind === 'insight' && !title)) return [];
      return [
        {
          id: r.id,
          clientId: r.client_id,
          clientFirstName: name.first,
          initials: initials(`${name.first} ${name.last}`.trim() || 'Client'),
          line: r.kind === 'insight' ? insightBellLine(name.first, title as string) : draftBellLine(name.first),
          href: r.kind === 'insight' ? insightHref(target) : draftHref(target),
          when: notificationWhen(r.created_at, now, timeZone),
          unread: r.read_at === null,
        },
      ];
    }
    if (r.kind === 'nutrition_goal_changed') {
      const g = r.goal_change_id ? goalOf.get(r.goal_change_id) : undefined;
      if (!g) return [];
      const num = (v: number | null) => (v === null ? null : Number(v));
      const summary = goalChangeSummary(
        { calories: num(g.old_calories), protein: num(g.old_protein_g), carbs: num(g.old_carbs_g), fat: num(g.old_fat_g) },
        { calories: num(g.new_calories), protein: num(g.new_protein_g), carbs: num(g.new_carbs_g), fat: num(g.new_fat_g) },
      );
      const unchanged = ['protein', 'carbs', 'fat'].filter((k) => !summary.some((l) => l.toLowerCase().startsWith(k)));
      if (unchanged.length > 0 && summary.length > 0) summary.push(`${unchanged.map((k) => k[0]!.toUpperCase() + k.slice(1)).join(', ')} unchanged`);
      return [
        {
          id: r.id,
          clientId: r.client_id,
          clientFirstName: name.first,
          initials: initials(`${name.first} ${name.last}`.trim() || 'Client'),
          line: `${name.first || 'A client'} changed their nutrition goal`,
          href: `/clients/${r.client_id}/nutrition`,
          when: notificationWhen(r.created_at, now, timeZone),
          unread: r.read_at === null,
          goal: { changeId: g.id, summary, note: g.note, pending: g.review === null, restoreKcal: coachKcalOf.has(r.client_id) ? (coachKcalOf.get(r.client_id) ?? null) : num(g.old_calories) },
        },
      ];
    }
    if (r.metric_key === null || r.value === null) return [];
    const metric: MetricRef | undefined = isMetricKey(r.metric_key) ? r.metric_key : customOf.get(r.metric_key);
    if (!metric) return [];
    const kind: CoachNotificationKind = r.kind === 'metric_changed' ? 'metric_changed' : 'metric_logged';
    return [
      {
        id: r.id,
        clientId: r.client_id,
        clientFirstName: name.first,
        initials: initials(`${name.first} ${name.last}`.trim() || 'Client'),
        line: coachNotificationLine({ kind, clientFirstName: name.first, metric, value: Number(r.value) }, units),
        href: `/clients/${r.client_id}/metrics`,
        when: notificationWhen(r.created_at, now, timeZone),
        unread: r.read_at === null,
      },
    ];
  });
}

/**
 * The clients the signed-in coach has an unread line about in the workspace they are working in (their "New value" on
 * the Clients list). One row per client from unread_notification_client_ids(), so a coach with many unread lines never
 * hits the API's row cap.
 */
export async function loadUnreadClientIds(supabase: Db, workspaceId: string): Promise<Set<string>> {
  const { data, error } = await supabase.rpc('unread_notification_client_ids', { p_workspace: workspaceId });
  if (error) throw new Error(`Could not load new values: ${error.message}`);
  return new Set(data);
}
