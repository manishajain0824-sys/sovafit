import { describe, expect, it } from 'vitest';
import map from './hevy-exercise-map.json';
import { buildLogDoc, groupSessions, hevyTimeToIso, parseCsv, planImport, resolveExercise, setNumbers, uuidV5, type HevyMap, type LibraryExercise } from './import-hevy-history';

const M = map as HevyMap;
const CLIENT = '9abfe392-fec9-4e5f-a61c-7d7d468a3eae';
const lib = (name: string, trackingType: LibraryExercise['trackingType'] = 'weight_reps'): LibraryExercise => ({ id: uuidV5(name), name, trackingType });
const LIBRARY = [lib('Leverage Chest Press'), lib('Hammer Curls'), lib('Side Bridge', 'time'), lib('Face Pull'), lib('Wide-Grip Lat Pulldown')];
const HEADER = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_miles","duration_seconds","rpe"';
const row = (title: string, ex: string, i: number, w: string, r: string, d = '', start = '22 Dec 2026, 17:41') =>
  `"${title}","${start}","22 Dec 2026, 18:54","","${ex}",,"",${i},"normal",${w},${r},,${d},`;
const CSV = [HEADER, row('Push', 'Chest Press (Machine)', 0, '100', '10'), row('Push', 'Chest Press (Machine)', 1, '100', '8'),
  row('Push', 'Hammer Curl (Dumbbell)', 0, '30', '12'), row('Push', 'Side Plank', 0, '', '', '60'), row('Push', 'Mystery Move', 0, '5', '5'),
  row('Push', 'Face Pull', 0, '40', '15')].join('\n');

describe('csv and times', () => {
  it('parses quoted fields with commas and quotes', () => {
    expect(parseCsv('a,b\n"x, ""y""",2\r\n')).toEqual([{ a: 'x, "y"', b: '2' }]);
  });
  it('reads wall time in the client time zone (Kolkata is UTC+5:30, no DST)', () => {
    expect(hevyTimeToIso('22 Dec 2026, 17:41', 'Asia/Kolkata')).toBe('2026-12-22T12:11:00.000Z');
    expect(hevyTimeToIso('22 Jun 2026, 17:41', 'America/New_York')).toBe('2026-06-22T21:41:00.000Z');
    expect(() => hevyTimeToIso('soon', 'UTC')).toThrow();
  });
  it('makes the same id for the same session every time', () => {
    expect(uuidV5('x')).toBe(uuidV5('x'));
    expect(uuidV5('x')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('exercise matching', () => {
  it('uses the mapping, then an exact library name, and never guesses', () => {
    expect(resolveExercise('Hammer Curl (Dumbbell)', LIBRARY, M)).toMatchObject({ kind: 'matched', how: 'mapping' });
    expect(resolveExercise('Face Pull', LIBRARY, M)).toMatchObject({ kind: 'matched', how: 'exact' });
    expect(resolveExercise('Lunge (Dumbbell)', LIBRARY, M)).toEqual({ kind: 'unmatched', reason: 'no_mapping' });
    expect(resolveExercise('Dumbbell Row', LIBRARY, M)).toEqual({ kind: 'unmatched', reason: 'not_in_library' });
    expect(resolveExercise('Face Pull', [...LIBRARY, lib('face pull')], M)).toEqual({ kind: 'unmatched', reason: 'ambiguous' });
  });
  it('maps every name the owner gave to a library name', () => {
    expect(Object.values(M.library)).toContain('Thigh Abductor/Adductor');
    expect(M.halveWeight).toEqual(expect.arrayContaining(['Chest Press (Machine)', 'Lunge (Dumbbell)']));
  });
});

describe('sets', () => {
  it('halves the weight for the listed exercises and converts lb to kg', () => {
    expect(setNumbers({ weight_lbs: '100', reps: '10' }, 'weight_reps', true)?.actualWeightKg).toBeCloseTo(22.68, 2);
    expect(setNumbers({ weight_lbs: '100', reps: '10' }, 'weight_reps', false)?.actualWeightKg).toBeCloseTo(45.359, 3);
  });
  it('keeps what the tracking type measures and drops empty rows', () => {
    expect(setNumbers({ duration_seconds: '60' }, 'time', false)).toMatchObject({ actualDurationS: 60, actualReps: null });
    expect(setNumbers({ reps: '' }, 'weight_reps', false)).toBeNull();
  });
});

describe('the log', () => {
  const [s] = groupSessions(parseCsv(CSV));
  const b = buildLogDoc(s!, CLIENT, LIBRARY, M, 'UTC')!;
  it('is a finished, valid log with the original dates and every set ticked', () => {
    expect(b.doc.status).toBe('completed');
    expect(b.doc.startedAt).toBe('2026-12-22T17:41:00.000Z');
    expect(b.doc.finishedAt).toBe('2026-12-22T18:54:00.000Z');
    expect(b.sets).toBe(5);
    const sets = b.doc.blocks.flatMap((x) => x.exercises.flatMap((e) => e.sets));
    expect(sets.every((x) => x.completedAt !== null)).toBe(true);
    expect(sets.every((x) => Date.parse(x.completedAt!) <= Date.parse('2026-12-22T18:54:00.000Z'))).toBe(true);
  });
  it('lists the unmatched names and leaves them out', () => {
    expect(b.skipped).toEqual({ 'Mystery Move': 1 });
    expect(b.doc.blocks.map((x) => x.exercises[0]!.exerciseName)).toEqual(['Leverage Chest Press', 'Hammer Curls', 'Side Bridge', 'Face Pull']);
  });
  it('is the same log on a second run (idempotent ids)', () => {
    const again = buildLogDoc(groupSessions(parseCsv(CSV))[0]!, CLIENT, LIBRARY, M, 'UTC')!;
    expect(again.doc).toEqual(b.doc);
  });
  it('plans a whole file and counts unmatched rows', () => {
    const p = planImport(parseCsv(CSV + '\n' + row('Pull', 'Nothing Known', 0, '1', '1', '', '23 Dec 2026, 10:00')), CLIENT, LIBRARY, M, 'UTC');
    expect(p.built).toHaveLength(1);
    expect(p.emptySessions).toBe(1);
    expect(p.unmatched).toEqual({ 'Mystery Move': 1, 'Nothing Known': 1 });
    expect(p.exact).toEqual(['Face Pull']);
  });
  it('never touches awards: the importer holds no award code', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('./import-hevy-history.ts', import.meta.url), 'utf8').replace(/\/\*\*[\s\S]*?\*\//, '');
    expect(src).not.toMatch(/functions\.invoke|award-workout|apply_award|from\('(sticker_awards|personal_records|award_bonus_queue)'\)|\.insert\(|\.upsert\(/);
    expect(src.match(/from\('awards'\)/g)).toHaveLength(1); // the read-only check at the end
  });
});
