import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CALENDAR_VIEWS,
  IsoDateSchema,
  WORKOUT_TREE_SELECT,
  addDays,
  coveringRange,
  isCalendarView,
  isLoggedByCoach,
  localToday,
  workoutPreview,
  workoutRowToDoc,
  type UnitsLike,
} from '@caltracker/shared';
import type { CalendarView, Database, IsoDate, WorkoutTreeRow } from '@caltracker/shared';
import { isMonth } from '@/components/calendar/format';
import { loadThread, type MessageRow } from '@/app/(coach)/messages/data';
import type { AssignmentSummary, CalendarEntry, ClientLogEntry, PickerProgram } from '@/app/(coach)/clients/[clientId]/client-calendar';
import type { ClientRef } from '@/app/(coach)/clients/[clientId]/client';
import { knownTimeZone } from '@/app/(coach)/clients/[clientId]/food-tab/week';
import { addedWorkoutsOrNone, startedFromAdded, type AddedWorkoutEntry } from '@/lib/added-data';
import { loadAnyTime, type AnyTimeEntry } from '@/lib/any-time-data';
import { loadClientStickers, type ClientStickers } from '@/lib/client-stickers';
import { loadClientStrength, type ClientStrength } from '@/lib/client-strength';
import { loadPickerHistory, pickerHints, type PickerHints } from '@/lib/picker-hints';
import { changesFromPlan, loggedExerciseCount, type PlanChangeLogRow } from '@/lib/plan-changes';
import { isClientAdded, resolvedPlanLinks } from '@/lib/plan-links';
import { loadMealPlanSpans, type PlanSpan } from '@/lib/meal-plan-client';
import { applyPlannedSwaps, detachRedoneLogs, loadPlannedNames, swapText } from '@/lib/workout-swaps';

// The Training tab's reads (the calendar, the last and next workout cards, stickers and strength), in the browser with
// the coach's own token: the same queries the server page made (RLS and the two-step check limit them alike).

// Same cap as the workout library page.
const LIBRARY_LIMIT = 200;
// The last and next workout cards: this many workouts either side of today (UTC, a day either way for the browser's
// zone) are plenty for the browser to pick its own last and next from.
const NEARBY_LIMIT = 10;
const CLIENT_LOG_SELECT = 'id, name, started_at, finished_at, replaces_workout_id, swap_kind, any_time_workout_id, log_blocks(log_exercises(planned_workout_exercise_id, log_sets(completed_at)))';
/** Oldest finish first, as the client-added query returns them. */
const byFinish = <L extends { id: string; finishedAt: string }>(list: L[]): L[] =>
  list.sort((a, b) => a.finishedAt.localeCompare(b.finishedAt) || a.id.localeCompare(b.id));

/** Whole seconds from one ISO time to another (never negative). */
const secondsBetween = (from: string, to: string) => Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 1000));

// Each calendar workout with its exercises (for the week views' previews), program (and whether it has Live Sync
// on), completed logs and started-or-completed logs (for the Live tag). The two log embeds are aliased so each status
// filter below applies to its own embed. The select string is built by concatenation, so supabase-js cannot infer
// its shape; CalendarRow describes it.
const CALENDAR_SELECT =
  `${WORKOUT_TREE_SELECT}, customised_at, program_assignments(program_name, programs(live_sync)), ` +
  'done_logs:workout_logs(id, name, started_at, finished_at, logged_by, ' +
  'log_blocks(position, log_exercises(position, exercise_id, planned_workout_exercise_id, ' +
  'exercises!log_exercises_exercise_id_fkey(name), log_sets(completed_at)))), ' +
  'started_logs:workout_logs(id), live_logs:workout_logs(id, logged_by)';
type CalendarRow = WorkoutTreeRow & {
  customised_at: string | null;
  program_assignments: { program_name: string; programs: { live_sync: boolean } | null } | null;
  done_logs: ({ id: string; name: string; started_at: string; finished_at: string | null; logged_by: string | null } & PlanChangeLogRow)[];
  started_logs: { id: string }[];
  live_logs: { id: string; logged_by: string | null }[];
};

/** What the address and the remembered view say about the days on screen (the server page's own reading). */
export type TrainingQuery = {
  view: CalendarView | null;
  from: IsoDate | null;
  openOnLoad: 'workout' | 'program' | null;
};

/**
 * ?view=&from= pick the days on screen. An older ?month=YYYY-MM link opens that month. Without ?view= the view is the
 * one the coach last picked (a cookie).
 */
export function trainingQuery(params: URLSearchParams, remembered: CalendarView | null): TrainingQuery {
  const month = params.get('month');
  const legacyMonth = isMonth(month ?? undefined) ? month : null;
  const rawView = params.get('view');
  const parsedFrom = IsoDateSchema.safeParse(params.get('from') ?? undefined);
  const add = params.get('add');
  return {
    view: isCalendarView(rawView) ? rawView : legacyMonth ? 'month' : remembered,
    from: parsedFrom.success ? parsedFrom.data : legacyMonth ? `${legacyMonth}-01` : null,
    openOnLoad: add === 'workout' || add === 'program' ? add : null,
  };
}

export type TrainingData = {
  entries: CalendarEntry[];
  nearby: CalendarEntry[];
  clientLogs: ClientLogEntry[];
  nearbyClientLogs: ClientLogEntry[];
  assignments: AssignmentSummary[];
  library: { id: string; name: string }[];
  programs: PickerProgram[];
  upcomingWorkouts: { id: string; date: IsoDate; name: string }[];
  hints: PickerHints | undefined;
  stickers: ClientStickers;
  strength: ClientStrength;
  /** Workouts shared with the client without a day, with their sessions (the box under the selected day). */
  anyTime: AnyTimeEntry[];
  /** Workouts the client added to coming days and hasn't started (none for a past client, whose page only shows what was done). */
  added: AddedWorkoutEntry[];
  /** The client's own time zone, or null when not known: whether an added workout's day is over goes by their clock. */
  clientZone: string | null;
  /** N4: the client's meal plan spans, for the thin plan bar above the calendar. */
  mealPlanSpans: PlanSpan[];
  /** A past client's chat history (read-only), else null. */
  history: { conversationId: string | null; rows: MessageRow[]; theirReadAt: string | null } | null;
};

/**
 * The Training tab for one client. The reads go out alongside the client check (`client`), not after it; null when
 * that check finds no client (their errors are then dropped, as on the server page).
 */
export async function loadTraining(
  supabase: SupabaseClient<Database>,
  coach: { workspaceId: string; userId: string; unitPrefs: UnitsLike },
  clientId: string,
  clientCheck: Promise<ClientRef | null>,
  query: Pick<TrainingQuery, 'view' | 'from'>,
): Promise<TrainingData | null> {
  const { workspaceId, userId, unitPrefs: units } = coach;
  const utcToday = localToday('UTC');
  const { start: rangeStart, end: rangeEnd } = coveringRange(
    query.view ? [query.view] : CALENDAR_VIEWS,
    query.from ? [query.from] : [addDays(utcToday, -1), addDays(utcToday, 1)],
  );

  // Client-added logs read for the grid: a day either side covers every browser zone.
  const clientLogWindow = { from: `${addDays(rangeStart, -1)}T00:00:00Z`, to: `${addDays(rangeEnd, 2)}T00:00:00Z` };

  const nearbyRows = (before: boolean) => {
    const q = supabase
      .from('workouts')
      .select(CALENDAR_SELECT)
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .eq('done_logs.status', 'completed')
      .in('started_logs.status', ['in_progress', 'completed'])
      .eq('live_logs.status', 'in_progress')
      .order('finished_at', { ascending: false, referencedTable: 'done_logs' });
    return before
      ? q.lte('scheduled_on', addDays(utcToday, 1)).order('scheduled_on', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(NEARBY_LIMIT)
      : q.gte('scheduled_on', addDays(utcToday, -1)).order('scheduled_on').order('created_at').order('id').limit(NEARBY_LIMIT);
  };

  const reads = Promise.all([
    supabase
      .from('workouts')
      .select(CALENDAR_SELECT)
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .gte('scheduled_on', rangeStart)
      .lte('scheduled_on', rangeEnd)
      // Completed logs of each planned workout (a discarded or in-progress one is left out), latest first.
      .eq('done_logs.status', 'completed')
      // Started or done (a discarded log doesn't count): Live Sync no longer changes it, so no "Live" tag.
      .in('started_logs.status', ['in_progress', 'completed'])
      .eq('live_logs.status', 'in_progress')
      .order('finished_at', { ascending: false, referencedTable: 'done_logs' })
      .order('scheduled_on')
      .order('created_at')
      // A program assignment inserts its workouts at the same moment: the id keeps a day's order the same every load.
      .order('id'),
    supabase
      .from('program_assignments')
      .select('id, program_id, program_name, start_date, end_date')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .is('cancelled_on', null)
      .gte('end_date', rangeStart)
      .order('start_date'),
    supabase.from('workouts').select('id, name').eq('workspace_id', workspaceId).is('client_id', null).order('name').limit(LIBRARY_LIMIT),
    supabase.from('programs').select('id, name, weeks, program_workouts(week, day)').eq('workspace_id', workspaceId).order('name'),
    loadClientStickers(supabase, workspaceId, clientId),
    loadClientStrength(supabase, { workspaceId, userId }, clientId),
    // The pickers' Recent and Most used, and the program picker's default (used only while they can assign). Read
    // with the rest rather than after the client check; a failure here never costs the page.
    loadPickerHistory(supabase, workspaceId, userId).catch(() => null),
    // Everything from the earliest day a program may start (7 days back, a day more for time zones) on, so the
    // assign dialog can warn about days that already have a workout, however far ahead the program runs.
    supabase.from('workouts').select('id, name, scheduled_on').eq('workspace_id', workspaceId).eq('client_id', clientId).gte('scheduled_on', addDays(utcToday, -8)).order('scheduled_on'),
    // Workouts the client added themselves: completed logs with no planned workout, on the day they finished in the
    // coach's browser zone; a day either side of the grid covers every zone.
    supabase
      .from('workout_logs')
      .select(CLIENT_LOG_SELECT)
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .eq('status', 'completed')
      .is('workout_id', null)
      .gte('finished_at', clientLogWindow.from)
      .lt('finished_at', clientLogWindow.to)
      .order('finished_at'),
    // The last and next workout cards, which may lie outside the days on screen.
    nearbyRows(true),
    nearbyRows(false),
    // The client's own latest workouts, for the Last workout card.
    supabase
      .from('workout_logs')
      .select(CLIENT_LOG_SELECT)
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .eq('status', 'completed')
      .is('workout_id', null)
      .not('finished_at', 'is', null)
      .order('finished_at', { ascending: false })
      .limit(NEARBY_LIMIT),
    // Workouts shared without a day: their own reads (the calendar's drop undated rows).
    loadAnyTime(supabase, workspaceId, clientId, userId),
    // Workouts the client added to coming days: not `workouts` rows, so not in any read above.
    addedWorkoutsOrNone(supabase, workspaceId, clientId, units),
    supabase.from('profiles').select('time_zone').eq('id', clientId).maybeSingle(),
  ]);
  // A non-client: nothing to show, whatever the reads said.
  const [client, settled] = await Promise.all([clientCheck, reads.then((r) => ({ ok: true as const, r }), (e: unknown) => ({ ok: false as const, e }))]);
  if (!client) return null;
  if (!settled.ok) throw settled.e;
  const [workouts, assignments, library, programs, stickers, strength, pickerHistory, scheduled, unplanned, recent, soon, recentOwn, anyTime, added, profile] = settled.r;
  if (workouts.error) throw new Error(`Could not load the calendar: ${workouts.error.message}`);
  if (assignments.error) throw new Error(`Could not load assignments: ${assignments.error.message}`);
  if (library.error) throw new Error(`Could not load workouts: ${library.error.message}`);
  if (programs.error) throw new Error(`Could not load programs: ${programs.error.message}`);
  if (unplanned.error) throw new Error(`Could not load client-added workouts: ${unplanned.error.message}`);
  if (scheduled.error) throw new Error(`Could not load scheduled workouts: ${scheduled.error.message}`);
  if (recent.error) throw new Error(`Could not load recent workouts: ${recent.error.message}`);
  if (recentOwn.error) throw new Error(`Could not load recent client-added workouts: ${recentOwn.error.message}`);
  if (soon.error) throw new Error(`Could not load upcoming workouts: ${soon.error.message}`);

  const rows = workouts.data as unknown as CalendarRow[];
  const current = client.removedAt === null;
  // Each assignment's dates from yesterday (UTC) on, so the browser can count what "Remove from calendar" removes
  // from its own today. "In Library": still exactly a library workout (only uncustomised copies can be). A past
  // client's chat history stays readable here (read-only). These need the first reads, so they go out together next.
  const assignmentIds = assignments.data.map((a) => a.id);
  const maybeInLibrary = current ? rows.filter((w) => w.customised_at === null).map((w) => w.id) : [];
  const ownLogs = [...unplanned.data, ...recentOwn.data];
  const [upcoming, inLibrary, plannedNames, resolved, fromAdded, history, mealPlanSpans] = await Promise.all([
    assignmentIds.length
      ? supabase.from('workouts').select('assignment_id, scheduled_on').eq('workspace_id', workspaceId).in('assignment_id', assignmentIds).gte('scheduled_on', addDays(utcToday, -1))
      : Promise.resolve({ data: [] as { assignment_id: string | null; scheduled_on: string | null }[], error: null }),
    maybeInLibrary.length > 0 ? supabase.rpc('untouched_library_copies', { p_ids: maybeInLibrary }).then(({ data }) => data ?? []) : Promise.resolve([] as string[]),
    // Neither swap read is worth an error page.
    loadPlannedNames(supabase, workspaceId, ownLogs).catch(() => new Map<string, string>()),
    resolvedPlanLinks(supabase, workspaceId, ownLogs),
    startedFromAdded(supabase, workspaceId, ownLogs.map((l) => l.id)),
    current ? Promise.resolve(null) : loadThread(supabase, workspaceId, userId, client),
    // The plan bar is a nicety: its read never takes the Training tab down.
    loadMealPlanSpans(supabase, workspaceId, clientId).catch(() => [] as PlanSpan[]),
  ]);
  if (upcoming.error) throw new Error(`Could not load upcoming workouts: ${upcoming.error.message}`);

  // Done is matched by the planned workout (workout_logs.workout_id), never by the log's finish date. Only completed
  // logs count. "Logged by coach": the log was saved by someone other than the client.
  const toEntries = (list: CalendarRow[]): CalendarEntry[] =>
    list.flatMap((w) => {
      if (!w.scheduled_on) return [];
      const log = w.done_logs[0];
      const doc = workoutRowToDoc(w);
      const changes = log ? changesFromPlan(doc, log) : null;
      return [
        {
          id: w.id,
          name: w.name,
          date: w.scheduled_on,
          programName: w.program_assignments?.program_name ?? null,
          logId: log?.id ?? null,
          ...(log?.finished_at ? { finishedAt: log.finished_at, durationS: secondsBetween(log.started_at, log.finished_at), loggedExercises: loggedExerciseCount(log) } : {}),
          loggedByCoach: log ? isLoggedByCoach({ loggedBy: log.logged_by, clientId }) : false,
          ...(changes ? { changes } : {}),
          // In progress: Open goes to that live log (the client's, or the coach's own session), not a new one (#43).
          ...(!log && w.live_logs[0] ? { inProgress: true, liveLog: { id: w.live_logs[0].id, mine: w.live_logs[0].logged_by === userId } } : {}),
          preview: workoutPreview(doc, units),
          ...(w.program_assignments
            ? {
                liveSync: {
                  programLive: w.program_assignments.programs?.live_sync ?? false,
                  customised: w.customised_at !== null,
                  started: w.started_logs.length > 0,
                },
              }
            : {}),
        },
      ];
    });
  const recentRows = [...(recent.data as unknown as CalendarRow[])].reverse().concat(soon.data as unknown as CalendarRow[]);
  let entries = toEntries(rows);
  // Oldest first, as the calendar lists them (recent came newest first).
  let nearbyEntries = toEntries(recentRows);
  const doneLogNames = new Map([...rows, ...recentRows].flatMap((w) => (w.done_logs[0] ? [[w.done_logs[0].id, w.done_logs[0].name] as const] : [])));
  const libraryIds = new Set(inLibrary);
  for (const e of entries) if (libraryIds.has(e.id)) e.inLibrary = true;

  // Swap today's workout: the planned workouts the client replaced say "Swapped" instead of Missed. A swap the client
  // chose but hasn't done yet (planned_swaps) says "Swapped for B · not done yet"; a completed swap log wins. Neither
  // read is worth an error page: a failed one just shows the plain workout.
  const plannedIds = [...new Set([...entries, ...nearbyEntries].map((e) => e.id))];
  const swappedIds = new Set<string>();
  let plannedSwaps: { workout_id: string; name: string }[] = [];
  if (plannedIds.length > 0) {
    const [{ data: swapLogs }, { data: pending }] = await Promise.all([
      supabase
        .from('workout_logs')
        .select('replaces_workout_id')
        .eq('workspace_id', workspaceId)
        .eq('client_id', clientId)
        .eq('status', 'completed')
        .in('replaces_workout_id', plannedIds),
      supabase.from('planned_swaps').select('workout_id, name').eq('workspace_id', workspaceId).eq('client_id', clientId).in('workout_id', plannedIds),
    ]);
    for (const l of swapLogs ?? []) if (l.replaces_workout_id) swappedIds.add(l.replaces_workout_id);
    plannedSwaps = pending ?? [];
  }
  // A swapped workout's own log, done later, shows on the day it finished (#68, detachRedoneLogs).
  // Only a log whose day is on the grid in every browser zone moves (UTC+14 to UTC-12: from the first day's 12:00 UTC to
  // the last day's 10:00 UTC); one near or past the edges (a Sunday swap redone on Monday) stays on its own card rather
  // than land on a day not shown. The last/next cards follow the grid so one workout never reads both ways.
  const gridWindow = { from: `${rangeStart}T12:00:00Z`, to: `${rangeEnd}T10:00:00Z` };
  const detached = detachRedoneLogs(entries, swappedIds, doneLogNames, gridWindow);
  const detachedNearby = detachRedoneLogs(nearbyEntries, swappedIds, doneLogNames, gridWindow);
  entries = detached.entries;
  nearbyEntries = detachedNearby.entries;
  for (const e of [...entries, ...nearbyEntries]) if (!e.logId && swappedIds.has(e.id)) e.swapped = true;

  // A log whose planned workout was deleted since stays off the calendar; a coach's workout the client started from
  // the phone's "From your coach" shows as one the client added (isClientAdded).
  const toClientLogs = (list: typeof unplanned.data): ClientLogEntry[] =>
    list.flatMap((l) => {
      if (!l.finished_at || !isClientAdded(l, resolved, fromAdded)) return [];
      const swap = swapText(l, plannedNames);
      return [{ id: l.id, name: l.name, finishedAt: l.finished_at, durationS: secondsBetween(l.started_at, l.finished_at), ...(swap ? { swap } : {}), ...(l.any_time_workout_id ? { anyTime: true as const, exercises: loggedExerciseCount(l) } : {}) }];
    });

  return {
    entries: applyPlannedSwaps(entries, plannedSwaps),
    nearby: applyPlannedSwaps(nearbyEntries, plannedSwaps),
    clientLogs: byFinish([...toClientLogs(unplanned.data), ...detached.moved]),
    nearbyClientLogs: [...toClientLogs(recentOwn.data), ...detachedNearby.moved],
    assignments: assignments.data.map((a) => ({
      id: a.id,
      programId: a.program_id,
      programName: a.program_name,
      startDate: a.start_date,
      endDate: a.end_date ?? a.start_date,
      dates: upcoming.data.flatMap((u) => (u.assignment_id === a.id && u.scheduled_on ? [u.scheduled_on] : [])),
    })),
    library: library.data,
    programs: programs.data.map((p) => ({ id: p.id, name: p.name, weeks: p.weeks, slots: p.program_workouts.map((s) => ({ week: s.week, day: s.day })) })),
    upcomingWorkouts: scheduled.data.flatMap((w) => (w.scheduled_on ? [{ id: w.id, date: w.scheduled_on, name: w.name }] : [])),
    hints: current && pickerHistory ? pickerHints(pickerHistory, library.data) : undefined,
    stickers,
    strength,
    anyTime,
    added: current ? added : [],
    clientZone: knownTimeZone(profile.data?.time_zone),
    mealPlanSpans,
    history,
  };
}
