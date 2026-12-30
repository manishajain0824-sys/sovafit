// Logger v2's Last time sheet (who sees it: lib/logger-v2-flag.ts): an exercise's last few sessions, read from the client's own
// finished logs (RLS: their own only), each shown in the Sets card style with its best set, total, trend and notes.
// Pure: the query is in past-sessions-api.ts, the sheet only draws this.
import { amrapLabel, amrapResultText, doneBeforeSwapSetIds, parseLogSwapSnapshotLenient, pastSummary, readFinishNotes, topSetTrend, type LogExerciseDoc, type PastSummary, type SetType, weightUnitOf, type UnitsLike } from '@caltracker/shared';
import type { LastResultSet, LastResults } from './log-api';

/** How many sessions the sheet swipes through. */
export const PAST_SESSIONS = 5;

export type PastSession = {
  logId: string | null;
  finishedAt: string;
  /** The workout's name ("Full Body A"); null when unknown (the offline copy of last time). */
  workoutName: string | null;
  /** `beforeSwap`: done on another exercise before a swap to this one, so never its best set. */
  sets: (LastResultSet & { beforeSwap?: true })[];
  /** The client's note on the exercise that day, else their note on the workout. */
  myNote: string | null;
  /** The coach's comments on that workout, oldest first. */
  coachNotes: string[];
  /** The AMRAPs it was in that day ("AMRAP · 20 min", "14 rounds · 70 reps"); their sets are not in `sets`. */
  amrap?: AmrapLine[];
};

export type AmrapLine = { label: string; text: string };

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const SET_TYPES: readonly SetType[] = ['warmup', 'normal', 'drop'];

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter((x): x is Row => typeof x === 'object' && x !== null) : []);
const byPosition = (a: Row, b: Row) => (num(a.position) ?? 0) - (num(b.position) ?? 0);

/** One AMRAP block's line for this exercise: its rounds and reps; none when nothing was counted. */
function amrapLines(block: Row): AmrapLine[] {
  const seconds = num(block.amrap_seconds);
  if (seconds === null) return [];
  const done = rows(block.log_exercises)
    .flatMap((e) => rows(e.log_sets))
    .filter((s) => s.completed_at !== null && s.completed_at !== undefined);
  if (done.length === 0) return [];
  const reps = done.reduce((n, s) => n + (num(s.actual_reps) ?? 0), 0);
  return [{ label: amrapLabel({ amrap: { seconds } }), text: amrapResultText(num(block.amrap_rounds) ?? 0, reps) }];
}

/** The sets of one row done on another exercise before a swap to this one (shared doneBeforeSwapSetIds). */
function beforeSwap(e: Row): ReadonlySet<unknown> {
  const swappedFrom = parseLogSwapSnapshotLenient(e.swapped_from);
  if (!swappedFrom || typeof e.exercise_id !== 'string') return new Set();
  const sets = rows(e.log_sets).flatMap((s) => (typeof s.id === 'string' ? [{ id: s.id, completedAt: str(s.completed_at) }] : []));
  return doneBeforeSwapSetIds({ exerciseId: e.exercise_id, swappedFrom, sets });
}

/**
 * The query's rows (finished logs, newest first, each with only this exercise's blocks and exercises embedded) as
 * sessions: done sets only, in order; an exercise done twice in one workout reads as one session, in page order.
 * Unreadable rows are skipped, never thrown.
 */
export function parsePastSessions(data: unknown, comments: ReadonlyArray<{ logId: string; body: string }> = []): PastSession[] {
  return rows(data).flatMap((log): PastSession[] => {
    const id = str(log.id);
    const finishedAt = str(log.finished_at);
    if (!id || !finishedAt) return [];
    const blocks = rows(log.log_blocks).sort(byPosition);
    const exercises = blocks.flatMap((b) => rows(b.log_exercises).sort(byPosition));
    const amrap = blocks.flatMap(amrapLines);
    // An AMRAP's one set holds all its reps: it is a line of its own, never a row of the table.
    const plain = blocks.filter((b) => num(b.amrap_seconds) === null).flatMap((b) => rows(b.log_exercises).sort(byPosition));
    const sets: PastSession['sets'] = plain.flatMap((e) => {
      const other = beforeSwap(e);
      return rows(e.log_sets)
        .sort(byPosition)
        .filter((s) => s.completed_at !== null && s.completed_at !== undefined && SET_TYPES.includes(s.set_type as SetType))
        .map((s) => ({
          setType: s.set_type as SetType,
          actualReps: num(s.actual_reps),
          actualWeightKg: num(s.actual_weight_kg),
          actualDurationS: num(s.actual_duration_s),
          actualDistanceM: num(s.actual_distance_m),
          ...(s.actual_incline_pct !== undefined ? { actualInclinePct: num(s.actual_incline_pct) } : {}),
          ...(s.actual_level !== undefined ? { actualLevel: num(s.actual_level) } : {}),
          ...(other.has(s.id) ? { beforeSwap: true as const } : {}),
        }));
    });
    if (sets.length === 0 && amrap.length === 0) return [];
    const exerciseNote = exercises.map((e) => str(e.note)).find((n) => n !== null) ?? null;
    const workoutNote = str(readFinishNotes(str(log.notes)).note);
    return [
      {
        logId: id,
        finishedAt,
        workoutName: str(log.name),
        sets,
        myNote: exerciseNote ?? workoutNote,
        coachNotes: comments.filter((c) => c.logId === id).map((c) => c.body.trim()).filter((b) => b !== ''),
        ...(amrap.length > 0 ? { amrap } : {}),
      },
    ];
  });
}

/**
 * What the sheet shows: the fetched sessions; before they arrive (or offline, or on a failure) the one session the
 * logger already has (last_results, the current Last time's data), so the sheet never waits on the network.
 */
export function sessionsToShow(fetched: readonly PastSession[] | null, last: LastResults[string] | undefined): PastSession[] {
  if (fetched && fetched.length > 0) return fetched.slice(0, PAST_SESSIONS);
  if (!last || last.sets.length === 0) return [];
  return [{ logId: null, finishedAt: last.finishedAt, workoutName: null, sets: last.sets, myNote: null, coachNotes: [] }];
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "29 Nov" in the phone's time zone; "29 Nov 2025" when not this year. */
export function shortDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const year = d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
}

/** "Sun 29 Nov · Full Body A" (the workout's name when known). */
export function sessionWhen(s: Pick<PastSession, 'finishedAt' | 'workoutName'>, now: Date = new Date()): string {
  const d = new Date(s.finishedAt);
  const day = `${DAYS[d.getDay()]} ${shortDate(s.finishedAt, now)}`;
  return s.workoutName ? `${day} · ${s.workoutName}` : day;
}

/** "Last time", then "2 sessions ago", "3 sessions ago". */
export function sessionTitle(index: number): string {
  return index === 0 ? 'Last session' : `${index + 1} sessions ago`;
}

export type SheetPage = {
  title: string;
  when: string;
  summary: PastSummary;
  /** "Top set ↑ 5 lb vs 22 Nov"; null without a session before it to compare with. */
  trend: { text: string; dir: 'up' | 'down' | 'same' } | null;
  notes: Array<{ who: string; text: string }>;
  /** As in the session, `beforeSwap` included: "Use these numbers" leaves those out. */
  sets: PastSession['sets'];
  /** As in the session. */
  amrap?: AmrapLine[];
};

/** The phone's calendar day of a time ("2026-11-30"). */
const dayOf = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** "Thu 26 Nov": the day the trend compares with, never just a date that could be read as the same day. */
export function compareLabel(iso: string, now: Date = new Date()): string {
  return `${DAYS[new Date(iso).getDay()]} ${shortDate(iso, now)}`;
}

/**
 * One page per session, newest first. Each compares its best set with the previous session on a DIFFERENT day (a
 * second session the same day is skipped, so it never reads as compared with itself): "Top set ↑ 5 lb vs Thu 26 Nov".
 * A session with no earlier day to compare says "First time logged" when the list holds every session there is
 * (`complete`); otherwise (an older one may exist past the list, or only the offline copy is here) no trend.
 */
export function sheetPages(
  ex: Pick<LogExerciseDoc, 'trackingType' | 'exerciseName'> & Pick<Partial<LogExerciseDoc>, 'weightPerSide'>,
  sessions: readonly PastSession[],
  units: UnitsLike,
  coachName: string | null,
  now: Date = new Date(),
  /** The list holds every session there is (fetched, and fewer than PAST_SESSIONS): only then "First time logged". */
  complete = false,
): SheetPage[] {
  const summaries = sessions.map((s) => pastSummary(ex, s.sets, weightUnitOf(units)));
  return sessions.map((s, i) => {
    const earlier = (o: PastSession, k: number) => k > i && dayOf(o.finishedAt) !== dayOf(s.finishedAt);
    // Only sessions with sets have a best set to compare; one with AMRAPs alone has none.
    const j = s.sets.length === 0 ? -1 : sessions.findIndex((o, k) => earlier(o, k) && o.sets.length > 0);
    let trend: SheetPage['trend'] = null;
    if (j >= 0) {
      const t = topSetTrend(summaries[i], summaries[j], weightUnitOf(units));
      // An assisted exercise's weight trend is a sentence ("Top set: 10 lb less help than Thu 17 Dec"); "same", a trend in reps and every other exercise keep "vs".
      const word = t?.text.endsWith(' help') ? 'than' : 'vs';
      trend = t ? { ...t, text: `${t.text} ${word} ${compareLabel(sessions[j].finishedAt, now)}` } : null;
    } else if (complete && s.sets.length > 0 && !sessions.some(earlier)) {
      trend = { text: 'First time logged', dir: 'same' };
    }
    return {
      title: sessionTitle(i),
      when: sessionWhen(s, now),
      summary: summaries[i],
      trend,
      notes: [
        ...(s.myNote ? [{ who: 'You', text: s.myNote }] : []),
        ...s.coachNotes.map((text) => ({ who: coachName ? `${coachName} (coach)` : 'Your coach', text })),
      ],
      sets: s.sets,
      ...(s.amrap ? { amrap: s.amrap } : {}),
    };
  });
}

/**
 * Logger v2's Notes sheet: the notes (yours and the coach's) of the most recent past session that has any, each with
 * that session's day ("You · Sun 29 Nov"); empty when no past session has a note.
 */
export function pastNotes(pages: readonly SheetPage[]): Array<{ who: string; text: string }> {
  const page = pages.find((p) => p.notes.length > 0);
  return page ? page.notes.map((n) => ({ who: `${n.who} · ${page.when}`, text: n.text })) : [];
}

/** The line on the Last time sheet when "Use these numbers" has nothing to fill. */
export function nothingToFillNote(sets: PastSession['sets']): string {
  if (sets.length > 0 && sets.every((s) => s.beforeSwap === true)) return 'Those sets were for a different exercise.';
  // Some were for another exercise, the rest are filled already: nothing is left, whichever the reason.
  if (sets.some((s) => s.beforeSwap === true)) return 'Nothing left to fill in.';
  return 'Nothing to fill: every set is ticked already, or already has these numbers.';
}
