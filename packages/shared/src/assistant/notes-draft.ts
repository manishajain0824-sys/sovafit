import type { ExerciseIndexRow } from '../exercises/search';
import { formatDuration, type UnitsLike } from '../units/units';
import { fitSetTargets, targetFieldsFor, trackingTypeLabel } from '../workouts/targets';
import { weightIsEach } from '../workouts/weight-basis';
import type { WorkoutDoc, WorkoutExerciseDoc } from '../workouts/schema';
import { matchNoteName, noteNameKey } from './notes-names';
import { noteWorkoutName, type NoteRow, type NoteSpec, type NoteWorkout } from './notes-read';
import { draftFromArgs, draftSetsLine, type ExerciseLibrary } from './workout-draft';
import type { WorkoutRowArgs } from './workout-args';

// From read notes to the app's own workout documents: which names the coach must settle, what an exercise can't hold,
// and the draft with the coach's own words kept beside each exercise. A name the coach picks never changes the sets.

const noteClock = (s: number) => (s < 120 ? `${s} s` : s % 60 === 0 && s < 3600 ? `${s / 60} min` : formatDuration(s));

/** "3 × 10", "3 × 20 s", "4 × 8 · 60 kg": the coach's sets in the app's words, in the unit they wrote. */
export function noteSpecWords(s: NoteSpec): string {
  const each = s.eachSide ? ' each' : '';
  const reps = s.reps === 'max' ? 'max' : s.reps ? (s.reps.min === s.reps.max ? String(s.reps.min) : `${s.reps.min}–${s.reps.max}`) : null;
  const one = reps ?? (s.seconds !== null ? noteClock(s.seconds) : s.distanceM !== null ? (s.distanceM % 1000 === 0 ? `${s.distanceM / 1000} km` : `${s.distanceM} m`) : '');
  return [(s.sets > 1 || reps ? `${s.sets} × ${one}` : one) + each, s.weight && `${s.weight.value} ${s.weight.unit}${s.weightEach ? ' each' : ''}`, s.lastMax && 'last set to max'].filter(Boolean).join(' · ');
}

/** Why an exercise can't hold these sets as written ("Counted in reps, your notes say 20 s"), or null. */
export function noteMisfit(row: Pick<ExerciseIndexRow, 'trackingType'>, s: NoteSpec): string | null {
  const fields = targetFieldsFor(row.trackingType);
  const kind = fields.includes('reps') ? 'Counted in reps' : fields.includes('duration') ? 'Timed' : fields.includes('distance') ? 'Measured by distance' : `Measured by ${trackingTypeLabel(row.trackingType)}`;
  const say = (what: string) => `${kind}, your notes say ${what}`;
  if (s.reps && !fields.includes('reps')) return say(s.reps === 'max' ? 'max reps' : `${s.reps.min === s.reps.max ? s.reps.min : `${s.reps.min}–${s.reps.max}`} reps`);
  if (s.seconds !== null && !fields.includes('duration')) return say(noteClock(s.seconds));
  if (s.distanceM !== null && !fields.includes('distance')) return say(`${s.distanceM} m`);
  if (s.weight && !fields.includes('weight')) return `${trackingTypeLabel(row.trackingType) === 'reps only' ? 'Counted in reps only' : kind}, your notes say ${s.weight.value} ${s.weight.unit}`;
  return null;
}

/** "Counted in reps" or "timed": how the search tells two exercises apart. */
export const noteMeasure = (row: Pick<ExerciseIndexRow, 'trackingType'>): string => {
  const f = targetFieldsFor(row.trackingType);
  return f.includes('reps') ? 'counted in reps' : f.includes('duration') ? 'timed' : trackingTypeLabel(row.trackingType);
};

export type NoteQuestion = { key: string; name: string; spec: NoteSpec; why: 'several' | 'none' | 'measure'; options: ExerciseIndexRow[]; times: number };
export type NoteChoice = ExerciseIndexRow | 'skip';
export type NoteChoices = Readonly<Record<string, NoteChoice>>;

const shape = (s: NoteSpec) => `${s.reps ? 'r' : ''}${s.seconds !== null ? 't' : ''}${s.distanceM !== null ? 'd' : ''}${s.weight ? 'w' : ''}`;
const keyOf = (r: NoteRow) => `${noteNameKey(r.name)}|${shape(r.spec)}`;

/** The names only the coach can settle, each asked once however often the notes use it. */
export function noteQuestions(workouts: readonly NoteWorkout[], lib: ExerciseLibrary): NoteQuestion[] {
  const out = new Map<string, NoteQuestion>();
  for (const r of workouts.flatMap((w) => w.rows)) {
    const key = keyOf(r);
    const had = out.get(key);
    if (had) {
      had.times++;
      continue;
    }
    const m = matchNoteName(r.name, lib);
    if (m.kind === 'one' && noteMisfit(m.row, r.spec) === null) continue;
    out.set(key, { key, name: r.name, spec: r.spec, why: m.kind === 'one' ? 'measure' : m.kind, options: m.kind === 'one' ? [m.row] : m.rows, times: 1 });
  }
  return [...out.values()];
}

export type LeftOut = { workout: string; text: string; why: 'skipped' | 'unread' | 'limit' };
/** What the coach wrote for one drafted exercise. `wrote`: only when the app's name differs from theirs. */
export type NoteSaid = { lines: string[]; wrote: string | null; picked: boolean; check: string[]; lastMax: number | null; rest: boolean };
export type NotesDraft = { doc: WorkoutDoc; said: Record<string, NoteSaid>; out: LeftOut[] };

/** One workout's draft; null when nothing in it is left to draft. Every unsettled name counts as skipped. */
export function draftFromNotes(w: NoteWorkout, choices: NoteChoices, lib: ExerciseLibrary, units: UnitsLike, makeId: () => string): { draft: NotesDraft | null; out: LeftOut[] } {
  const name = noteWorkoutName(w).slice(0, 100);
  const out: LeftOut[] = [];
  const rowsById = new Map<string, ExerciseIndexRow>();
  const kept: { r: NoteRow; row: ExerciseIndexRow; picked: boolean }[] = [];
  for (const r of w.rows) {
    const choice = choices[keyOf(r)];
    const m = choice ? null : matchNoteName(r.name, lib);
    const row = choice && choice !== 'skip' ? choice : m?.kind === 'one' ? m.row : null;
    if (!row || noteMisfit(row, r.spec)) {
      out.push({ workout: name, text: `${r.name}, ${noteSpecWords(r.spec)}`, why: 'skipped' });
      continue;
    }
    rowsById.set(row.id, row);
    kept.push({ r, row, picked: !!choice });
  }
  for (const l of w.left) out.push({ workout: name, text: `“${l.text}”`, why: l.why });
  if (kept.length === 0) return { draft: null, out };

  // Each row's note carries its row's number through the merge of same-exercise rows, and is taken out again below.
  const tag = (i: number) => `\uE000${i}\uE001`;
  const args = kept.flatMap(({ r, row }, i): WorkoutRowArgs[] => {
    const s = r.spec;
    const base: WorkoutRowArgs = {
      exercise: row.id,
      ...(r.section ? { section: r.section.slice(0, 40) } : {}),
      ...(r.superset ? { superset: r.superset } : {}),
      ...(s.weight ? { weight: s.weight } : {}),
      ...(s.seconds !== null ? { seconds: s.seconds } : {}),
      ...(s.distanceM !== null ? { distance_m: s.distanceM } : {}),
      ...(s.restS !== null ? { rest_s: s.restS } : {}),
      ...(r.warmup ? { type: 'warmup' as const } : {}),
    };
    const max = { min: null, max: null, toFailure: true };
    const reps = s.reps === 'max' ? max : s.reps ? { ...s.reps, toFailure: false } : null;
    const rows: WorkoutRowArgs[] = s.lastMax && reps
      ? [...(s.sets > 1 ? [{ ...base, sets: s.sets - 1, reps }] : []), { ...base, sets: 1, reps: max }]
      : [{ ...base, sets: s.sets, ...(reps ? { reps } : {}) }];
    rows[0]!.note = tag(i) + (r.note ?? '');
    return rows;
  });
  const notes = w.notes.join('\n').slice(0, 2000);
  const byId: ExerciseLibrary = { search: lib.search, find: (id) => { const row = rowsById.get(id); return row ? { row } : { suggestions: [] }; } };
  const made = draftFromArgs({ name, exercises: args, ...(notes ? { notes } : {}) }, byId, units, makeId);
  if (!made.ok) return { draft: null, out: [...kept.map(({ r }): LeftOut => ({ workout: name, text: `“${r.said[0]}”`, why: 'unread' })), ...out] };

  const said: Record<string, NoteSaid> = {};
  const doc: WorkoutDoc = {
    ...made.doc,
    blocks: made.doc.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map((ex): WorkoutExerciseDoc => {
        const mine = [...(ex.note ?? '').matchAll(/\uE000(\d+)\uE001/g)].map((m) => kept[Number(m[1])]!);
        const note = (ex.note ?? '').replace(/\uE000\d+\uE001/g, '').replace(/\s+/g, ' ').trim();
        const names = [...new Set(mine.map((k) => k.r.name))].filter((n) => n.toLowerCase() !== ex.exerciseName.toLowerCase());
        said[ex.id] = {
          lines: mine.map((k) => k.r.said[0]!),
          wrote: names.length > 0 ? names.join(', ') : null,
          picked: mine.some((k) => k.picked),
          check: [...new Set(mine.filter((k) => k.r.ai).map((k) => k.r.said.at(-1)!))],
          lastMax: mine.find((k) => k.r.ai && k.r.spec.lastMax)?.r.spec.sets ?? null,
          rest: mine.some((k) => k.r.spec.restS !== null),
        };
        return { ...ex, note: note || null, eachSide: ex.eachSide || mine.some((k) => k.r.spec.eachSide), weightPerSide: ex.weightPerSide || mine.some((k) => k.r.spec.weightEach) };
      }),
    })),
  };
  return { draft: { doc, said, out }, out };
}

/** The sets line of a drafted row: a last set to max is said that way, and rest the notes gave is always shown. */
export function noteSetsLine(ex: WorkoutExerciseDoc, units: UnitsLike, rest: boolean): string {
  const last = ex.sets.at(-1);
  const head = ex.sets.slice(0, -1);
  const normal = ex.sets.every((s) => s.setType === 'normal');
  const first = head[0];
  const same = first && !first.toFailure && head.every((s) => s.targetRepsMin === first.targetRepsMin && s.targetRepsMax === first.targetRepsMax && !s.toFailure) && ex.sets.every((s) => s.targetWeightKg === first.targetWeightKg);
  const line = last?.toFailure && normal && same ? `${draftSetsLine({ ...ex, sets: ex.sets.map(() => first) }, units)}, last set to max` : draftSetsLine(ex, units);
  const seconds = Math.max(0, ...ex.sets.map((s) => s.restSeconds));
  return rest && seconds > 0 ? `${line} · ${noteClock(seconds)} rest` : line;
}

/** Every exercise of a draft, for the small line under a workout's name ("Bench, Rope pushdown…"). */
export const noteRowNames = (w: NoteWorkout): string[] => w.rows.map((r) => r.name);

/** The sets of a drafted exercise as the notes would say them, to tell which exercises could hold them. */
export function noteSpecOf(ex: WorkoutExerciseDoc): NoteSpec {
  const s = ex.sets.find((x) => x.setType === 'normal') ?? ex.sets[0]!;
  const min = s.targetRepsMin ?? s.targetRepsMax;
  return {
    sets: ex.sets.length,
    reps: s.toFailure ? 'max' : min === null ? null : { min, max: s.targetRepsMax ?? min },
    seconds: s.targetDurationS,
    distanceM: s.targetDistanceM,
    weight: null,
    weightEach: false,
    eachSide: false,
    restS: null,
    lastMax: false,
  };
}

/** Another exercise in the same place, with the same sets, weight and rest: the coach's pick from the library. */
export function swapInDraft(doc: WorkoutDoc, exId: string, row: ExerciseIndexRow): WorkoutDoc {
  return {
    ...doc,
    blocks: doc.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map((ex): WorkoutExerciseDoc => {
        if (ex.id !== exId) return ex;
        const saidEach = !!ex.weightPerSide && !weightIsEach(ex.equipment, ex.exerciseName);
        return {
          ...ex,
          exerciseId: row.id,
          exerciseName: row.name,
          trackingType: row.trackingType,
          equipment: row.equipment,
          perSide: row.perSide ?? null,
          weightPerSide: saidEach || weightIsEach(row.equipment, row.name),
          substitutes: [],
          sets: ex.sets.map((s) => fitSetTargets(row.trackingType, s)),
        };
      }),
    })),
  };
}
