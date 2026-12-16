import { addDays, diffDays, localDateOf, type IsoDate } from '../dates/dates';
import { WEEKDAYS_LONG, formatPlainDay, formatTimeOfDay } from '../dates/format';
import { safeTimeZone } from '../awards/history';

/**
 * Coach-assigned tasks (boards TK1–TK4): "Send me a photo of your fridge", "Walk 8,000 steps daily". Only coaches
 * create them; the client ticks them done (or undoes it). A task can repeat daily or weekly: each day (or week) is an
 * occurrence that is done on its own, so a repeating task comes back for the next occurrence.
 *
 * Mirrors the database (supabase/migrations/20261121008000_client_tasks.sql):
 * - a one-off task (repeat 'none') is done once it has a completion (occurred_on null), whatever its due date;
 * - a repeating task needs a due date: the first occurrence. Later ones fall every day or every 7 days after it. A
 *   completion records the occurrence it was for (occurred_on), so ticking today's walk leaves tomorrow's open.
 * Repeating tasks are never overdue: a missed day just passes and the next occurrence takes its place.
 */

export const TASK_REPEATS = ['none', 'daily', 'weekly'] as const;
export type TaskRepeat = (typeof TASK_REPEATS)[number];
export const TASK_REPEAT_LABELS: Record<TaskRepeat, string> = { none: 'None', daily: 'Daily', weekly: 'Weekly' };

/**
 * What a task asks for. 'general' is a to-do the client ticks done. 'inbody_scan' leads to the InBody scan form in the
 * app: saving the scan completes the task (save_body_measurement, migration 20261205300000_client_inbody_scan.sql).
 */
export const TASK_KINDS = ['general', 'inbody_scan'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export const TASK_KIND_LABELS: Record<TaskKind, string> = { general: 'To-do', inbody_scan: 'InBody scan' };
/** The title a new InBody scan task starts with on the coach's form. */
export const INBODY_TASK_TITLE = 'InBody scan';

/**
 * Whether tapping the task opens the InBody scan form: only a task the coach made an InBody scan task (Type › InBody
 * scan). Old to-dos titled just "InBody scan" became one in migration 20261205300000; any other to-do keeps its tick.
 */
export function taskOpensScan(task: Pick<ClientTask, 'kind'>): boolean {
  return task.kind === 'inbody_scan';
}

export const TASK_TITLE_MAX_LENGTH = 200;
export const TASK_NOTE_MAX_LENGTH = 1000;
/** How many clients one "Assign task" may go to at once ("+ Client"). */
export const TASK_MAX_CLIENTS = 50;

export type TaskCompletion = {
  /** The occurrence it was for (repeating tasks), null for a one-off. */
  occurredOn: IsoDate | null;
  completedAt: string;
  completedBy: string | null;
};

export type ClientTask = {
  id: string;
  clientId: string;
  title: string;
  note: string;
  dueOn: IsoDate | null;
  repeat: TaskRepeat;
  kind: TaskKind;
  createdBy: string | null;
  createdAt: string;
  completions: readonly TaskCompletion[];
};

export type TaskStatus =
  /** A one-off past its due date. */
  | 'overdue'
  /** A one-off due today, or a repeating task's occurrence that falls today. */
  | 'due_today'
  /** Open, not due today: a one-off with a later (or no) due date, or a weekly task's occurrence earlier this week. */
  | 'open'
  /** A repeating task whose first occurrence is still ahead (not shown to the client yet). */
  | 'upcoming'
  | 'done';

export type TaskState = {
  task: ClientTask;
  status: TaskStatus;
  /** The occurrence it is about: a repeating task's current (or first, while upcoming) occurrence; null for one-offs. */
  occurrence: IsoDate | null;
  /** When it was done (this occurrence, for a repeating task), else null. */
  doneAt: string | null;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** A real YYYY-MM-DD calendar date (2026-02-30 is not). */
const isIso = (d: string) => ISO.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/**
 * A repeating task's occurrence on or before `day` (the latest one), or null before its first. One-offs have none.
 */
export function occurrenceOn(task: Pick<ClientTask, 'dueOn' | 'repeat'>, day: IsoDate): IsoDate | null {
  if (task.repeat === 'none' || task.dueOn === null) return null;
  const since = diffDays(task.dueOn, day);
  if (since < 0) return null;
  return task.repeat === 'daily' ? day : addDays(task.dueOn, since - (since % 7));
}

/** The first occurrence after `day` (repeating tasks), or null for a one-off. */
export function nextOccurrence(task: Pick<ClientTask, 'dueOn' | 'repeat'>, day: IsoDate): IsoDate | null {
  if (task.repeat === 'none' || task.dueOn === null) return null;
  if (day < task.dueOn) return task.dueOn;
  const current = occurrenceOn(task, day)!;
  return addDays(current, task.repeat === 'daily' ? 1 : 7);
}

/** Whether `day` is a due day: a one-off's due date, or a day a repeating task's occurrence falls on. */
export function isDueOn(task: Pick<ClientTask, 'dueOn' | 'repeat'>, day: IsoDate): boolean {
  if (task.dueOn === null) return false;
  if (task.repeat === 'none') return task.dueOn === day;
  return occurrenceOn(task, day) === day;
}

const latest = (list: readonly TaskCompletion[]): string | null =>
  list.reduce<string | null>((max, c) => (max === null || c.completedAt > max ? c.completedAt : max), null);

/** Where a task stands on `today` (the viewer's local day). */
export function taskState(task: ClientTask, today: IsoDate): TaskState {
  if (task.repeat === 'none') {
    const doneAt = latest(task.completions.filter((c) => c.occurredOn === null));
    if (doneAt) return { task, status: 'done', occurrence: null, doneAt };
    const status: TaskStatus =
      task.dueOn === null ? 'open' : task.dueOn < today ? 'overdue' : task.dueOn === today ? 'due_today' : 'open';
    return { task, status, occurrence: null, doneAt: null };
  }
  const occurrence = occurrenceOn(task, today);
  if (occurrence === null) return { task, status: 'upcoming', occurrence: task.dueOn, doneAt: null };
  const doneAt = latest(task.completions.filter((c) => c.occurredOn === occurrence));
  if (doneAt) return { task, status: 'done', occurrence, doneAt };
  return { task, status: occurrence === today ? 'due_today' : 'open', occurrence, doneAt: null };
}

/** Sort rank: overdue, then due today, then open with a date, then open without one, then upcoming. */
function rank(s: TaskState): number {
  switch (s.status) {
    case 'overdue':
      return 0;
    case 'due_today':
      return 1;
    case 'open':
      return s.occurrence !== null || s.task.dueOn !== null ? 2 : 3;
    case 'upcoming':
      return 4;
    case 'done':
      return 5;
  }
}

const sortDate = (s: TaskState): string => s.occurrence ?? s.task.dueOn ?? '9999-12-31';

/**
 * The open tasks, most urgent first: overdue (oldest first), due today, then by date, then those with no date (oldest
 * first). `includeUpcoming` adds repeating tasks that haven't started yet (the coach sees them, the client doesn't).
 */
export function openTasks(tasks: readonly ClientTask[], today: IsoDate, { includeUpcoming = false } = {}): TaskState[] {
  return tasks
    .map((t) => taskState(t, today))
    .filter((s) => s.status !== 'done' && (includeUpcoming || s.status !== 'upcoming'))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        sortDate(a).localeCompare(sortDate(b)) ||
        a.task.createdAt.localeCompare(b.task.createdAt) ||
        a.task.id.localeCompare(b.task.id),
    );
}

/** The done tasks (this occurrence, for repeating ones), most recently done first. */
export function doneTasks(tasks: readonly ClientTask[], today: IsoDate): TaskState[] {
  return tasks
    .map((t) => taskState(t, today))
    .filter((s) => s.status === 'done')
    .sort((a, b) => b.doneAt!.localeCompare(a.doneAt!) || a.task.id.localeCompare(b.task.id));
}

/**
 * The completion a tick adds: the occurrence it is for (the current one for a repeating task, null for a one-off).
 * Null when there is nothing to tick (already done, or a repeating task that hasn't started).
 */
export function completionFor(task: ClientTask, today: IsoDate): { occurredOn: IsoDate | null } | null {
  const s = taskState(task, today);
  if (s.status === 'done' || s.status === 'upcoming') return null;
  return { occurredOn: s.occurrence };
}

/** The completion an undo removes: the one that made the task done today, or null when it isn't done. */
export function completionToUndo(task: ClientTask, today: IsoDate): { occurredOn: IsoDate | null } | null {
  const s = taskState(task, today);
  return s.status === 'done' ? { occurredOn: s.occurrence } : null;
}

export type TaskMetaTone = 'overdue' | 'plain';
export type TaskMeta = { icon: 'warning' | 'repeat' | 'calendar' | null; text: string; tone: TaskMetaTone };

/**
 * The line under an open task's title (TK1 for the coach, TK3/TK4 for the client):
 *   overdue        coach "Overdue · Thu 19 Nov" (red, with a warning icon: never colour alone); client "Past due · Thu 19 Nov" (neutral)
 *   repeating      coach "Daily" / "Weekly · Mondays"; client "Today · repeats daily"
 *   due date       "Due today" / "Due Fri 27 Nov"
 *   upcoming       "Starts Fri 27 Nov · daily"
 * Null for an open one-off with no due date.
 */
export function taskMeta(s: TaskState, today: IsoDate, audience: 'coach' | 'client'): TaskMeta | null {
  const { task } = s;
  if (s.status === 'overdue' && audience === 'client') return { icon: 'calendar', text: `Past due · ${formatPlainDay(task.dueOn!)}`, tone: 'plain' };
  if (s.status === 'overdue') return { icon: 'warning', text: `Overdue · ${formatPlainDay(task.dueOn!)}`, tone: 'overdue' };
  if (task.repeat !== 'none') {
    const word = task.repeat === 'daily' ? 'daily' : 'weekly';
    if (s.status === 'upcoming') return { icon: 'repeat', text: `Starts ${formatPlainDay(task.dueOn!)} · ${word}`, tone: 'plain' };
    if (audience === 'coach') {
      return { icon: 'repeat', text: task.repeat === 'daily' ? 'Daily' : `Weekly · ${weekdayPlural(task.dueOn!)}`, tone: 'plain' };
    }
    const when = s.occurrence === today ? 'Today' : s.occurrence ? `Since ${formatPlainDay(s.occurrence)}` : 'Today';
    return { icon: 'repeat', text: `${when} · repeats ${word}`, tone: 'plain' };
  }
  if (task.dueOn === null) return null;
  if (task.dueOn === today) return { icon: 'calendar', text: 'Due today', tone: 'plain' };
  return { icon: 'calendar', text: `Due ${formatPlainDay(task.dueOn)}`, tone: 'plain' };
}

/** "Mondays": the weekday a weekly task falls on. */
function weekdayPlural(day: IsoDate): string {
  return `${WEEKDAYS_LONG[new Date(`${day}T00:00:00Z`).getUTCDay()]}s`;
}

/**
 * When a done task was ticked: coach "Done Wed 18 Nov, 8:14 pm" (TK1), client "Done Wed 18 Nov" (TK4). In the
 * viewer's time zone unless one is given; "today" reads as "Done today".
 */
export function taskDoneText(doneAt: string, today: IsoDate, { withTime, timeZone }: { withTime: boolean; timeZone?: string }): string {
  const day = localDateOf(doneAt, timeZone);
  const dayText = day === today ? 'today' : formatPlainDay(day);
  return withTime ? `Done ${dayText}, ${formatTimeOfDay(doneAt, timeZone)}` : `Done ${dayText}`;
}

/** kind: left out (an older page) means a to-do. */
export type TaskInput = { title: string; note: string; dueOn: IsoDate | null; repeat: string; kind?: string };
export type TaskCheck =
  | { ok: true; value: { title: string; note: string; due_on: IsoDate | null; repeat: TaskRepeat; kind: TaskKind } }
  | { ok: false; field: 'title' | 'note' | 'dueOn' | 'repeat' | 'kind'; error: string };

/**
 * Checks the "New task" / "Edit task" form (TK2): a task (required, up to 200 characters), an optional note, an
 * optional due date, and the repeat. A repeating task with no due date starts `today`.
 */
export function validateTask(input: TaskInput, today: IsoDate): TaskCheck {
  const title = input.title.trim().replace(/\s+/g, ' ');
  if (title === '') return { ok: false, field: 'title', error: 'Write the task.' };
  if (title.length > TASK_TITLE_MAX_LENGTH) return { ok: false, field: 'title', error: `Keep the task to ${TASK_TITLE_MAX_LENGTH} characters.` };
  const note = input.note.trim();
  if (note.length > TASK_NOTE_MAX_LENGTH) return { ok: false, field: 'note', error: `Keep the note to ${TASK_NOTE_MAX_LENGTH} characters.` };
  if (!(TASK_REPEATS as readonly string[]).includes(input.repeat)) return { ok: false, field: 'repeat', error: 'Pick None, Daily or Weekly.' };
  const repeat = input.repeat as TaskRepeat;
  let dueOn = input.dueOn === null || input.dueOn === '' ? null : input.dueOn;
  if (dueOn !== null && (!isIso(dueOn) || dueOn < '2000-01-01' || dueOn > '2100-12-31')) return { ok: false, field: 'dueOn', error: 'Pick a valid date.' };
  if (repeat !== 'none' && dueOn === null) dueOn = today;
  const kind = input.kind ?? 'general';
  if (!(TASK_KINDS as readonly string[]).includes(kind)) return { ok: false, field: 'kind', error: 'Pick To-do or InBody scan.' };
  return { ok: true, value: { title, note, due_on: dueOn, repeat, kind: kind as TaskKind } };
}

/** The "Due" chips of TK2: None, Today, Tomorrow, or a picked date. */
export type DueChoice = 'none' | 'today' | 'tomorrow' | 'date';
export function dueChoiceOf(dueOn: IsoDate | null, today: IsoDate): DueChoice {
  if (dueOn === null) return 'none';
  if (dueOn === today) return 'today';
  if (dueOn === addDays(today, 1)) return 'tomorrow';
  return 'date';
}

/** The columns both apps read, with the task's completions embedded. */
export const TASK_SELECT = 'id, client_id, title, note, due_on, repeat, kind, created_by, created_at, client_task_completions(occurred_on, completed_at, completed_by)';

export type TaskRow = {
  id: string;
  client_id: string;
  title: string;
  note: string;
  due_on: string | null;
  repeat: string;
  /** Missing on a row read before task types existed (an older select): a to-do. */
  kind?: string | null;
  created_by: string | null;
  created_at: string;
  client_task_completions: readonly { occurred_on: string | null; completed_at: string; completed_by: string | null }[] | null;
};

/** A row as the apps use it. An unknown repeat (from a newer database) reads as a one-off. */
export function rowToTask(r: TaskRow): ClientTask {
  return {
    id: r.id,
    clientId: r.client_id,
    title: r.title,
    note: r.note,
    dueOn: r.due_on,
    repeat: (TASK_REPEATS as readonly string[]).includes(r.repeat) ? (r.repeat as TaskRepeat) : 'none',
    kind: r.kind === 'inbody_scan' ? 'inbody_scan' : 'general',
    createdBy: r.created_by,
    createdAt: r.created_at,
    completions: (r.client_task_completions ?? []).map((c) => ({ occurredOn: c.occurred_on, completedAt: c.completed_at, completedBy: c.completed_by })),
  };
}

/**
 * The zone a client's task days are counted in: their own (profiles.time_zone) when it is set and valid, else the
 * viewer's (as public.client_zone falls back to the coach's). 'UTC' is the column's default, so it counts as not set.
 */
export function taskZoneFor(clientZone: string | null | undefined, viewerZone: string): string {
  if (clientZone && clientZone !== 'UTC' && safeTimeZone(clientZone) === clientZone) return clientZone;
  return viewerZone;
}

/**
 * "Today" for a client's tasks, on the coach's screen: the client's day, not the coach's, so overdue, "Due today" and
 * the occurrence "Mark done" ticks match what the client's phone shows.
 */
export function taskTodayFor(now: Date, clientZone: string | null | undefined, viewerZone: string): IsoDate {
  return localDateOf(now, taskZoneFor(clientZone, viewerZone));
}
