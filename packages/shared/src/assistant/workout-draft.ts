import { addDays, startOfWeek, type IsoDate } from '../dates/dates';
import { dayTile, formatPlainLongWeekday } from '../dates/format';
import { buildExerciseIndex, normalizeSearchText, searchExercises, type ExerciseIndexRow } from '../exercises/search';
import { formatDistance, formatDuration, formatSideWeight, fromKg, toKg, weightUnitOf, type UnitsLike } from '../units/units';
import { removeExercise } from '../workouts/doc-ops';
import { WorkoutDoc, type WorkoutBlockDoc, type WorkoutExerciseDoc, type WorkoutSetDoc } from '../workouts/schema';
import { MAX_SUPERSET_EXERCISES } from '../workouts/superset-marks';
import { fitSetTargets, targetFieldsFor, trackingTypeLabel } from '../workouts/targets';
import { weightIsEach } from '../workouts/weight-basis';
import { WEEKDAY_WORDS, type BuildWorkoutArgs, type EditWorkoutArgs, type WorkoutChangeArgs, type WorkoutRowArgs } from './workout-args';

// Sova's draft workout: pure functions from checked tool arguments to the app's own workout document, and the coach's
// edits on it. Every rule and every sum is here, never in the model: which exercises exist, units, ranges, rest, set
// kinds, row numbers, dates, minutes. Nothing here reads or writes the database.

type MakeId = () => string;
/** `missing`: exercise names that are not in the library, as the model wrote them. */
export type DraftProblem = { ok: false; problems: string[]; missing: string[] };

// ---------------------------------------------------------------------------------------------------------------------
// The library

export type ExerciseMatch = { row: ExerciseIndexRow } | { suggestions: string[] };
export type ExerciseLibrary = { find: (name: string) => ExerciseMatch; search: (query: string, limit: number) => ExerciseIndexRow[] };

/** Looks exercises up by their exact library name (any case, spacing or accents); the coach's own wins over a built-in. */
export function exerciseLibrary(rows: readonly ExerciseIndexRow[], boosts: { favourites: readonly string[]; recent: readonly string[] } = { favourites: [], recent: [] }): ExerciseLibrary {
  const byName = new Map<string, ExerciseIndexRow>();
  for (const r of rows) {
    const key = normalizeSearchText(r.name);
    const had = byName.get(key);
    if (!had || (had.source === 'builtin' && r.source === 'custom')) byName.set(key, r);
  }
  const index = buildExerciseIndex([...rows]);
  const b = { favourites: new Set(boosts.favourites), recent: [...boosts.recent] };
  const search = (query: string, limit: number) => searchExercises(index, query, { muscles: [], equipment: [], customOnly: false }, b).slice(0, limit).map((h) => h.row);
  return {
    search,
    find: (name) => {
      const row = byName.get(normalizeSearchText(name));
      return row ? { row } : { suggestions: [...new Set(search(name, 4).map((r) => r.name))].slice(0, 3) };
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// From rows to a workout document

const DEFAULT_REST = 90;
const FIELD_ARG = { reps: 'reps', weight: 'weight', duration: 'seconds', distance: 'distance_m' } as const;
const PROBLEMS_MAX = 6;

const weightKg = (w: WorkoutRowArgs['weight'], units: UnitsLike): number | null => (w === undefined || w === 'none' ? null : Math.min(1000, toKg(w.value, w.unit ?? weightUnitOf(units))));

function unknownExercise(where: string, name: string, suggestions: string[]): string {
  return `${where}: "${name}" is not in the coach's library.${suggestions.length ? ` Closest: ${suggestions.join('; ')}.` : ''} Use an exact name from find_exercises.`;
}

/** Null when the sets say what to do; else what is missing, by the exercise's own kind. */
function targetProblem(ex: Pick<WorkoutExerciseDoc, 'exerciseName' | 'trackingType'>, s: WorkoutSetDoc): string | null {
  const fields = targetFieldsFor(ex.trackingType);
  if (s.toFailure) return s.setType === 'warmup' ? `${ex.exerciseName}: a warm-up can't be max reps` : null;
  const has = { reps: s.targetRepsMin !== null, weight: s.targetWeightKg !== null, duration: s.targetDurationS !== null, distance: s.targetDistanceM !== null };
  const main = (['reps', 'duration', 'distance'] as const).filter((f) => fields.includes(f));
  const need = main.length > 0 ? main : (['weight'] as const);
  if (need.some((f) => has[f])) return null;
  return `${ex.exerciseName} is measured by ${trackingTypeLabel(ex.trackingType)}: give ${need.map((f) => FIELD_ARG[f]).join(' or ')}`;
}

function setsOf(r: WorkoutRowArgs | WorkoutChangeArgs, row: ExerciseIndexRow, units: UnitsLike, makeId: MakeId): WorkoutSetDoc[] {
  const type = r.type ?? 'normal';
  const hasReps = targetFieldsFor(row.trackingType).includes('reps');
  const one = (): WorkoutSetDoc =>
    fitSetTargets(row.trackingType, {
      id: makeId(),
      setType: type,
      targetRepsMin: r.reps?.min ?? null,
      targetRepsMax: r.reps?.max ?? null,
      targetWeightKg: weightKg(r.weight, units),
      targetDurationS: r.seconds ?? null,
      targetDistanceM: r.distance_m ?? null,
      toFailure: r.reps?.toFailure ?? false,
      // One long effort (a bike warm-up) needs no rest after it unless the coach said so.
      restSeconds: type === 'drop' ? 0 : (r.rest_s ?? (!hasReps && (r.sets ?? 1) === 1 ? 0 : DEFAULT_REST)),
      note: r.set_note ?? null,
    });
  return Array.from({ length: r.sets ?? 1 }, one);
}

function exerciseOf(row: ExerciseIndexRow, sets: WorkoutSetDoc[], note: string | null, makeId: MakeId): WorkoutExerciseDoc {
  return {
    id: makeId(),
    exerciseId: row.id,
    exerciseName: row.name,
    trackingType: row.trackingType,
    note,
    eachSide: false,
    weightPerSide: weightIsEach(row.equipment, row.name),
    equipment: row.equipment,
    perSide: row.perSide ?? null,
    tempo: null,
    sets,
    substitutes: [],
  };
}

const roundsOf = (e: WorkoutExerciseDoc) => e.sets.filter((s) => s.setType !== 'drop').length;

/** In a superset only the last exercise carries the rest (one per round). */
function asSuperset(exercises: WorkoutExerciseDoc[]): WorkoutExerciseDoc[] {
  return exercises.map((e, i) => (i === exercises.length - 1 ? e : { ...e, sets: e.sets.map((s) => (s.restSeconds === 0 ? s : { ...s, restSeconds: 0 })) }));
}

/** The draft, checked by what each exercise measures and then by the app's own workout schema. */
function checked(doc: WorkoutDoc): { ok: true; doc: WorkoutDoc } | DraftProblem {
  const problems = new Set<string>();
  for (const { ex } of draftRows(doc)) for (const s of ex.sets) {
    const p = targetProblem(ex, s);
    if (p) problems.add(p);
  }
  if (problems.size === 0) {
    const parsed = WorkoutDoc.safeParse(doc);
    if (parsed.success) return { ok: true, doc: parsed.data };
    for (const i of parsed.error.issues) problems.add(i.message);
  }
  return { ok: false, problems: [...problems].slice(0, PROBLEMS_MAX), missing: [] };
}

/** The workout document for a build_workout call, every exercise matched to the coach's library. */
export function draftFromArgs(args: Pick<BuildWorkoutArgs, 'name' | 'notes' | 'exercises'>, lib: ExerciseLibrary, units: UnitsLike, makeId: MakeId): { ok: true; doc: WorkoutDoc } | DraftProblem {
  const problems: string[] = [];
  const missing: string[] = [];
  const sections: WorkoutDoc['sections'] = [];
  type Group = { section: string | null; superset: string | null; exercises: WorkoutExerciseDoc[] };
  const groups: Group[] = [];
  args.exercises.forEach((r, i) => {
    const hit = lib.find(r.exercise);
    if (!('row' in hit)) {
      problems.push(unknownExercise(`row ${i + 1}`, r.exercise, hit.suggestions));
      missing.push(r.exercise);
      return;
    }
    let sectionId: string | null = null;
    const wanted = r.section;
    if (wanted) {
      const found = sections.find((s) => s.name.toLowerCase() === wanted.toLowerCase());
      sectionId = found?.id ?? makeId();
      if (!found) sections.push({ id: sectionId, name: wanted });
    }
    const superset = r.superset?.toLowerCase() ?? null;
    const sets = setsOf(r, hit.row, units, makeId);
    const last = groups.at(-1);
    const group = superset
      ? groups.find((g) => g.section === sectionId && g.superset === superset)
      : last?.section === sectionId && last.superset === null && last.exercises[0]?.exerciseId === hit.row.id
        ? last
        : undefined;
    // The next row of the same exercise adds its sets (a warm-up, then the working sets, then a drop).
    const same = group?.exercises.find((e) => e.exerciseId === hit.row.id);
    if (same) {
      same.sets.push(...sets);
      if (r.note) same.note = same.note ? `${same.note} ${r.note}` : r.note;
      return;
    }
    const ex = exerciseOf(hit.row, sets, r.note ?? null, makeId);
    if (group) group.exercises.push(ex);
    else groups.push({ section: sectionId, superset, exercises: [ex] });
  });
  for (const g of groups) {
    if (!g.superset) continue;
    const label = `superset ${g.superset.toUpperCase()}`;
    if (g.exercises.length > MAX_SUPERSET_EXERCISES) problems.push(`${label} has ${g.exercises.length} exercises: use at most ${MAX_SUPERSET_EXERCISES}`);
    if (new Set(g.exercises.map(roundsOf)).size > 1) problems.push(`${label}: give every exercise the same number of sets`);
  }
  if (problems.length > 0) return { ok: false, problems: problems.slice(0, PROBLEMS_MAX), missing };
  const order = (id: string | null) => (id === null ? -1 : sections.findIndex((s) => s.id === id));
  const blocks: WorkoutBlockDoc[] = [...groups]
    .sort((a, b) => order(a.section) - order(b.section))
    .map((g) => {
      const pair = g.exercises.length > 1;
      return { id: makeId(), sectionId: g.section, kind: pair ? 'superset' : 'straight', exercises: pair ? asSuperset(g.exercises) : g.exercises };
    });
  return checked({ id: makeId(), name: args.name, notes: args.notes ?? null, sections, blocks });
}

// ---------------------------------------------------------------------------------------------------------------------
// Sova's changes to a draft, each one marked for the coach

/** What Sova did to the last draft: a word per changed exercise (by its row id), and what it took out. */
export type DraftMarks = { exercises: Record<string, string>; removed: { name: string; sectionId: string | null }[]; name: boolean; notes: boolean };
export const noMarks = (): DraftMarks => ({ exercises: {}, removed: [], name: false, notes: false });

export type DraftRow = { blockId: string; sectionId: string | null; ex: WorkoutExerciseDoc };
export const draftRows = (doc: WorkoutDoc): DraftRow[] => doc.blocks.flatMap((b) => b.exercises.map((ex) => ({ blockId: b.id, ex, sectionId: b.sectionId })));

const mapEx = (doc: WorkoutDoc, id: string, fn: (e: WorkoutExerciseDoc) => WorkoutExerciseDoc): WorkoutDoc => ({
  ...doc,
  blocks: doc.blocks.map((b) => (b.exercises.some((e) => e.id === id) ? { ...b, exercises: b.exercises.map((e) => (e.id === id ? fn(e) : e)) } : b)),
});

const normalCount = (sets: WorkoutSetDoc[]) => sets.filter((s) => s.setType === 'normal').length;

/** `n` working sets: more copies the last one, fewer drops from the end (with the drop sets under them). */
function withSetCount(sets: WorkoutSetDoc[], n: number, makeId: MakeId): WorkoutSetDoc[] {
  const out = [...sets];
  const lastNormal = () => out.map((s) => s.setType).lastIndexOf('normal');
  while (normalCount(out) < n && out.length < 20) {
    const at = lastNormal();
    const from = out[at < 0 ? out.length - 1 : at]!;
    out.splice(at < 0 ? out.length : at + 1, 0, { ...from, id: makeId(), setType: 'normal', note: null });
  }
  while (normalCount(out) > Math.max(1, n)) {
    const at = lastNormal();
    let end = at + 1;
    while (out[end]?.setType === 'drop') end++;
    out.splice(at, end - at);
  }
  return out;
}

function changedSets(ex: WorkoutExerciseDoc, c: WorkoutChangeArgs, units: UnitsLike, makeId: MakeId): WorkoutSetDoc[] {
  const kind = c.type ?? 'normal';
  const patch = (s: WorkoutSetDoc): WorkoutSetDoc =>
    fitSetTargets(ex.trackingType, {
      ...s,
      ...(c.reps ? { targetRepsMin: c.reps.min, targetRepsMax: c.reps.max, toFailure: c.reps.toFailure } : {}),
      ...(c.weight !== undefined ? { targetWeightKg: weightKg(c.weight, units) } : {}),
      ...(c.seconds !== undefined ? { targetDurationS: c.seconds } : {}),
      ...(c.distance_m !== undefined ? { targetDistanceM: c.distance_m } : {}),
      ...(c.rest_s !== undefined && s.setType !== 'drop' ? { restSeconds: c.rest_s } : {}),
      ...(c.set_note !== undefined ? { note: c.set_note } : {}),
    });
  if (!ex.sets.some((s) => s.setType === kind)) {
    // A warm-up or a drop the exercise does not have yet.
    const from = ex.sets[0]!;
    const made = Array.from({ length: c.sets ?? 1 }, () => patch({ ...from, id: makeId(), setType: kind, toFailure: false, note: null, restSeconds: kind === 'drop' ? 0 : from.restSeconds }));
    return kind === 'warmup' ? [...made, ...ex.sets] : [...ex.sets, ...made];
  }
  const sized = kind === 'normal' && c.sets !== undefined ? withSetCount(ex.sets, c.sets, makeId) : ex.sets;
  return sized.map((s) => (s.setType === kind ? patch(s) : s));
}

/** One superset keeps one number of rounds and one rest: a new set count goes to every exercise in it. */
function levelRounds(doc: WorkoutDoc, blockId: string, exId: string, makeId: MakeId): WorkoutDoc {
  const block = doc.blocks.find((b) => b.id === blockId);
  const from = block?.exercises.find((e) => e.id === exId);
  if (block?.kind !== 'superset' || !from) return doc;
  const n = normalCount(from.sets);
  return { ...doc, blocks: doc.blocks.map((b) => (b === block ? { ...b, exercises: asSuperset(b.exercises.map((e) => (e.id === exId ? e : { ...e, sets: withSetCount(e.sets, n, makeId) }))) } : b)) };
}

/** Applies edit_workout to the draft. Row numbers are the draft's as the model saw it, whatever the order of changes. */
export function editDraft(doc: WorkoutDoc, args: EditWorkoutArgs, lib: ExerciseLibrary, units: UnitsLike, makeId: MakeId): { ok: true; doc: WorkoutDoc; marks: DraftMarks } | DraftProblem {
  const before = draftRows(doc);
  const marks = noMarks();
  const problems: string[] = [];
  const missing: string[] = [];
  let out = doc;
  if (args.name && args.name !== doc.name) {
    out = { ...out, name: args.name };
    marks.name = true;
  }
  if (args.notes && args.notes !== doc.notes) {
    out = { ...out, notes: args.notes };
    marks.notes = true;
  }
  /** Where the next exercise added after the same row goes: after the one added before it. */
  const addedAfter = new Map<string, string>();
  (args.changes ?? []).forEach((c, i) => {
    const where = `change ${i + 1}`;
    const at = c.row === undefined ? undefined : before[c.row - 1];
    if (c.row !== undefined && !at) return void problems.push(`${where}: there is no row ${c.row}; the draft has rows 1 to ${before.length}`);
    const now = at ? draftRows(out).find((p) => p.ex.id === at.ex.id) : undefined;
    const hit = c.exercise && (c.action === 'replace' || c.action === 'add') ? lib.find(c.exercise) : null;
    if (hit && !('row' in hit)) {
      problems.push(unknownExercise(where, c.exercise!, hit.suggestions));
      missing.push(c.exercise!);
      return;
    }
    if (c.action === 'add') {
      const row = hit!.row;
      const ex = exerciseOf(row, setsOf(c, row, units, makeId), c.note ?? null, makeId);
      const named = c.section ? out.sections.find((s) => s.name.toLowerCase() === c.section!.toLowerCase()) : undefined;
      // A section emptied by a remove earlier in this call is gone: the exercise joins the last one instead.
      const kept = at?.sectionId != null && out.sections.some((s) => s.id === at.sectionId) ? at.sectionId : undefined;
      let sectionId = named?.id ?? kept ?? out.blocks.at(-1)?.sectionId ?? null;
      if (c.section && !named) {
        sectionId = makeId();
        out = { ...out, sections: [...out.sections, { id: sectionId, name: c.section }] };
      }
      const anchor = at ? (addedAfter.get(at.ex.id) ?? now?.blockId) : undefined;
      const anchored = anchor ? out.blocks.findIndex((b) => b.id === anchor && b.sectionId === sectionId) : -1;
      const end = out.blocks.reduce((last, b, bi) => (b.sectionId === sectionId ? bi : last), -1);
      const index = (anchored >= 0 ? anchored : end >= 0 ? end : out.blocks.length - 1) + 1;
      const block: WorkoutBlockDoc = { id: makeId(), sectionId, kind: 'straight', exercises: [ex] };
      out = { ...out, blocks: [...out.blocks.slice(0, index), block, ...out.blocks.slice(index)] };
      if (at) addedAfter.set(at.ex.id, block.id);
      marks.exercises[ex.id] = 'New';
      return;
    }
    if (!now) return void problems.push(`${where}: row ${c.row} is already replaced or removed in this call`);
    const old = now.ex;
    if (c.action === 'remove') {
      marks.removed.push({ name: old.exerciseName, sectionId: now.sectionId });
      delete marks.exercises[old.id];
      out = removeExercise(out, now.blockId, old.id);
    } else if (c.action === 'change') {
      out = mapEx(out, old.id, (e) => ({ ...e, ...(c.note !== undefined ? { note: c.note } : {}), sets: changedSets(e, c, units, makeId) }));
      if (c.sets !== undefined) out = levelRounds(out, now.blockId, old.id, makeId);
      marks.exercises[old.id] = 'Changed';
    } else {
      const row = hit!.row;
      // The new exercise keeps the sets, reps and rest; never the old one's weight or notes.
      const kept = old.sets.map((s) => fitSetTargets(row.trackingType, { ...s, id: makeId(), targetWeightKg: null, note: null }));
      const made = exerciseOf(row, kept, c.note ?? null, makeId);
      out = mapEx(out, old.id, () => ({ ...made, sets: changedSets(made, c, units, makeId) }));
      if (c.sets !== undefined) out = levelRounds(out, now.blockId, made.id, makeId);
      marks.exercises[made.id] = `Replaces ${old.exerciseName}`;
    }
  });
  if (problems.length > 0) return { ok: false, problems: problems.slice(0, PROBLEMS_MAX), missing };
  if (out.blocks.length === 0) return { ok: false, problems: ['a workout needs at least one exercise'], missing };
  const done = checked(out);
  return done.ok ? { ...done, marks } : done;
}

// ---------------------------------------------------------------------------------------------------------------------
// Words for the card

const clock = (s: number) => (s >= 60 && s % 60 === 0 && s < 3600 ? `${s / 60} min` : formatDuration(s));
const isPerSide = (e: WorkoutExerciseDoc) => !!e.perSide || !!e.eachSide;

function setTarget(s: WorkoutSetDoc, e: WorkoutExerciseDoc, units: UnitsLike): string {
  const fields = targetFieldsFor(e.trackingType);
  const side = isPerSide(e) ? ' each' : '';
  const parts: string[] = [];
  if (s.toFailure) parts.push(`max${side}`);
  else if (fields.includes('reps') && s.targetRepsMin !== null) {
    const max = s.targetRepsMax ?? s.targetRepsMin;
    parts.push((max === s.targetRepsMin ? String(max) : `${s.targetRepsMin}–${max}`) + side);
  }
  if (fields.includes('duration') && s.targetDurationS !== null) parts.push(clock(s.targetDurationS) + (fields.includes('reps') ? '' : side));
  if (fields.includes('distance') && s.targetDistanceM !== null) parts.push(formatDistance(s.targetDistanceM, units));
  if (fields.includes('weight') && s.targetWeightKg !== null) parts.push(formatSideWeight(s.targetWeightKg, units, e.weightPerSide, weightIsEach(e.equipment, e.exerciseName)));
  return parts.join(' · ');
}

/** "3 × 8 · 40 kg", "5 min", "3 × 10 each"; sets that differ are listed: "Warm-up 10 · 20 kg, 3 × 8 · 40 kg". */
export function draftSetsLine(e: WorkoutExerciseDoc, units: UnitsLike): string {
  const groups: { text: string; type: WorkoutSetDoc['setType']; n: number }[] = [];
  for (const s of e.sets) {
    const text = setTarget(s, e, units);
    const last = groups.at(-1);
    if (last?.text === text && last.type === s.setType) last.n++;
    else groups.push({ text, type: s.setType, n: 1 });
  }
  const reps = targetFieldsFor(e.trackingType).includes('reps');
  return groups
    .map((g) => {
      const mark = g.type === 'warmup' ? 'Warm-up ' : g.type === 'drop' ? 'Drop ' : '';
      return mark + (g.n > 1 || (reps && g.type === 'normal') ? `${g.n} × ${g.text}` : g.text);
    })
    .join(', ');
}

const SETUP_S = 60;
const REP_S = 3;
const METRE_S = 0.36; // about 10 km/h
/** A rough length in minutes, to the nearest 5: the work, the rest, and a minute to set up each exercise. */
export function draftMinutes(doc: WorkoutDoc): number {
  let total = 0;
  for (const { ex } of draftRows(doc)) {
    total += SETUP_S;
    for (const s of ex.sets) {
      const work = s.targetDurationS ?? (s.targetDistanceM !== null ? s.targetDistanceM * METRE_S : s.toFailure ? 45 : (s.targetRepsMax ?? s.targetRepsMin ?? 10) * REP_S);
      total += work * (isPerSide(ex) ? 2 : 1) + s.restSeconds;
    }
  }
  return Math.max(5, Math.round(total / 300) * 5);
}

/** The texts a client will read in this workout, the workout's own note first. Shown on the Confirm card. */
export function draftClientNotes(doc: WorkoutDoc): string[] {
  const out = doc.notes?.trim() ? [doc.notes.trim()] : [];
  for (const { ex } of draftRows(doc)) {
    if (ex.note?.trim()) out.push(`${ex.exerciseName}: ${ex.note.trim()}`);
    const seen = new Set<string>();
    ex.sets.forEach((s, i) => {
      const note = s.note?.trim();
      if (!note || seen.has(note)) return;
      seen.add(note);
      out.push(`${ex.exerciseName}, set ${i + 1}: ${note}`);
    });
  }
  return out;
}

/** The draft as the model reads it: numbered rows, no ids. */
export function draftForModel(doc: WorkoutDoc, units: UnitsLike): Record<string, unknown> {
  const sections = new Map(doc.sections.map((s) => [s.id, s.name]));
  const supersets = new Set(doc.blocks.filter((b) => b.kind === 'superset').map((b) => b.id));
  return {
    name: doc.name,
    ...(doc.notes ? { notes: doc.notes } : {}),
    minutes: draftMinutes(doc),
    rows: draftRows(doc).map(({ ex, sectionId, blockId }, i) => ({
      row: i + 1,
      ...(sectionId ? { section: sections.get(sectionId) } : {}),
      exercise: ex.exerciseName,
      sets: draftSetsLine(ex, units),
      rest_s: ex.sets.at(-1)?.restSeconds ?? 0,
      ...(ex.note ? { note: ex.note } : {}),
      ...(supersets.has(blockId) ? { superset: true } : {}),
    })),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The coach's own edits on the card

export type DraftField = 'sets' | 'reps' | 'weight' | 'time' | 'distance' | 'rest';
export type DraftStep = { field: DraftField; label: string; value: number | null; text: string };

const working = (e: WorkoutExerciseDoc) => e.sets.filter((s) => s.setType === 'normal');

/**
 * The steppers of one exercise, by what it measures. `value` is the number to type over, in the coach's units. In a
 * superset only the last exercise has a rest (one per round), so only that one shows it.
 */
export function draftSteps(doc: WorkoutDoc, exId: string, units: UnitsLike): DraftStep[] {
  const block = doc.blocks.find((b) => b.exercises.some((e) => e.id === exId));
  const e = block?.exercises.find((x) => x.id === exId);
  if (!block || !e) return [];
  const s = working(e)[0] ?? e.sets[0]!;
  const fields = targetFieldsFor(e.trackingType);
  const out: DraftStep[] = [{ field: 'sets', label: 'Sets', value: working(e).length, text: String(working(e).length) }];
  if (fields.includes('reps')) {
    const max = s.targetRepsMax ?? s.targetRepsMin;
    const range = s.targetRepsMin !== null && s.targetRepsMin !== max;
    out.push({ field: 'reps', label: 'Reps', value: s.toFailure ? null : max, text: s.toFailure ? 'Max' : max === null ? '—' : range ? `${s.targetRepsMin}–${max}` : String(max) });
  }
  if (fields.includes('weight')) {
    const kg = s.targetWeightKg;
    out.push({ field: 'weight', label: 'Weight', value: kg === null ? null : fromKg(kg, weightUnitOf(units)), text: kg === null ? '—' : formatSideWeight(kg, units) });
  }
  if (fields.includes('duration')) out.push({ field: 'time', label: 'Time', value: s.targetDurationS, text: s.targetDurationS === null ? '—' : clock(s.targetDurationS) });
  if (fields.includes('distance')) out.push({ field: 'distance', label: 'Distance', value: s.targetDistanceM, text: s.targetDistanceM === null ? '—' : formatDistance(s.targetDistanceM, units) });
  const rest = e.sets.filter((x) => x.setType !== 'drop').at(-1) ?? s;
  if (e === block.exercises.at(-1)) out.push({ field: 'rest', label: 'Rest', value: rest.restSeconds, text: `${rest.restSeconds} s` });
  return out;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Changes the working sets (`all`: the warm-ups too); an exercise with none changes its first set. */
function patchWorking(doc: WorkoutDoc, exId: string, fn: (s: WorkoutSetDoc) => Partial<WorkoutSetDoc>, all = false): WorkoutDoc {
  return mapEx(doc, exId, (e) => {
    const any = working(e).length > 0;
    return { ...e, sets: e.sets.map((s, i) => (s.setType === 'normal' || (all && s.setType !== 'drop') || (!any && i === 0) ? { ...s, ...fn(s) } : s)) };
  });
}

/** One tap on − or +. Ranges move together ("8–10" to "9–11") and sets with different weights keep their steps. */
export function stepDraft(doc: WorkoutDoc, exId: string, field: DraftField, dir: -1 | 1, units: UnitsLike, makeId: MakeId): WorkoutDoc {
  const place = draftRows(doc).find((p) => p.ex.id === exId);
  if (!place) return doc;
  const unit = weightUnitOf(units);
  /** Small steps up to a limit, bigger ones above it; the limit itself steps down small. */
  const size = (now: number, limit: number, small: number, big: number) => (now < limit || (dir < 0 && now === limit) ? small : big);
  switch (field) {
    case 'sets':
      return typeDraft(doc, exId, 'sets', working(place.ex).length + dir, units, makeId);
    case 'reps':
      return patchWorking(doc, exId, (s) => {
        if (s.toFailure) return dir < 0 ? { toFailure: false, targetRepsMin: 10, targetRepsMax: 10 } : {};
        const lo = s.targetRepsMin ?? s.targetRepsMax ?? 0;
        const hi = s.targetRepsMax ?? lo;
        return lo + dir < 1 || hi + dir > 1000 ? {} : { targetRepsMin: lo + dir, targetRepsMax: hi + dir };
      });
    case 'weight':
      return patchWorking(doc, exId, (s) => {
        const now = s.targetWeightKg === null ? 0 : fromKg(s.targetWeightKg, unit);
        const next = now + dir * (unit === 'kg' ? size(now, 20, 1, 2.5) : size(now, 45, 2.5, 5));
        return { targetWeightKg: next <= 0 ? null : clamp(toKg(next, unit), 0, 1000) };
      });
    case 'time':
      return patchWorking(doc, exId, (s) => {
        const now = s.targetDurationS ?? 0;
        return { targetDurationS: clamp(now + dir * size(now, 120, 5, 60), 5, 86_400) };
      });
    case 'distance':
      return patchWorking(doc, exId, (s) => {
        const now = s.targetDistanceM ?? 0;
        return { targetDistanceM: clamp(now + dir * size(now, 1000, 50, 500), 10, 1_000_000) };
      });
    case 'rest':
      return patchWorking(doc, exId, (s) => ({ restSeconds: clamp(s.restSeconds + dir * 15, 0, 3600) }), true);
  }
}

/** A number typed over a stepper, in the coach's units; out-of-range numbers go to the nearest allowed one. */
export function typeDraft(doc: WorkoutDoc, exId: string, field: DraftField, value: number, units: UnitsLike, makeId: MakeId): WorkoutDoc {
  const place = draftRows(doc).find((p) => p.ex.id === exId);
  if (!place || !Number.isFinite(value)) return doc;
  const whole = Math.round(value);
  switch (field) {
    case 'sets': {
      const others = place.ex.sets.length - working(place.ex).length;
      const sized = mapEx(doc, exId, (e) => ({ ...e, sets: withSetCount(e.sets, clamp(whole, 1, 20 - others), makeId) }));
      return levelRounds(sized, place.blockId, exId, makeId);
    }
    case 'reps':
      return patchWorking(doc, exId, () => ({ toFailure: false, targetRepsMin: clamp(whole, 1, 1000), targetRepsMax: clamp(whole, 1, 1000) }));
    case 'weight':
      return patchWorking(doc, exId, () => ({ targetWeightKg: value <= 0 ? null : clamp(toKg(value, weightUnitOf(units)), 0, 1000) }));
    case 'time':
      return patchWorking(doc, exId, () => ({ targetDurationS: clamp(whole, 1, 86_400) }));
    case 'distance':
      return patchWorking(doc, exId, () => ({ targetDistanceM: clamp(value, 1, 1_000_000) }));
    case 'rest':
      return patchWorking(doc, exId, () => ({ restSeconds: clamp(whole, 0, 3600) }), true);
  }
}

export function noteDraft(doc: WorkoutDoc, exId: string, note: string): WorkoutDoc {
  return mapEx(doc, exId, (e) => ({ ...e, note: note.trim() === '' ? null : note.slice(0, 500) }));
}

/** The draft without one exercise; the last one stays (a workout needs one). */
export function removeFromDraft(doc: WorkoutDoc, exId: string): WorkoutDoc {
  const rows = draftRows(doc);
  const at = rows.find((p) => p.ex.id === exId);
  return at && rows.length > 1 ? removeExercise(doc, at.blockId, exId) : doc;
}

// ---------------------------------------------------------------------------------------------------------------------
// Days

/** "any_day" as null, a date, or why not. A weekday means the next one, today included. */
export function resolveDay(day: string, today: IsoDate): { ok: true; date: IsoDate | null } | { ok: false; problem: string } {
  if (day === 'any_day') return { ok: true, date: null };
  if (day === 'today') return { ok: true, date: today };
  if (day === 'tomorrow') return { ok: true, date: addDays(today, 1) };
  const w = (WEEKDAY_WORDS as readonly string[]).indexOf(day);
  if (w >= 0) return { ok: true, date: addDays(today, (w - new Date(`${today}T00:00:00Z`).getUTCDay() + 7) % 7) };
  const real = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== day) return { ok: false, problem: `${day} is not a real date` };
  if (day < today) return { ok: false, problem: `${day} has passed; today is ${today}` };
  return { ok: true, date: day };
}

export type DraftDay = { date: IsoDate; weekday: string; day: number; past: boolean };
/** The week (Monday first) `weeks` after this one; never before this week. */
export function draftWeek(today: IsoDate, weeks: number): DraftDay[] {
  const start = addDays(startOfWeek(today), Math.max(0, weeks) * 7);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    return { date, ...dayTile(date), past: date < today };
  });
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const draftMonthName = (date: IsoDate): string => MONTHS[Number(date.slice(5, 7)) - 1]!;
/** "Thursday 7 January". */
export const draftDayName = (date: IsoDate): string => `${formatPlainLongWeekday(date)} ${Number(date.slice(8))} ${draftMonthName(date)}`;

// ---------------------------------------------------------------------------------------------------------------------
// People

const first = (name: string) => normalizeSearchText(name).split(' ')[0] ?? '';

/** The clients a typed name fits: the full name if one has it, else everyone whose first or last name it is. */
export function clientsNamed<T extends { name: string }>(typed: string, clients: readonly T[]): T[] {
  const want = normalizeSearchText(typed);
  if (!want) return [];
  const full = clients.filter((c) => normalizeSearchText(c.name) === want);
  if (full.length > 0) return full;
  return clients.filter((c) => {
    const n = normalizeSearchText(c.name);
    return n.split(' ').includes(want) || (want.includes(' ') && n.startsWith(want));
  });
}

/** The other clients who share this one's first name, unless the coach's own words already say which one they mean. */
export function sameFirstName<T extends { id: string; name: string }>(target: T, clients: readonly T[], coachWords: string): T[] {
  const twins = clients.filter((c) => c.id !== target.id && first(c.name) === first(target.name));
  if (twins.length === 0 || coachWords.toLowerCase().includes(target.id.toLowerCase())) return [];
  const full = normalizeSearchText(target.name);
  const unique = !twins.some((c) => normalizeSearchText(c.name) === full);
  return unique && ` ${normalizeSearchText(coachWords)} `.includes(` ${full} `) ? [] : twins;
}
