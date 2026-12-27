// The Workouts tab's copy saved on the phone: this week's plan, Coming up and the week's logs (so a finished or
// coach-logged workout still reads Done or in progress without signal, and Start is never offered twice). Pure, so
// it is unit tested; workouts-api.ts reads and writes it.
import { LOG_STATUSES, parseWorkoutDocLenient, type AnyTimeSession, type IsoDate } from '@caltracker/shared';
import type { AnyTimeData, AnyTimeEntry } from './any-time-logic';
import { isExtraLog, type ExtraLog } from './extra-logs';
import type { LogForDay } from './log-api';
import type { PlannedWorkout } from './workouts-plan';

export type CachedPlan = {
  weekStart: IsoDate;
  week: PlannedWorkout[];
  comingUp: PlannedWorkout[];
  logs: LogForDay[];
  /** The week's extra workouts (not on the plan: extra-logs.ts). Missing in copies saved before they showed. */
  extras?: ExtraLog[];
  /** The Any time list (shared workouts with no day) and its sessions, so it still lists, starts and resumes without signal. Missing in older copies. */
  anyTime?: AnyTimeData;
  /** When this copy was saved (ms). Missing in copies saved before Today kept the week ready (week-warm.ts). */
  savedAt?: number;
};

/** A saved LogForDay that can be trusted to drive Done ✓ and Resume. */
export function isLogForDay(v: unknown): v is LogForDay {
  const l = v as LogForDay;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof l.id === 'string' &&
    typeof l.workoutId === 'string' &&
    LOG_STATUSES.includes(l.status) &&
    typeof l.startedAt === 'string' &&
    typeof l.lastActivityAt === 'string'
  );
}

function validPlanned(v: unknown): PlannedWorkout | null {
  const p = v as Partial<PlannedWorkout> | null;
  if (typeof p !== 'object' || p === null || typeof p.scheduledOn !== 'string') return null;
  const doc = parseWorkoutDocLenient(p.doc);
  if (!doc.success) return null;
  const day = p.programDay;
  const programDay = day && typeof day.week === 'number' && typeof day.day === 'number' ? { week: day.week, day: day.day } : null;
  return {
    doc: doc.data,
    scheduledOn: p.scheduledOn,
    programName: typeof p.programName === 'string' ? p.programName : null,
    programDay,
    ...(p.anyTime === true ? { anyTime: true } : {}),
    ...(typeof p.fromAnyTimeId === 'string' ? { fromAnyTimeId: p.fromAnyTimeId } : {}),
  };
}

function validEntry(v: unknown): AnyTimeEntry | null {
  const e = v as Partial<AnyTimeEntry> | null;
  if (typeof e !== 'object' || e === null || typeof e.createdAt !== 'string') return null;
  const doc = parseWorkoutDocLenient(e.doc);
  return doc.success ? { doc: doc.data, createdAt: e.createdAt } : null;
}

const SESSION_STATUSES = ['in_progress', 'completed'];

function validSession(v: unknown): AnyTimeSession | null {
  const s = v as Partial<AnyTimeSession> | null;
  if (typeof s !== 'object' || s === null || typeof s.id !== 'string' || typeof s.anyTimeWorkoutId !== 'string') return null;
  if (typeof s.status !== 'string' || !SESSION_STATUSES.includes(s.status) || typeof s.startedAt !== 'string') return null;
  if (s.finishedAt !== null && typeof s.finishedAt !== 'string') return null;
  if (s.workoutId !== null && typeof s.workoutId !== 'string') return null;
  return { id: s.id, anyTimeWorkoutId: s.anyTimeWorkoutId, workoutId: s.workoutId, status: s.status, startedAt: s.startedAt, finishedAt: s.finishedAt };
}

function validAnyTime(v: unknown): AnyTimeData | undefined {
  const a = v as { items?: unknown; sessions?: unknown } | null;
  if (typeof a !== 'object' || a === null || !Array.isArray(a.items)) return undefined;
  const sessions = Array.isArray(a.sessions) ? a.sessions : [];
  return {
    items: a.items.map(validEntry).filter((x): x is AnyTimeEntry => x !== null),
    sessions: sessions.map(validSession).filter((x): x is AnyTimeSession => x !== null),
  };
}

/** The saved plan, or null when there is none or it is unreadable. Unreadable workouts and logs are dropped. */
export function parseCachedPlan(raw: string | null): CachedPlan | null {
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as { weekStart?: unknown; week?: unknown; comingUp?: unknown; logs?: unknown; extras?: unknown; anyTime?: unknown; savedAt?: unknown };
    if (typeof v.weekStart !== 'string' || !Array.isArray(v.week) || !Array.isArray(v.comingUp)) return null;
    const list = (xs: unknown[]) => xs.map(validPlanned).filter((x): x is PlannedWorkout => x !== null);
    const logs = Array.isArray(v.logs) ? v.logs.filter(isLogForDay) : [];
    const extras = Array.isArray(v.extras) ? v.extras.filter(isExtraLog) : [];
    const anyTime = validAnyTime(v.anyTime);
    const savedAt = typeof v.savedAt === 'number' && Number.isFinite(v.savedAt) ? v.savedAt : undefined;
    return {
      weekStart: v.weekStart,
      week: list(v.week),
      comingUp: list(v.comingUp),
      logs,
      extras,
      ...(anyTime ? { anyTime } : {}),
      ...(savedAt !== undefined ? { savedAt } : {}),
    };
  } catch {
    return null;
  }
}

/** The week's logs: the server's when they could be read (`fresh`), else the saved ones of the same week. */
export function logsForWeek(fresh: LogForDay[] | null, cached: CachedPlan | null, weekStart: IsoDate): LogForDay[] {
  if (fresh !== null) return fresh;
  return cached?.weekStart === weekStart ? cached.logs : [];
}

/** The week's extra workouts: the server's when they could be read, else the saved ones of the same week. */
export function extrasForWeek(fresh: ExtraLog[] | null, cached: CachedPlan | null, weekStart: IsoDate): ExtraLog[] {
  if (fresh !== null) return fresh;
  return cached?.weekStart === weekStart ? (cached.extras ?? []) : [];
}

/** The saved logs of one workout (for its Preview without signal). */
export function logsOfWorkout(cached: CachedPlan | null, workoutId: string): LogForDay[] {
  return cached?.logs.filter((l) => l.workoutId === workoutId) ?? [];
}

/**
 * The Any time list: the server's when it could be read (`fresh`), else the saved one (any week's: it has no week). Null
 * when neither is there: not known, which is not the same as an empty list (never save it as one).
 */
export function anyTimeFor(fresh: AnyTimeData | null, cached: CachedPlan | null): AnyTimeData | null {
  return fresh ?? cached?.anyTime ?? null;
}

/**
 * What the Workouts tab writes after its own load, or null to leave the saved copy alone. A whole week (every part
 * read just now) gets the time. A week with a part that could not be read gets none, so Today's background read
 * (week-warm.ts) still repairs it at the next load, and it never replaces a whole copy of the same week.
 */
export function planToSave(plan: Omit<CachedPlan, 'savedAt'>, whole: boolean, saved: CachedPlan | null, now: number): CachedPlan | null {
  if (whole) return { ...plan, savedAt: now };
  if (saved && saved.weekStart === plan.weekStart && typeof saved.savedAt === 'number') return null;
  return { ...plan };
}
