import type { SupabaseClient } from '@supabase/supabase-js';
import { startedFromAdded } from './added-data';
import { isClientAdded, resolvedPlanLinks } from './plan-links';
import { OVERVIEW_METRICS, STICKERS, TASK_SELECT, rowToTask, addDays, doneSwapLogs, metricDailyEntries, plannedWorkoutSwaps, swapLogIdsOnPlan, readAllPages, toMetricEntries } from '@caltracker/shared';
import type { ProgramRun, ClientFlag, ClientTask, FlagChange, Database, TaskRow, HomeWorkout, IsoDate, OverviewScan } from '@caltracker/shared';
import { FLAG_COLUMNS, rowToFlag } from './client-flag-rows';
import { loadLiveLogs, type LiveLog } from './home-live';
import { held } from './after-gate';
import { isClientId, type ClientDetails, type ClientRef } from '@/app/(coach)/clients/[clientId]/client';

/**
 * Everything the client Overview shows, in a fixed number of queries, read with the coach's own session (RLS limits
 * every row to the coach's workspace). Dates that depend on "today" are worked out in the browser from these rows,
 * as on Home: the server (UTC) loads a window a day wider either side.
 */

export const UPDATES_SHOWN = 8;

export type OverviewNote = { id: string; body: string; createdAt: string; updatedAt: string };
export type OverviewEvent =
  | { kind: 'workout'; id: string; at: string; name: string; plannedOn: IsoDate | null; byCoach: boolean }
  | { kind: 'scan'; id: string; at: string; measuredOn: IsoDate; source: 'coach' | 'client'; weightKg: number | null }
  | { kind: 'sticker'; id: string; at: string; name: string }
  | { kind: 'task'; id: string; at: string; title: string }
  /** The client sent a form (board QN8). Never its answers. */
  | { kind: 'form'; id: string; at: string; formId: string; name: string; flagCount: number }
  /** The client added, changed or healed an injury in the iPhone app ("Vera added: Right knee · Pain"). */
  | { kind: 'flag'; id: string; at: string; flag: Pick<ClientFlag, 'region' | 'side' | 'type'>; change: FlagChange; clientNote: string };

export type ClientOverview = {
  clientId: string;
  firstName: string;
  /** The client's planned workouts from 31 days back to 15 days ahead (UTC), with their logs. */
  workouts: HomeWorkout[];
  /** When the client finished workouts they added themselves (last 31 days). */
  addedFinishedAt: string[];
  highlights: { stickers: number; volumeKg: number; personalBests: number; workouts: number };
  scans: OverviewScan[];
  /** Every body reading, imports too: the chart averages a day's readings as the metric page does. */
  readings: Array<{ measuredOn: IsoDate; metricKey: string; value: number }>;
  events: OverviewEvent[];
  profile: {
    email: string | null;
    timeZone: string | null;
    joinedAt: string | null;
    /** The client's date of birth (ISO), for their age; null when they haven't added one (or for a past client). */
    dateOfBirth: string | null;
  };
  goal: { goal: string; targetDate: IsoDate | null } | null;
  /** The coach's flags (pains, injuries, limitations), open and resolved, newest since first. */
  flags: ClientFlag[];
  notes: OverviewNote[];
  /** The coach's tasks for this client (open and done) with their completions. */
  tasks: ClientTask[];
  /** The Today card: the first exercises and program of each workout planned around today (UTC, a day either side). */
  /** The program each of today's workouts (± a day, for time zones) came from, by workout id; null when none. */
  todayPrograms: Record<string, string | null>;
  /** The client's workouts in progress (the Today card's "Training now"). */
  live: LiveLog[];
  /** Their program assignments still running or ahead (not ended before the window), for the Program progression card. */
  programRuns: ProgramRun[];
};


const NOTES_LIMIT = 200;
const TASKS_LIMIT = 500;

/**
 * The Overview of a client. Its reads go out together with `loaded` (the client check, getClientWithDetails) rather
 * than after it, so the page waits one trip to the database less; null, as before, when that check finds no client
 * (the reads' result and any error of theirs are then dropped, see held). The profile, membership and past-client rows
 * come from that check, not read again.
 */
export async function loadClientOverview(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  clientId: string,
  loaded: Promise<{ client: ClientRef; details: ClientDetails } | null>,
  utcToday: IsoDate,
): Promise<ClientOverview | null> {
  if (!isClientId(clientId)) return null;
  const since = `${addDays(utcToday, -32)}T00:00:00Z`;
  const [found, reads] = await Promise.all([
    loaded,
    held(
      Promise.all([
        supabase
          .from('workouts')
          // program_assignments: the Today card's program name (it shows no exercise list, so no workout tree).
          // planned_swaps: a swap the client chose for it but hasn't done (the Today card says "Swapped · not done yet").
          .select('id, name, scheduled_on, workout_logs(id, status, started_at, finished_at, last_activity_at, logged_by), program_assignments(program_name), planned_swaps(name)')
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .gte('scheduled_on', addDays(utcToday, -31))
          .lte('scheduled_on', addDays(utcToday, 15))
          .order('scheduled_on'),
        // Workouts the client added themselves (as on the calendar: no planned workout, and no plan links, or links to a
        // plan that still exists: a coach copy from the phone; see plan-links.ts).
        supabase
          .from('workout_logs')
          // The swap columns: a log done instead of a planned workout (Swap today's workout), never Missed.
          .select('id, name, finished_at, replaces_workout_id, swap_kind, any_time_workout_id, log_blocks(log_exercises(planned_workout_exercise_id))')
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .eq('status', 'completed')
          .is('workout_id', null)
          .gte('finished_at', since),
        supabase.from('client_stats').select('lifetime_volume_kg, pr_count, workouts').eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle(),
        // The newest few for Updates, and (count) how many there are in all for the highlights, in one request.
        supabase
          .from('sticker_awards')
          .select('sticker_key, first_earned_at', { count: 'exact' })
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .order('first_earned_at', { ascending: false })
          .limit(UPDATES_SHOWN),
        // The body card's values from metric_entries: Metrics entries (coach, client, Apple Health) together with InBody
        // scans and old weigh-ins, read page by page (daily Apple Health values pass the 1000-row cap).
        readAllPages(async (from, to, first) => {
          const { data, error, count } = await supabase
            .from('metric_entries')
            // An exact count on the first page lets a list that fits in one answer stop there (readAllPages).
            .select('origin, id, metric_key, value, measured_on, measured_at, created_at, source, entered_by_role, external_id', first ? { count: 'exact' } : undefined)
            .eq('workspace_id', workspaceId)
            .eq('client_id', clientId)
            .in('metric_key', [...OVERVIEW_METRICS])
            .order('measured_on', { ascending: false })
            .order('created_at', { ascending: false })
            .order('origin')
            .order('id')
            .order('metric_key')
            .range(from, to);
          if (error) throw new Error(`Could not load body metrics: ${error.message}`);
          return { rows: data, total: count };
        }),
        // Updates shows scans by when they were entered, so ask for the newest entries on their own.
        supabase
          .from('body_measurements')
          .select('id, measured_on, created_at, source, body_measurement_values(metric_key, value)')
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .order('created_at', { ascending: false })
          .limit(UPDATES_SHOWN),
        supabase
          .from('workout_logs')
          .select('id, name, finished_at, logged_by, workouts(scheduled_on)')
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .eq('status', 'completed')
          .order('finished_at', { ascending: false })
          .limit(UPDATES_SHOWN),
        // Client emails live in auth.users, which RLS hides: the accepted invite has it (as on the Clients page).
        supabase
          .from('client_invites')
          .select('email')
          .eq('workspace_id', workspaceId)
          .eq('accepted_by', clientId)
          .order('accepted_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.from('client_goals').select('goal, target_date').eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle(),
        supabase
          .from('client_flags')
          .select(FLAG_COLUMNS)
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .order('since', { ascending: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('client_notes')
          .select('id, body, created_at, updated_at')
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .order('created_at', { ascending: false })
          .limit(NOTES_LIMIT),
        // Read before the client check is back, so also for a past client; one can't be training, so it is dropped below.
        loadLiveLogs(supabase, workspaceId, clientId),
        supabase
          .from('client_tasks')
          .select(TASK_SELECT)
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .order('created_at')
          .limit(TASKS_LIMIT),
        // Updates: the tasks the client ticked themselves, newest first ("Vaishali did: …").
        supabase
          .from('client_task_completions')
          .select('id, completed_at, client_tasks(title)')
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .eq('completed_by', clientId)
          .order('completed_at', { ascending: false })
          .limit(UPDATES_SHOWN),
        // Updates: forms the client sent, newest first ("Vera sent “Initial client interview”").
        supabase
          .from('client_forms')
          .select('id, name, flag_count, submitted_at')
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .eq('filled_by', 'client')
          .eq('status', 'submitted')
          .order('submitted_at', { ascending: false })
          .limit(UPDATES_SHOWN),
        // Profile: the date of birth, for the age (birth_dates: only a client's own coaches can read it).
        supabase.rpc('birth_dates', { p_people: [clientId] }),
        // Program progression card: the assignments that haven't ended (the card picks the one running today).
        supabase
          .from('program_assignments')
          .select('program_name, start_date, end_date, weeks, cancelled_on')
          .eq('workspace_id', workspaceId)
          .eq('client_id', clientId)
          .gte('end_date', addDays(utcToday, -1))
          .order('start_date', { ascending: false })
          .limit(20),
      ]),
    ),
  ]);
  if (!found) return null;
  const { client, details } = found;
  const [workouts, unplanned, stats, recentStickers, scans, recentScans, recentLogs, invite, goal, flags, notes, liveLogs, tasks, taskDone, formsSent, birth, assignments] = reads();
  // A past client can't be training.
  const live = client.removedAt === null ? liveLogs : [];
  for (const [what, r] of [
    ['workouts', workouts],
    ['client-added workouts', unplanned],
    ['totals', stats],
    ['stickers', recentStickers],
    ['recent body scans', recentScans],
    ['recent workouts', recentLogs],
    ['email', invite],
    ['goal', goal],
    ['flags', flags],
    ['notes', notes],
    ['tasks', tasks],
    ['done tasks', taskDone],
    ['sent forms', formsSent],
    ['program', assignments],
  ] as const) {
    if (r.error) throw new Error(`Could not load ${what}: ${r.error.message}`);
  }
  const [resolved, fromAdded] = await Promise.all([
    resolvedPlanLinks(supabase, workspaceId, unplanned.data ?? []),
    startedFromAdded(supabase, workspaceId, (unplanned.data ?? []).map((l) => l.id)),
  ]);
  const swapLogs = doneSwapLogs(unplanned.data ?? []);
  // A log done instead of a planned workout counts as that workout tracked, never also as one the client added.
  const onPlan = swapLogIdsOnPlan(workouts.data ?? [], swapLogs);
  const swaps = plannedWorkoutSwaps(
    swapLogs,
    (workouts.data ?? []).flatMap((w) => (w.planned_swaps ? [{ workoutId: w.id, name: w.planned_swaps.name }] : [])),
  );

  const stickerName = new Map(STICKERS.map((s) => [s.key, s.name]));
  // One value per day per metric (an entered value beats an Apple Health import of the same day: metricDailyEntries).
  const metricEntries = toMetricEntries(scans);
  const scanRows: OverviewScan[] = OVERVIEW_METRICS.flatMap((key) =>
    metricDailyEntries(metricEntries, key).map((e) => ({ measuredOn: e.measuredOn, createdAt: e.createdAt, values: { [key]: e.value } })),
  );

  const events: OverviewEvent[] = [
    ...(recentLogs.data ?? []).flatMap((l): OverviewEvent[] =>
      l.finished_at
        ? [{ kind: 'workout', id: `log-${l.id}`, at: l.finished_at, name: l.name, plannedOn: l.workouts?.scheduled_on ?? null, byCoach: l.logged_by !== null && l.logged_by !== clientId }]
        : [],
    ),
    ...(formsSent.data ?? []).flatMap((f): OverviewEvent[] =>
      f.submitted_at ? [{ kind: 'form', id: `form-${f.id}`, at: f.submitted_at, formId: f.id, name: f.name, flagCount: f.flag_count }] : [],
    ),
    ...(flags.data ?? []).map(rowToFlag).flatMap((f): OverviewEvent[] =>
      f.clientChange && f.clientChangedAt && f.region !== null
        ? [{ kind: 'flag', id: `flag-${f.id}`, at: f.clientChangedAt, flag: f, change: f.clientChange, clientNote: f.clientNote ?? '' }]
        : [],
    ),
    ...(taskDone.data ?? []).flatMap((c): OverviewEvent[] =>
      c.client_tasks ? [{ kind: 'task', id: `task-${c.id}`, at: c.completed_at, title: c.client_tasks.title }] : [],
    ),
    ...(recentScans.data ?? []).map(
      (s): OverviewEvent => ({
        kind: 'scan',
        id: `scan-${s.id}`,
        at: s.created_at,
        measuredOn: s.measured_on,
        source: s.source === 'client' ? 'client' : 'coach',
        weightKg: ((v) => (v ? Number(v.value) : null))(s.body_measurement_values.find((v) => v.metric_key === 'weight_kg')),
      }),
    ),
    ...(recentStickers.data ?? []).map(
      (s): OverviewEvent => ({ kind: 'sticker', id: `sticker-${s.sticker_key}`, at: s.first_earned_at, name: stickerName.get(s.sticker_key) ?? s.sticker_key }),
    ),
  ];

  return {
    clientId,
    firstName: client.firstName,
    workouts: (workouts.data ?? []).flatMap((w) =>
      w.scheduled_on
        ? [
            {
              id: w.id,
              clientId,
              name: w.name,
              scheduledOn: w.scheduled_on,
              logs: w.workout_logs.map((l) => ({
                id: l.id,
                status: l.status,
                startedAt: l.started_at,
                finishedAt: l.finished_at,
                lastActivityAt: l.last_activity_at,
                loggedBy: l.logged_by,
              })),
              swap: swaps.get(w.id) ?? null,
            },
          ]
        : [],
    ),
    addedFinishedAt: (unplanned.data ?? []).flatMap((l) => (l.finished_at && !onPlan.has(l.id) && isClientAdded(l, resolved, fromAdded) ? [l.finished_at] : [])),
    highlights: {
      stickers: recentStickers.count ?? 0,
      volumeKg: Number(stats.data?.lifetime_volume_kg ?? 0),
      personalBests: stats.data?.pr_count ?? 0,
      workouts: stats.data?.workouts ?? 0,
    },
    scans: scanRows,
    readings: metricEntries.map((e) => ({ measuredOn: e.measuredOn, metricKey: e.metricKey, value: e.value })),
    events,
    profile: {
      email: invite.data?.email ?? details.pastEmail,
      // A removed client's profile is hidden from the coach, so their zone is unknown.
      timeZone: details.timeZone,
      joinedAt: details.joinedAt,
      // Not an error worth failing Overview for: without it the card asks for the date of birth.
      dateOfBirth: client.removedAt === null ? (birth.data?.[0]?.date_of_birth ?? null) : null,
    },
    goal: goal.data ? { goal: goal.data.goal, targetDate: goal.data.target_date } : null,
    flags: (flags.data ?? []).map(rowToFlag),
    notes: (notes.data ?? []).map((n) => ({ id: n.id, body: n.body, createdAt: n.created_at, updatedAt: n.updated_at })),
    // Built by concatenation, so supabase-js cannot infer the shape; TaskRow describes it.
    tasks: ((tasks.data ?? []) as unknown as TaskRow[]).map(rowToTask),
    // Today's workouts (± a day, for time zones) are among the workouts read above.
    todayPrograms: Object.fromEntries(
      (workouts.data ?? []).flatMap((w) =>
        w.scheduled_on && w.scheduled_on >= addDays(utcToday, -1) && w.scheduled_on <= addDays(utcToday, 1) ? [[w.id, w.program_assignments?.program_name ?? null]] : [],
      ),
    ),
    live,
    programRuns: (assignments.data ?? []).map((a) => ({
      programName: a.program_name,
      startDate: a.start_date,
      endDate: a.end_date,
      weeks: a.weeks,
      cancelledOn: a.cancelled_on,
    })),
  };
}
