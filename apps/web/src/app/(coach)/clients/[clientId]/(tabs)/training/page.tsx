import type { Metadata } from 'next';
import { clientPageTitle } from '@/lib/page-titles';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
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
} from '@caltracker/shared';
import type { CalendarView, IsoDate, WorkoutTreeRow } from '@caltracker/shared';
import { isMonth } from '@/components/calendar/format';
import { CALENDAR_OPEN_COOKIE, CALENDAR_VIEW_COOKIE, openFromCookie, viewFromCookie } from '@/components/calendar/view-cookie';
import { Conversation } from '../../../../messages/conversation';
import { loadThread } from '../../../../messages/data';
import messageStyles from '../../../../messages/messages.module.css';
import { cx } from '@/components/ui/cx';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { ClientCalendar, type AssignmentSummary, type CalendarEntry, type ClientLogEntry, type PickerProgram } from '../../client-calendar';
import { getClient } from '@/lib/page-data';
import { StickersPanel } from '../../stickers-panel';
import { StrengthPanel } from '../../strength-panel';
import { loadClientStickers } from '@/lib/client-stickers';
import { loadClientStrength } from '@/lib/client-strength';
import { LiveRefresh } from '@/components/live-refresh';
import { loadPickerHistory, pickerHints } from '@/lib/picker-hints';
import { renderTime } from '@/lib/live-refresh';
import { changesFromPlan, type PlanChangeLogRow } from '@/lib/plan-changes';
import { isClientAdded, resolvedPlanLinks } from '@/lib/plan-links';
import { loadPlannedNames, swapText } from '@/lib/workout-swaps';
import styles from '@/components/calendar/calendar.module.css';

export async function generateMetadata({ params }: { params: Promise<{ clientId: string }> }): Promise<Metadata> {
  return clientPageTitle((await params).clientId, 'Training');
}

// Same cap as the workout library page.
const LIBRARY_LIMIT = 200;
// The last and next workout cards: this many workouts either side of today (UTC, a day either way for the browser's
// zone) are plenty for the browser to pick its own last and next from.
const NEARBY_LIMIT = 10;
const CLIENT_LOG_SELECT = 'id, name, started_at, finished_at, replaces_workout_id, swap_kind, log_blocks(log_exercises(planned_workout_exercise_id))';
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
  'started_logs:workout_logs(id), live_logs:workout_logs(id)';
type CalendarRow = WorkoutTreeRow & {
  customised_at: string | null;
  program_assignments: { program_name: string; programs: { live_sync: boolean } | null } | null;
  done_logs: ({ id: string; name: string; started_at: string; finished_at: string | null; logged_by: string | null } & PlanChangeLogRow)[];
  started_logs: { id: string }[];
  live_logs: { id: string }[];
};

export default async function ClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientId: string }>;
  searchParams: Promise<{
    view?: string | string[];
    from?: string | string[];
    month?: string | string[];
    add?: string | string[];
  }>;
}) {
  const { workspaceId, units, userId } = await requireCoach();
  const [{ clientId }, query] = await Promise.all([params, searchParams]);
  const supabase = await createServerSupabase();
  const client = await getClient(clientId);
  if (!client) notFound();

  // ?view=&from= pick the days on screen. An older ?month=YYYY-MM link opens that month. Without ?view= the view is
  // the one the coach last picked (a cookie), so the first render is already right. "Today" belongs to the coach's
  // browser, not this (UTC) server: without ?from= load around every day the browser's today can be (a day either
  // side of UTC's), and with no view known at all load enough for every view.
  const legacyMonth = isMonth(query.month) ? query.month : null;
  const parsedFrom = IsoDateSchema.safeParse(query.from);
  const jar = await cookies();
  const remembered = viewFromCookie(jar.get(CALENDAR_VIEW_COOKIE)?.value, userId);
  // On a phone the calendar opens compact (closed) unless the coach left it open, or the address comes from the
  // calendar's own navigation (?view=, or an old ?month= link). A bare ?from= (the back link from a workout or log the cards opened) only
  // picks the days, so coming back keeps the phone as the coach left it.
  const rememberedOpen = openFromCookie(jar.get(CALENDAR_OPEN_COOKIE)?.value, userId);
  const viewInAddress = isCalendarView(query.view) || legacyMonth !== null;
  const view: CalendarView | null = isCalendarView(query.view) ? query.view : legacyMonth ? 'month' : remembered;
  const from: IsoDate | null = parsedFrom.success ? parsedFrom.data : legacyMonth ? `${legacyMonth}-01` : null;
  const utcToday = localToday('UTC');
  const { start: rangeStart, end: rangeEnd } = coveringRange(
    view ? [view] : CALENDAR_VIEWS,
    from ? [from] : [addDays(utcToday, -1), addDays(utcToday, 1)],
  );

  const nearby = (before: boolean) => {
    const q = supabase
      .from('workouts')
      .select(CALENDAR_SELECT)
      .eq('workspace_id', workspaceId)
      .eq('client_id', client.id)
      .eq('done_logs.status', 'completed')
      .in('started_logs.status', ['in_progress', 'completed'])
      .eq('live_logs.status', 'in_progress')
      .order('finished_at', { ascending: false, referencedTable: 'done_logs' });
    return before
      ? q.lte('scheduled_on', addDays(utcToday, 1)).order('scheduled_on', { ascending: false }).order('created_at', { ascending: false }).limit(NEARBY_LIMIT)
      : q.gte('scheduled_on', addDays(utcToday, -1)).order('scheduled_on').order('created_at').limit(NEARBY_LIMIT);
  };

  const [workouts, assignments, library, programs, stickers, strength, pickerHistory, scheduled, unplanned, recent, soon, recentOwn] = await Promise.all([
    supabase
      .from('workouts')
      .select(CALENDAR_SELECT)
      .eq('workspace_id', workspaceId)
      .eq('client_id', client.id)
      .gte('scheduled_on', rangeStart)
      .lte('scheduled_on', rangeEnd)
      // Completed logs of each planned workout (a discarded or in-progress one is left out), latest first. Both log
      // embeds are aliased, so each filter applies to its own embed.
      .eq('done_logs.status', 'completed')
      // Started or done (a discarded log doesn't count): Live Sync no longer changes it, so no "Live" tag.
      .in('started_logs.status', ['in_progress', 'completed'])
      .eq('live_logs.status', 'in_progress')
      .order('finished_at', { ascending: false, referencedTable: 'done_logs' })
      .order('scheduled_on')
      .order('created_at'),
    supabase
      .from('program_assignments')
      .select('id, program_id, program_name, start_date, end_date')
      .eq('workspace_id', workspaceId)
      .eq('client_id', client.id)
      .is('cancelled_on', null)
      .gte('end_date', rangeStart)
      .order('start_date'),
    supabase
      .from('workouts')
      .select('id, name')
      .eq('workspace_id', workspaceId)
      .is('client_id', null)
      .order('name')
      .limit(LIBRARY_LIMIT),
    supabase
      .from('programs')
      .select('id, name, weeks, program_workouts(week, day)')
      .eq('workspace_id', workspaceId)
      .order('name'),
    loadClientStickers(supabase, workspaceId, client.id),
    loadClientStrength(supabase, workspaceId, client.id),
    // The pickers' Recent and Most used, and the program picker's default (only needed while they can assign).
    client.removedAt === null ? loadPickerHistory(supabase, workspaceId, userId) : Promise.resolve(null),
    // Everything from the earliest day a program may start (7 days back, a day more for time zones) on, so the
    // assign dialog can warn about days that already have a workout, however far ahead the program runs.
    supabase
      .from('workouts')
      .select('name, scheduled_on')
      .eq('workspace_id', workspaceId)
      .eq('client_id', client.id)
      .gte('scheduled_on', addDays(utcToday, -8))
      .order('scheduled_on'),
    // Workouts the client added themselves: completed logs with no planned workout. They have no planned day, so
    // they go on the day they finished in the coach's browser zone (as Activity shows the time); a day either side of
    // the grid covers every zone. The browser picks the day.
    supabase
      .from('workout_logs')
      .select(CLIENT_LOG_SELECT)
      .eq('workspace_id', workspaceId)
      .eq('client_id', client.id)
      .eq('status', 'completed')
      .is('workout_id', null)
      .gte('finished_at', `${addDays(rangeStart, -1)}T00:00:00Z`)
      .lt('finished_at', `${addDays(rangeEnd, 2)}T00:00:00Z`)
      .order('finished_at'),
    // The last and next workout cards, which may lie outside the days on screen.
    nearby(true),
    nearby(false),
    // The client's own latest workouts, for the Last workout card.
    supabase
      .from('workout_logs')
      .select(CLIENT_LOG_SELECT)
      .eq('workspace_id', workspaceId)
      .eq('client_id', client.id)
      .eq('status', 'completed')
      .is('workout_id', null)
      .not('finished_at', 'is', null)
      .order('finished_at', { ascending: false })
      .limit(NEARBY_LIMIT),
  ]);
  if (workouts.error) throw new Error(`Could not load the calendar: ${workouts.error.message}`);
  if (assignments.error) throw new Error(`Could not load assignments: ${assignments.error.message}`);
  if (library.error) throw new Error(`Could not load workouts: ${library.error.message}`);
  if (programs.error) throw new Error(`Could not load programs: ${programs.error.message}`);
  if (unplanned.error) throw new Error(`Could not load client-added workouts: ${unplanned.error.message}`);
  if (scheduled.error) throw new Error(`Could not load scheduled workouts: ${scheduled.error.message}`);
  if (recent.error) throw new Error(`Could not load recent workouts: ${recent.error.message}`);
  if (recentOwn.error) throw new Error(`Could not load recent client-added workouts: ${recentOwn.error.message}`);
  if (soon.error) throw new Error(`Could not load upcoming workouts: ${soon.error.message}`);

  // Each assignment's dates from yesterday (UTC) on, so the browser can count what "Remove from calendar" removes
  // from its own today.
  const assignmentIds = assignments.data.map((a) => a.id);
  const upcoming = assignmentIds.length
    ? await supabase
        .from('workouts')
        .select('assignment_id, scheduled_on')
        .eq('workspace_id', workspaceId)
        .in('assignment_id', assignmentIds)
        .gte('scheduled_on', addDays(utcToday, -1))
    : { data: [], error: null };
  if (upcoming.error) throw new Error(`Could not load upcoming workouts: ${upcoming.error.message}`);

  // Done is matched by the planned workout (workout_logs.workout_id), never by the log's finish date, so a workout
  // finished at 11 pm in the client's zone stays on its planned day. Only completed logs count: a discarded or
  // in-progress one leaves the workout open (and Missed once its day has passed). The logs come embedded with
  // each workout, so no long id list goes into a URL.
  // "Logged by coach": the log was saved by someone other than the client (a coach of the workspace logging an
  // in-person session). A log whose author's account is gone (logged_by null) says nothing.
  const toEntries = (rows: CalendarRow[]): CalendarEntry[] => rows.flatMap((w) => {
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
        ...(log?.finished_at ? { finishedAt: log.finished_at, durationS: secondsBetween(log.started_at, log.finished_at) } : {}),
        loggedByCoach: log ? isLoggedByCoach({ loggedBy: log.logged_by, clientId: client.id }) : false,
        ...(changes ? { changes } : {}),
        ...(!log && w.live_logs.length > 0 ? { inProgress: true } : {}),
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
  const entries = toEntries(workouts.data as unknown as CalendarRow[]);
  // Oldest first, as the calendar lists them (recent came newest first).
  const nearbyEntries = toEntries([...(recent.data as unknown as CalendarRow[])].reverse().concat(soon.data as unknown as CalendarRow[]));
  // "In Library" in a workout's ⋯ menu: still exactly a library workout (an untouched copy of one that hasn't changed).
  // Only uncustomised copies can be; a failed check just offers "Save to Library" (which then asks on a name clash).
  const maybeInLibrary = (workouts.data as unknown as CalendarRow[]).filter((w) => w.customised_at === null).map((w) => w.id);
  if (maybeInLibrary.length > 0 && client.removedAt === null) {
    const { data: inLibrary } = await supabase.rpc('untouched_library_copies', { p_ids: maybeInLibrary });
    const ids = new Set(inLibrary ?? []);
    for (const e of entries) if (ids.has(e.id)) e.inLibrary = true;
  }
  // Swap today's workout: the client's own workouts done instead of a planned one say so ("Swapped A for B"), and the
  // planned workouts they replaced say "Swapped" instead of Missed. Neither read is worth an error page.
  const plannedNames = await loadPlannedNames(supabase, workspaceId, [...unplanned.data, ...recentOwn.data]).catch(() => new Map<string, string>());
  const plannedIds = [...entries, ...nearbyEntries].map((e) => e.id);
  const swappedIds = new Set<string>();
  if (plannedIds.length > 0) {
    const { data: swapLogs } = await supabase
      .from('workout_logs')
      .select('replaces_workout_id')
      .eq('workspace_id', workspaceId)
      .eq('client_id', client.id)
      .eq('status', 'completed')
      .in('replaces_workout_id', [...new Set(plannedIds)]);
    for (const l of swapLogs ?? []) if (l.replaces_workout_id) swappedIds.add(l.replaces_workout_id);
  }
  for (const e of [...entries, ...nearbyEntries]) if (!e.logId && swappedIds.has(e.id)) e.swapped = true;
  // A log whose planned workout was deleted since also has no workout_id, but its exercises still point at the plan:
  // that one was planned, not added by the client, so it stays off the calendar with the workout the coach deleted. A
  // coach's workout the client started from the phone's "From your coach" also points at its plan, but that plan still
  // exists, so it shows here as a workout the client added (isClientAdded). It never marks the planned workout done:
  // done is matched by workout_id only.
  const resolved = await resolvedPlanLinks(supabase, workspaceId, [...unplanned.data, ...recentOwn.data]);
  const toClientLogs = (rows: typeof unplanned.data): ClientLogEntry[] =>
    rows.flatMap((l) => {
      if (!l.finished_at || !isClientAdded(l, resolved)) return [];
      const swap = swapText(l, plannedNames);
      return [{ id: l.id, name: l.name, finishedAt: l.finished_at, durationS: secondsBetween(l.started_at, l.finished_at), ...(swap ? { swap } : {}) }];
    });
  const clientLogs = toClientLogs(unplanned.data);
  const nearbyClientLogs = toClientLogs(recentOwn.data);
  const summaries: AssignmentSummary[] = assignments.data.map((a) => ({
    id: a.id,
    programId: a.program_id,
    programName: a.program_name,
    startDate: a.start_date,
    endDate: a.end_date ?? a.start_date,
    dates: upcoming.data.flatMap((u) => (u.assignment_id === a.id && u.scheduled_on ? [u.scheduled_on] : [])),
  }));
  const pickerPrograms: PickerProgram[] = programs.data.map((p) => ({
    id: p.id,
    name: p.name,
    weeks: p.weeks,
    slots: p.program_workouts.map((s) => ({ week: s.week, day: s.day })),
  }));

  const hints = pickerHistory ? pickerHints(pickerHistory, library.data) : undefined;

  // A past client's chat history stays readable here (read-only).
  const history = client.removedAt !== null ? await loadThread(supabase, workspaceId, userId, client) : null;

  return (
    <div className={styles.page}>
      <LiveRefresh on={[{ table: 'workout_logs', filter: `client_id=eq.${client.id}` }]} renderedAt={renderTime()} />
      {/* The calendar (assign a program, add a workout) comes first; stickers, bests and strength sit below. */}
      <ClientCalendar
        client={client}
        coachId={userId}
        view={view}
        from={from}
        entries={entries}
        clientLogs={clientLogs}
        assignments={summaries}
        library={library.data}
        programs={pickerPrograms}
        upcomingWorkouts={scheduled.data.flatMap((w) => (w.scheduled_on ? [{ date: w.scheduled_on, name: w.name }] : []))}
        {...(hints ? { hints } : {})}
        nearby={nearbyEntries}
        calendarOpen={rememberedOpen}
        nearbyClientLogs={nearbyClientLogs}
        viewInAddress={viewInAddress}
        openOnLoad={query.add === 'workout' || query.add === 'program' ? query.add : null}
        units={units}
        workspaceId={workspaceId}
      />
      <StickersPanel data={stickers} units={units} />
      <StrengthPanel data={strength} units={units} />
      {history ? (
        // The client header's "Message history" link lands here.
        <section id="message-history" aria-labelledby="history-heading">
          <h2 id="history-heading" className={styles.historyHeading}>Messages</h2>
          <div className={cx(messageStyles.pane, messageStyles.embedded)}>
            <Conversation
              key={client.id}
              conversationId={history.conversationId}
              workspaceId={workspaceId}
              me={userId}
              clientId={client.id}
              clientName={client.name}
              rows={history.rows}
              theirReadAt={history.theirReadAt}
              readOnly
              embedded
            />
          </div>
        </section>
      ) : null}
    </div>
  );
}
