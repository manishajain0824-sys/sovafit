import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, LogTreeRow, WorkoutLogDoc } from '@caltracker/shared';
import { EXERCISE_LOG_PAGE, buildStrength, loadClientStrength, loadClientStrengthIn, readAllPages, type LogCursor } from './client-strength';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SQUAT = id(9);
const log = (finishedAt: string): WorkoutLogDoc => ({
  id: id(1), workoutId: null, name: 'Legs', status: 'completed', startedAt: finishedAt, finishedAt, lastActivityAt: finishedAt,
  autoFinished: false, revision: 0, notes: null, sections: [],
  blocks: [{ id: id(2), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [{
    id: id(3), exerciseId: SQUAT, exerciseName: 'Squat', trackingType: 'weight_reps', plannedWorkoutExerciseId: null, swappedFromExerciseId: null, note: null, substituteId: null, substituteOptions: [],
    sets: [{ id: id(4), setType: 'normal', target: { repsMin: null, repsMax: null, weightKg: null, durationS: null, distanceM: null, toFailure: false, restSeconds: null }, actualReps: 5, actualWeightKg: 100, actualDurationS: null, actualDistanceM: null, completedAt: finishedAt }],
  }] }],
});

describe('buildStrength', () => {
  it('puts a 23:30 local workout on the client\'s own day, not the UTC one', () => {
    // 23:30 on 20 Oct in New York (UTC-4) is 03:30 UTC on 21 Oct.
    const logs = [log('2026-10-21T03:30:00.000Z')];
    expect(buildStrength(logs, 'America/New_York')[0]?.points[0]?.date).toBe('2026-10-20');
    expect(buildStrength(logs, 'UTC')[0]?.points[0]?.date).toBe('2026-10-21');
  });
});

/** Finished workouts as the server holds them, newest first: workout n was finished n minutes before 1 Dec 2026. */
const stamp = (n: number) => new Date(Date.UTC(2026, 11, 1) - n * 60_000).toISOString();
/** The server's "after this one" (older than the cursor, in the read's order: newest first, then the id backwards). */
const olderThan = (after: LogCursor | null) => (r: { id: string; finished_at: string | null }) =>
  after === null || r.finished_at! < after.finishedAt || (r.finished_at === after.finishedAt && r.id < after.id);

describe('readAllPages: every finished workout is read, not the newest few', () => {
  const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `row-${String(from + i).padStart(6, '0')}`, finished_at: stamp(from + i) }));
  const source = (total: number) => {
    const calls: Array<string | null> = [];
    const held = { all: rows(total) };
    const page = (after: LogCursor | null, size: number) => {
      calls.push(after?.id ?? null);
      return Promise.resolve(held.all.filter(olderThan(after)).slice(0, size));
    };
    return { calls, held, page };
  };

  it('keeps asking for the workouts after the last one read until a page comes back short', async () => {
    const s = source(EXERCISE_LOG_PAGE * 2 + 20);
    const got = await readAllPages(s.page);
    expect(got).toHaveLength(EXERCISE_LOG_PAGE * 2 + 20);
    expect(s.calls).toEqual([null, s.held.all[EXERCISE_LOG_PAGE - 1]!.id, s.held.all[EXERCISE_LOG_PAGE * 2 - 1]!.id]);
    expect(got.at(-1)!.id).toBe(s.held.all.at(-1)!.id);
  });

  it('a short first page is one read; a full last page needs one more (empty) read', async () => {
    const few = source(4);
    expect(await readAllPages(few.page)).toHaveLength(4);
    expect(few.calls).toEqual([null]);
    const exact = source(EXERCISE_LOG_PAGE);
    expect(await readAllPages(exact.page)).toHaveLength(EXERCISE_LOG_PAGE);
    expect(exact.calls).toHaveLength(2);
  });

  it('a workout the server answers twice is kept once', async () => {
    const first = rows(EXERCISE_LOG_PAGE);
    const pages = [first, [first[0]!, { id: 'row-new', finished_at: stamp(900) }]];
    let n = 0;
    const got = await readAllPages(() => Promise.resolve(pages[n++] ?? []));
    expect(got).toHaveLength(EXERCISE_LOG_PAGE + 1);
  });

  it('a workout reopened between two pages costs no other workout its place', async () => {
    // Counting rows from the top (an offset) skipped one here: with a row gone from the first page, the second page
    // began one row too late.
    const s = source(EXERCISE_LOG_PAGE + 50);
    const everyId = s.held.all.map((r) => r.id);
    const page = async (after: LogCursor | null, size: number) => {
      const answer = await s.page(after, size);
      if (after === null) s.held.all = s.held.all.filter((r) => r.id !== everyId[10]);
      return answer;
    };
    const got = await readAllPages(page);
    expect(got.map((r) => r.id)).toEqual(everyId);
  });

  it('a workout finished while reading does not repeat or move the rest', async () => {
    const s = source(EXERCISE_LOG_PAGE + 50);
    const everyId = s.held.all.map((r) => r.id);
    const page = async (after: LogCursor | null, size: number) => {
      const answer = await s.page(after, size);
      if (after === null) s.held.all = [{ id: 'row-just-finished', finished_at: new Date(Date.UTC(2026, 11, 2)).toISOString() }, ...s.held.all];
      return answer;
    };
    expect((await readAllPages(page)).map((r) => r.id)).toEqual(everyId);
  });

  it('never stops quietly: past its limit it fails loudly instead of showing a part', async () => {
    let n = 0;
    await expect(readAllPages((_after, size) => Promise.resolve(rows(size, (n++) * size)))).rejects.toThrow(/too many/i);
  });
});

/** One finished workout of `clientId` with one lift, as the server answers it (with the columns the reads filter on). */
type ServerLog = LogTreeRow & { client_id: string; updated_at: string };
const DEADLIFT = id(8);
const serverLog = (n: number, exerciseId: string, name: string, weightKg: number, clientId = 'c'): ServerLog => {
  const at = new Date(Date.UTC(2026, 11, 1) - n * 86_400_000).toISOString();
  return {
    id: `log-${String(n).padStart(6, '0')}`, client_id: clientId, updated_at: at,
    workout_id: null, name: 'Legs', status: 'completed', started_at: at, finished_at: at, last_activity_at: at, auto_finished: false, revision: 0, notes: null,
    log_blocks: [{ id: `b-${n}`, position: 0, kind: 'straight', section_id: null, section_name: null, picked_exercise_id: null, log_exercises: [{
      id: `e-${n}`, position: 0, exercise_id: exerciseId, planned_workout_exercise_id: null, swapped_from_exercise_id: null, note: null,
      exercises: { name, tracking_type: 'weight_reps' },
      log_sets: [{ id: `s-${n}`, position: 0, set_type: 'normal', target_reps_min: null, target_reps_max: null, target_weight_kg: null, target_duration_s: null,
        target_distance_m: null, to_failure: false, rest_seconds: null, actual_reps: 5, actual_weight_kg: weightKg, actual_duration_s: null, actual_distance_m: null, completed_at: at }],
    }] }],
  };
};

/**
 * A server holding `held.all` (any order): it answers the two reads of finished workouts as PostgREST does (the
 * filters, the order, "after this one", the limit and the exact count) and counts them. `held.fail` fails the next
 * read of whole workouts once; `held.hang` leaves the next one without any answer, ever.
 */
function server(all: ServerLog[]) {
  const held = { all, fail: false, hang: false };
  const reads = { whole: 0, marks: 0, after: [] as Array<string | null> };
  const db = {
    from: (table: string) => ({
      select: (columns: string) => {
        const whole = columns.includes('log_blocks');
        let client: string | null = null;
        let after: LogCursor | null = null;
        let limit = 1000;
        const answer = () => {
          if (table !== 'workout_logs') return { data: null, error: null };
          const mine = held.all.filter((r) => r.client_id === client);
          if (!whole) {
            reads.marks += 1;
            const newest = [...mine].sort((a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : a.id < b.id ? 1 : -1));
            return { data: newest.slice(0, limit).map((r) => ({ id: r.id, updated_at: r.updated_at })), count: mine.length, error: null };
          }
          reads.whole += 1;
          reads.after.push(after?.id ?? null);
          if (held.fail) return (held.fail = false), { data: null, error: { message: 'boom' } };
          if (held.hang) return (held.hang = false), new Promise<never>(() => undefined);
          const sorted = [...mine].sort((a, b) => (a.finished_at! < b.finished_at! ? 1 : a.finished_at! > b.finished_at! ? -1 : a.id < b.id ? 1 : -1));
          return { data: sorted.filter(olderThan(after)).slice(0, limit), error: null };
        };
        const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve().then(answer).then(ok, no) };
        q.eq = (column: string, value: string) => (column === 'client_id' && (client = value), q);
        q.order = () => q;
        q.limit = (n: number) => ((limit = n), q);
        // finished_at.lt."<time>",and(finished_at.eq."<time>",id.lt.<id>)
        q.or = (filter: string) => {
          const m = /^finished_at\.lt\."([^"]+)",and\(finished_at\.eq\."([^"]+)",id\.lt\.([^)]+)\)$/.exec(filter);
          if (!m || m[1] !== m[2]) throw new Error(`unexpected filter: ${filter}`);
          after = { finishedAt: m[1]!, id: m[3]! };
          return q;
        };
        q.maybeSingle = () => Promise.resolve({ data: { time_zone: 'UTC' }, error: null });
        return q;
      },
    }),
  } as unknown as SupabaseClient<Database>;
  return { db, held, reads };
}

describe('loadClientStrengthIn: the Training tab and the Metrics list read every finished workout', () => {
  it('a lift last done more than 300 workouts ago is still there, and the first session is the real first', async () => {
    // 700 workouts: squats in the newest 699 (the oldest of them the lightest), one deadlift before all of them.
    const all = [...Array.from({ length: 699 }, (_, n) => serverLog(n, SQUAT, 'Squat', 100 + (698 - n) * 0.1)), serverLog(699, DEADLIFT, 'Deadlift', 180)];
    const { db, reads } = server(all);
    const { exercises, timeZone } = await loadClientStrengthIn(db, 'w', 'c');
    expect(timeZone).toBe('UTC');
    // Three pages, each after the last workout of the one before (no counting from the top).
    expect(reads.after).toEqual([null, all[EXERCISE_LOG_PAGE - 1]!.id, all[2 * EXERCISE_LOG_PAGE - 1]!.id]);
    expect(exercises.map((e) => e.name).sort()).toEqual(['Deadlift', 'Squat']);
    const squat = exercises.find((e) => e.exerciseId === SQUAT)!;
    expect(squat.points).toHaveLength(699);
    // The oldest squat (workout 698, 100 kg), not the oldest of the newest 300.
    expect(squat.points.map((p) => p.date).sort()[0]).toBe(new Date(Date.UTC(2026, 11, 1) - 698 * 86_400_000).toISOString().slice(0, 10));
  });

  it('a client with few workouts is still one read', async () => {
    const { db, reads } = server([serverLog(0, SQUAT, 'Squat', 100), serverLog(1, SQUAT, 'Squat', 95)]);
    const { exercises } = await loadClientStrengthIn(db, 'w', 'c');
    expect(exercises[0]!.points).toHaveLength(2);
    expect(reads.after).toEqual([null]);
  });
});

describe('loadClientStrength: the Training tab keeps a client\'s history between reloads', () => {
  const coach = { workspaceId: 'w', userId: 'coach-1' };
  const history = (clientId = 'c') => Array.from({ length: 650 }, (_, n) => serverLog(n, SQUAT, 'Squat', 100, clientId));
  const sessions = async (db: SupabaseClient<Database>, as = coach, clientId = 'c') => (await loadClientStrength(db, as, clientId))[0]?.points.length ?? 0;

  it('a reload with nothing changed reads no workout again: one small question instead', async () => {
    const { db, reads } = server(history());
    expect(await sessions(db)).toBe(650);
    expect(reads.whole).toBe(3);
    expect(await sessions(db)).toBe(650);
    expect(await sessions(db)).toBe(650);
    expect(reads.whole).toBe(3);
    expect(reads.marks).toBe(3);
  });

  it('a finished workout added is read', async () => {
    const { db, held, reads } = server(history());
    await sessions(db);
    held.all = [...held.all, { ...serverLog(-1, SQUAT, 'Squat', 120), updated_at: new Date(Date.UTC(2026, 11, 2)).toISOString() }];
    expect(await sessions(db)).toBe(651);
    // The whole history again: three pages more.
    expect(reads.whole).toBe(6);
  });

  it('a finished workout changed (a correction, an edit) is read', async () => {
    const { db, held } = server(history());
    await sessions(db);
    held.all = held.all.map((r, n) => (n !== 400 ? r : { ...serverLog(400, DEADLIFT, 'Deadlift', 180), updated_at: new Date(Date.UTC(2026, 11, 3)).toISOString() }));
    const again = await loadClientStrength(db, coach, 'c');
    expect(again.map((e) => e.name).sort()).toEqual(['Deadlift', 'Squat']);
  });

  it('a finished workout reopened or removed is read', async () => {
    const { db, held } = server(history());
    await sessions(db);
    // Not the newest, and nothing else changes: only the number of finished workouts tells.
    held.all = held.all.filter((_, n) => n !== 123);
    expect(await sessions(db)).toBe(649);
  });

  it('never another client\'s history, and never another coach\'s', async () => {
    const other = Array.from({ length: 5 }, (_, n) => serverLog(n, DEADLIFT, 'Deadlift', 180, 'd'));
    const { db, reads } = server([...history(), ...other]);
    await sessions(db);
    const theirs = await loadClientStrength(db, coach, 'd');
    expect(theirs.map((e) => e.name)).toEqual(['Deadlift']);
    expect(reads.whole).toBe(4);
    // Someone else signed in on the same browser: their own read, even of the same client.
    expect(await sessions(db, { workspaceId: 'w', userId: 'coach-2' })).toBe(650);
    expect(reads.whole).toBe(7);
    // And a different connection (another sign-in) starts with nothing kept.
    const second = server(history());
    await sessions(second.db);
    expect(second.reads.whole).toBe(3);
  });

  it('a read that failed is not kept: the next reload reads again', async () => {
    const { db, held, reads } = server(history());
    held.fail = true;
    await expect(loadClientStrength(db, coach, 'c')).rejects.toThrow(/Could not load strength history/);
    expect(await sessions(db)).toBe(650);
    expect(reads.whole).toBe(4);
  });

  it('a read that hangs without an answer is shared for 20 seconds only, then the workouts are read again', async () => {
    const now = vi.spyOn(Date, 'now');
    const started = () => new Promise((r) => setTimeout(r, 0));
    try {
      const start = Date.UTC(2026, 11, 27, 10);
      now.mockReturnValue(start);
      const { db, held, reads } = server(history());
      held.hang = true;
      void loadClientStrength(db, coach, 'c');
      await started();
      expect(reads.whole).toBe(1);
      // A reload soon after waits for the same read (as two reloads at once do).
      now.mockReturnValue(start + 19_000);
      void loadClientStrength(db, coach, 'c');
      await started();
      expect(reads.whole).toBe(1);
      // Later the stuck read is given up on: before, every reload waited for it for five minutes.
      now.mockReturnValue(start + 20_001);
      expect(await sessions(db)).toBe(650);
      expect(reads.whole).toBe(4);
      // The read that answered is kept as usual.
      now.mockReturnValue(start + 4 * 60_000);
      expect(await sessions(db)).toBe(650);
      expect(reads.whole).toBe(4);
    } finally {
      now.mockRestore();
    }
  });

  it('a read that answered is not read again after 20 seconds', async () => {
    const now = vi.spyOn(Date, 'now');
    try {
      const start = Date.UTC(2026, 11, 27, 10);
      now.mockReturnValue(start);
      const { db, reads } = server(history());
      await sessions(db);
      now.mockReturnValue(start + 21_000);
      await sessions(db);
      expect(reads.whole).toBe(3);
    } finally {
      now.mockRestore();
    }
  });

  it('two reloads at once share one read', async () => {
    const { db, reads } = server(history());
    const [a, b] = await Promise.all([sessions(db), sessions(db)]);
    expect([a, b]).toEqual([650, 650]);
    expect(reads.whole).toBe(3);
  });

  it('is never kept longer than five minutes, so a change the mark does not see (a lift renamed) shows soon', async () => {
    const now = vi.spyOn(Date, 'now');
    try {
      const start = Date.UTC(2026, 11, 27, 10);
      now.mockReturnValue(start);
      const { db, reads } = server(history());
      await sessions(db);
      now.mockReturnValue(start + 4 * 60_000);
      await sessions(db);
      expect(reads.whole).toBe(3);
      now.mockReturnValue(start + 5 * 60_000 + 1);
      await sessions(db);
      expect(reads.whole).toBe(6);
      // And from then on it is kept again.
      now.mockReturnValue(start + 6 * 60_000);
      await sessions(db);
      expect(reads.whole).toBe(6);
    } finally {
      now.mockRestore();
    }
  });

  it('keeps a few clients, not every client the coach ever opened', async () => {
    const clients = ['c1', 'c2', 'c3', 'c4', 'c5'];
    const { db, reads } = server(clients.flatMap((c) => [serverLog(0, SQUAT, 'Squat', 100, c)]));
    for (const c of clients) await sessions(db, coach, c);
    expect(reads.whole).toBe(5);
    // The last one opened is still kept; the first one is not.
    await sessions(db, coach, 'c5');
    expect(reads.whole).toBe(5);
    await sessions(db, coach, 'c1');
    expect(reads.whole).toBe(6);
  });
});
