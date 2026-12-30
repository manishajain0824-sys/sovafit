import { readFileSync } from 'node:fs';
import { addLogExercise, emptyLog, fillFromPast, toKg } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { nothingToFillNote, parsePastSessions, pastNotes, sessionTitle, sessionWhen, sessionsToShow, sheetPages, shortDate, type PastSession } from './past-sessions';

const LOG = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const set = (position: number, set_type: string, w: number | string | null, reps: number | null, done = true) => ({
  position,
  set_type,
  actual_reps: reps,
  actual_weight_kg: w,
  actual_duration_s: null,
  actual_distance_m: null,
  completed_at: done ? '2026-11-29T10:00:00Z' : null,
});

const row = (id: number, finished: string, sets: unknown[], extra: Record<string, unknown> = {}) => ({
  id: LOG(id),
  name: 'Full Body A',
  finished_at: finished,
  notes: null,
  log_blocks: [{ position: 0, log_exercises: [{ position: 0, exercise_id: 'x', note: null, log_sets: sets }] }],
  ...extra,
});

describe('parsePastSessions', () => {
  it('done sets only, in position order, numbers read from strings', () => {
    const [s] = parsePastSessions([row(1, '2026-11-29T11:00:00Z', [set(2, 'drop', '45.5', 10), set(0, 'normal', 60, 8), set(1, 'normal', 60, 7, false)])]);
    expect(s.sets.map((x) => [x.setType, x.actualWeightKg, x.actualReps])).toEqual([
      ['normal', 60, 8],
      ['drop', 45.5, 10],
    ]);
    expect(s).toMatchObject({ logId: LOG(1), workoutName: 'Full Body A', myNote: null, coachNotes: [] });
  });
  it("notes: the client's exercise note first, else their workout note (without the feeling line); the coach's comments", () => {
    const withEx = row(1, '2026-11-29T11:00:00Z', [set(0, 'normal', 60, 8)], {
      notes: 'Feeling: great\nGood day',
      log_blocks: [{ position: 0, log_exercises: [{ position: 0, note: 'Left knee tight on set 3.', log_sets: [set(0, 'normal', 60, 8)] }] }],
    });
    const plain = row(2, '2026-11-22T11:00:00Z', [set(0, 'normal', 60, 8)], { notes: 'Just a note' });
    const out = parsePastSessions([withEx, plain], [
      { logId: LOG(1), body: 'Good depth.' },
      { logId: LOG(3), body: 'Not this log' },
    ]);
    expect(out[0]).toMatchObject({ myNote: 'Left knee tight on set 3.', coachNotes: ['Good depth.'] });
    expect(out[1]).toMatchObject({ myNote: 'Just a note', coachNotes: [] });
  });
  it('an exercise done twice in one workout reads as one session, in page order', () => {
    const r = row(1, '2026-11-29T11:00:00Z', [], {
      log_blocks: [
        { position: 3, log_exercises: [{ position: 0, log_sets: [set(0, 'normal', 50, 12)] }] },
        { position: 1, log_exercises: [{ position: 0, log_sets: [set(0, 'normal', 60, 8)] }] },
      ],
    });
    expect(parsePastSessions([r])[0].sets.map((x) => x.actualWeightKg)).toEqual([60, 50]);
  });
  it('skips what it can’t read, and sessions with no done set', () => {
    expect(parsePastSessions(null)).toEqual([]);
    expect(parsePastSessions([{ id: LOG(1) }, 'junk', row(2, '2026-11-29T11:00:00Z', [set(0, 'normal', 60, 8, false)])])).toEqual([]);
    expect(parsePastSessions([row(3, '2026-11-29T11:00:00Z', [set(0, 'bogus', 1, 1), set(1, 'normal', 1, 1)])])[0].sets).toHaveLength(1);
  });
});

describe('sessionsToShow', () => {
  const last = { finishedAt: '2026-11-29T11:00:00Z', sets: [{ setType: 'normal' as const, actualReps: 8, actualWeightKg: 60, actualDurationS: null, actualDistanceM: null }] };
  it('before the fetch (or when it fails or finds none): the logger’s own last time', () => {
    expect(sessionsToShow(null, last)).toEqual([{ logId: null, finishedAt: last.finishedAt, workoutName: null, sets: last.sets, myNote: null, coachNotes: [] }]);
    expect(sessionsToShow([], last)).toHaveLength(1);
    expect(sessionsToShow(null, undefined)).toEqual([]);
  });
  it('the fetched sessions once they arrive, at most 5', () => {
    const s: PastSession = { logId: LOG(1), finishedAt: last.finishedAt, workoutName: 'A', sets: last.sets, myNote: null, coachNotes: [] };
    expect(sessionsToShow(Array.from({ length: 7 }, () => s), last)).toHaveLength(5);
  });
});

describe('wording', () => {
  const now = new Date('2026-11-30T12:00:00');
  it('titles and dates', () => {
    expect(sessionTitle(0)).toBe('Last session');
    expect(sessionTitle(1)).toBe('2 sessions ago');
    expect(shortDate('2026-11-29T12:00:00', now)).toBe('29 Nov');
    expect(shortDate('2025-11-29T12:00:00', now)).toBe('29 Nov 2025');
    expect(sessionWhen({ finishedAt: '2026-11-29T12:00:00', workoutName: 'Full Body A' }, now)).toBe('Sun 29 Nov · Full Body A');
    expect(sessionWhen({ finishedAt: '2026-11-29T12:00:00', workoutName: null }, now)).toBe('Sun 29 Nov');
  });
});

describe('sheetPages', () => {
  const now = new Date('2026-11-30T12:00:00');
  const lb = (n: number) => toKg(n, 'lb');
  const s = (finishedAt: string, top: number, notes: Partial<PastSession> = {}): PastSession => ({
    logId: null,
    finishedAt,
    workoutName: 'Lower',
    sets: [{ setType: 'normal', actualReps: 6, actualWeightKg: lb(top), actualDurationS: null, actualDistanceM: null }],
    myNote: null,
    coachNotes: [],
    ...notes,
  });
  it('each page compares its top set with the session before it', () => {
    const pages = sheetPages({ trackingType: 'weight_reps', exerciseName: 'Barbell Squat' }, [s('2026-11-29T12:00:00', 135, { myNote: 'Tight', coachNotes: ['Good depth'] }), s('2026-11-22T12:00:00', 130)], 'lb', 'Luis', now);
    expect(pages[0]).toMatchObject({ title: 'Last session', trend: { text: 'Top set ↑ 5 lb vs Sun 22 Nov', dir: 'up' } });
    expect(pages[0].notes).toEqual([
      { who: 'You', text: 'Tight' },
      { who: 'Luis (coach)', text: 'Good depth' },
    ]);
    expect(pages[1]).toMatchObject({ title: '2 sessions ago', trend: null, notes: [] });
  });
  it('assisted: less help is the top set and progress; the trend is a sentence with "than", no arrow', () => {
    const ex = { trackingType: 'weight_reps' as const, exerciseName: 'Assisted Pull-Up' };
    const less = sheetPages(ex, [s('2026-11-29T12:00:00', 40), s('2026-11-22T12:00:00', 50)], 'lb', null, now);
    expect(less[0].trend).toEqual({ text: 'Top set: 10 lb less help than Sun 22 Nov', dir: 'up' });
    const more = sheetPages(ex, [s('2026-11-29T12:00:00', 50), s('2026-11-22T12:00:00', 40)], 'lb', null, now);
    expect(more[0].trend).toEqual({ text: 'Top set: 10 lb more help than Sun 22 Nov', dir: 'down' });
    // Logged without a weight both times: the reps line keeps its arrow, so it keeps "vs" too.
    const reps = (at: string, n: number) => s(at, 0, { sets: [{ setType: 'normal', actualReps: n, actualWeightKg: null, actualDurationS: null, actualDistanceM: null }] });
    expect(sheetPages(ex, [reps('2026-11-29T12:00:00', 8), reps('2026-11-22T12:00:00', 6)], 'lb', null, now)[0].trend).toEqual({ text: 'Top set ↑ 2 reps vs Sun 22 Nov', dir: 'up' });
    const same = sheetPages(ex, [s('2026-11-29T12:00:00', 40), s('2026-11-22T12:00:00', 40)], 'lb', null, now);
    expect(same[0].trend).toEqual({ text: 'Top set same vs Sun 22 Nov', dir: 'same' });
    expect(less[0].summary.total).toBeNull();
  });
  it('a second session the same day is skipped: compared with the previous DIFFERENT day', () => {
    const ex = { trackingType: 'weight_reps' as const, exerciseName: 'Barbell Squat' };
    const pages = sheetPages(ex, [s('2026-11-30T18:00:00', 135), s('2026-11-30T09:00:00', 135), s('2026-11-26T12:00:00', 125)], 'lb', null, now);
    expect(pages[0].trend).toEqual({ text: 'Top set ↑ 10 lb vs Thu 26 Nov', dir: 'up' });
    expect(pages[1].trend).toEqual({ text: 'Top set ↑ 10 lb vs Thu 26 Nov', dir: 'up' });
    // Never "vs 30 Nov" on a 30 Nov session.
    expect(pages.map((p) => p.trend?.text ?? '').some((t) => t.includes('30 Nov'))).toBe(false);
  });
  it('no earlier day: "First time logged" only when the list holds every session; else no trend', () => {
    const ex = { trackingType: 'weight_reps' as const, exerciseName: 'Barbell Squat' };
    const two = [s('2026-11-30T18:00:00', 135), s('2026-11-30T09:00:00', 130)];
    expect(sheetPages(ex, two, 'lb', null, now, true).map((p) => p.trend)).toEqual([
      { text: 'First time logged', dir: 'same' },
      { text: 'First time logged', dir: 'same' },
    ]);
    expect(sheetPages(ex, two, 'lb', null, now, false).map((p) => p.trend)).toEqual([null, null]);
  });
  it('bodyweight sessions read BW / BW +20', () => {
    const pages = sheetPages({ trackingType: 'reps', exerciseName: 'Pull-up' }, [s('2026-11-29T12:00:00', 20)], 'lb', null, now);
    expect(pages[0].summary.rows[0]).toMatchObject({ load: 'BW +20', reps: '6', best: true });
  });
});

describe('pastNotes (logger v2 Notes sheet)', () => {
  const page = (when: string, notes: Array<{ who: string; text: string }>) => ({ title: '', when, summary: { rows: [], total: null, bestKg: null, bestReps: null }, trend: null, notes, sets: [] });
  it('the most recent session with notes, each labelled with its day', () => {
    expect(pastNotes([page('Sun 29 Nov', []), page('Thu 26 Nov', [{ who: 'You', text: 'Grip gave out' }, { who: 'Luis (coach)', text: 'Good form' }])])).toEqual([
      { who: 'You · Thu 26 Nov', text: 'Grip gave out' },
      { who: 'Luis (coach) · Thu 26 Nov', text: 'Good form' },
    ]);
  });
  it('none: empty', () => {
    expect(pastNotes([])).toEqual([]);
    expect(pastNotes([page('Sun 29 Nov', [])])).toEqual([]);
  });
});

describe('sets done on another exercise before a swap', () => {
  const [A, B] = [LOG(101), LOG(102)];
  const at = '2026-11-29T10:00:00Z';
  /** 100 x 5 ticked on A, swapped to B, then 60 x 5 on B. */
  const swapped = (done?: unknown[]) =>
    row(1, '2026-11-29T11:00:00Z', [], {
      log_blocks: [
        {
          position: 0,
          log_exercises: [
            {
              position: 0,
              exercise_id: B,
              note: null,
              swapped_from: { exerciseId: A, exerciseName: 'Squat', trackingType: 'weight_reps', swappedFromExerciseId: null, sets: [], ...(done ? { done } : {}) },
              log_sets: [{ ...set(0, 'normal', 100, 5), id: LOG(201), completed_at: '2026-11-29T10:00:00+00:00' }, { ...set(1, 'normal', 60, 5), id: LOG(202), completed_at: '2026-11-29T10:09:00+00:00' }],
            },
          ],
        },
      ],
    });
  const earlier = row(2, '2026-11-22T11:00:00Z', [set(0, 'normal', 55, 5)]);
  const pages = (r: unknown) => sheetPages({ trackingType: 'weight_reps', exerciseName: 'Row' }, parsePastSessions([r, earlier]), 'kg', null, new Date('2026-11-30T12:00:00'));

  it('are listed and in the total, but never the best set or the trend', () => {
    const [p] = pages(swapped([{ setId: LOG(201), exerciseId: A, completedAt: at }]));
    expect(p.sets.map((x) => x.actualWeightKg)).toEqual([100, 60]);
    expect(p.summary.rows.map((r) => r.best)).toEqual([false, true]);
    expect(p.summary).toMatchObject({ bestKg: 60, total: { text: '800 kg' } });
    expect(p.trend).toMatchObject({ dir: 'up' });
    expect(p.trend?.text).toContain('5 kg');
  });
  it('"Use these numbers" leaves them out; the set after keeps its place', () => {
    let n = 300;
    const id = () => LOG(n++);
    const log = addLogExercise(emptyLog('W', id, at), { id: B, name: 'Row', trackingType: 'weight_reps' }, id, at);
    const ex = log.blocks[0].exercises[0];
    const [p] = pages(swapped([{ setId: LOG(201), exerciseId: A, completedAt: at }]));
    expect(fillFromPast(log, ex.id, p.sets).log.blocks[0].exercises[0].sets.map((s) => s.actualWeightKg)).toEqual([null, 60, null]);
  });
  it('without a mark (a log from an older build) reads as before', () => {
    expect(pages(swapped())[0].summary.bestKg).toBe(100);
  });
});

describe('nothingToFillNote', () => {
  const set = (beforeSwap = false) => ({ setType: 'normal', actualReps: 8, actualWeightKg: 60, actualDurationS: null, actualDistanceM: null, ...(beforeSwap ? { beforeSwap: true as const } : {}) }) as PastSession['sets'][number];
  it('every set was done before a swap: they were for a different exercise', () => {
    expect(nothingToFillNote([set(true), set(true)])).toBe('Those sets were for a different exercise.');
  });
  it('some for another exercise, the rest filled already', () => {
    expect(nothingToFillNote([set(), set(true)])).toBe('Nothing left to fill in.');
  });
  it('otherwise the usual reason', () => {
    expect(nothingToFillNote([set(true), set()])).toBe('Nothing left to fill in.');
    expect(nothingToFillNote([set()])).toBe('Nothing to fill: every set is ticked already, or already has these numbers.');
    expect(nothingToFillNote([])).toBe('Nothing to fill: every set is ticked already, or already has these numbers.');
  });
});

describe('AMRAP sessions on the History sheet', () => {
  const amrapBlock = (position: number, reps: number, extra: Record<string, unknown> = {}) => ({
    position,
    amrap_seconds: 1200,
    amrap_rounds: 14,
    log_exercises: [{ position: 0, exercise_id: 'x', note: null, log_sets: [set(0, 'normal', null, reps)] }],
    ...extra,
  });
  const amrapRow = (id: number, finished: string, blocks: unknown[] = [amrapBlock(0, 70)]) => row(id, finished, [], { log_blocks: blocks });
  const normalRow = (id: number, finished: string) => row(id, finished, [set(0, 'normal', 60, 8)]);
  const ex = { trackingType: 'weight_reps' as const, exerciseName: 'Bench press' };
  const pages = (rows: unknown[]) => sheetPages(ex, parsePastSessions(rows), 'kg', null, new Date('2026-12-28T12:00:00Z'), true);

  it('reads rounds and reps, never "1 set of 70"', () => {
    const [s] = parsePastSessions([amrapRow(1, '2026-11-29T11:00:00Z')]);
    expect(s.sets).toEqual([]);
    expect(s.amrap).toEqual([{ label: 'AMRAP · 20 min', text: '14 rounds · 70 reps' }]);
    const [p] = pages([amrapRow(1, '2026-11-29T11:00:00Z')]);
    expect(p.summary.rows).toEqual([]);
    expect(p.summary.total).toBeNull();
    expect(p.trend).toBeNull();
    expect(p.amrap).toEqual(s.amrap);
  });

  it('a skipped AMRAP is no session', () => {
    const skipped = amrapBlock(0, 0, { amrap_rounds: null, log_exercises: [{ position: 0, log_sets: [set(0, 'normal', null, null, false)] }] });
    expect(parsePastSessions([amrapRow(1, '2026-11-29T11:00:00Z', [skipped])])).toEqual([]);
  });

  it('normal sets and an AMRAP in one workout: the table keeps the normal sets only', () => {
    const [s] = parsePastSessions([amrapRow(1, '2026-11-29T11:00:00Z', [amrapBlock(1, 70), { position: 0, log_exercises: [{ position: 0, log_sets: [set(0, 'normal', 60, 8)] }] }])]);
    expect(s.sets.map((x) => x.actualReps)).toEqual([8]);
    expect(s.amrap).toHaveLength(1);
  });

  it('the trend skips AMRAP-only sessions, and an older one is not called a first time', () => {
    const [newest] = pages([normalRow(3, '2026-11-29T11:00:00Z'), amrapRow(2, '2026-11-22T11:00:00Z'), normalRow(1, '2026-11-15T11:00:00Z')]);
    expect(newest.trend?.text).toContain('15 Nov');
    expect(pages([normalRow(2, '2026-11-29T11:00:00Z'), amrapRow(1, '2026-11-22T11:00:00Z')])[0].trend).toBeNull();
  });

  it('without AMRAP a session and its page are as before', () => {
    expect(Object.keys(parsePastSessions([normalRow(1, '2026-11-29T11:00:00Z')])[0])).not.toContain('amrap');
    expect(Object.keys(pages([normalRow(1, '2026-11-29T11:00:00Z')])[0])).not.toContain('amrap');
  });
});

describe('the History sheet read and card', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  it('asks for the AMRAP columns, draws rounds and reps, and offers no numbers from a session without sets', () => {
    expect(read('./past-sessions-api.ts')).toContain('log_blocks!inner(position, amrap_seconds, amrap_rounds, ');
    const sheet = read('../components/log-v2/history-sheet.tsx');
    expect(sheet).toContain('page.amrap?.map');
    expect(sheet).toContain('canUse && page.sets.length > 0');
    expect(read('../app/(app)/log/[id]/index.tsx')).toContain('canUse={!readOnly && !inAmrapBlock(log, lastSheet.ex.id)');
  });
});
