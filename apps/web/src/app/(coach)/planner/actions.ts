'use server';

import { revalidatePath } from 'next/cache';
import { PROGRAM_WEEKS_MAX, WorkoutDoc, baseWorkoutName, cleanMuscleEdit, duplicateWorkoutDoc, isProgramCopy, programCopyName } from '@caltracker/shared';
import { fail, type ActionFailure } from '@/lib/action-result';
import { workoutCheckCode } from '@/lib/action-errors';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { saveWorkout, type SaveWorkoutOutcome } from '../workouts/actions';
import { clientToday, dateIn, programDayOn, type TodayClients } from './day-swap';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHERE = 'action:planner.saveOnlyThisProgram';
/** Numbered copy names tried before giving up ("Upper A (Block 1 2)" … "(Block 1 9)"). */
const COPY_NAMES_MAX = 9;

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;

const invalidDoc = (where: string, issues: { path: PropertyKey[]; message: string }[]) => ({
  ...fail('workout_fields_invalid', where),
  issues: issues.map((i) => ({ path: i.path.filter((p): p is string | number => typeof p !== 'symbol'), message: i.message })),
});

/**
 * The Planner's "Also update the Library workout" (and Save on a picked workout): the normal Library save
 * (saveWorkout → save_workout), after checking the workout is a Library workout of the coach's own workspace.
 */
export async function saveToLibrary(doc: unknown): Promise<SaveWorkoutOutcome> {
  const { workspaceId } = await requireCoach();
  const parsed = WorkoutDoc.safeParse(doc);
  if (!parsed.success) return invalidDoc('action:planner.saveToLibrary', parsed.error.issues);
  const supabase = await createServerSupabase();
  const { data: own, error } = await supabase
    .from('workouts')
    .select('id')
    .eq('id', parsed.data.id)
    .eq('workspace_id', workspaceId)
    .is('client_id', null)
    .maybeSingle();
  if (error) return fail('workout_save_failed', 'action:planner.saveToLibrary');
  if (!own) return fail('workout_not_in_library', 'action:planner.saveToLibrary');
  return saveWorkout(parsed.data);
}

/**
 * Whether a workout can be (or already is) `programId`'s own copy: every program day that uses it is in that program,
 * no open invite plan copies it, and it carries that program's copy name. The days decide where an edit lands; the
 * name tells the copy apart from an original that only this program happens to use (whose Library workout must stay).
 */
async function isOwnCopy(supabase: Supabase, workspaceId: string, programId: string, programName: string, w: { id: string; name: string }) {
  if (!isProgramCopy(w.name, programName)) return false;
  const [uses, invites] = await Promise.all([
    supabase.from('program_workouts').select('program_id').eq('workout_id', w.id).eq('workspace_id', workspaceId),
    supabase.from('client_invite_plan_items').select('id', { count: 'exact', head: true }).eq('workout_id', w.id).eq('workspace_id', workspaceId),
  ]);
  if (uses.error || invites.error) throw new Error('Could not check the workout’s uses');
  return uses.data.every((u) => u.program_id === programId) && (invites.count ?? 0) === 0;
}

export type OnlyThisProgramOutcome = (SaveWorkoutOutcome & { ok: false }) | { ok: true; id: string; name: string; days: number };

/**
 * The Planner's "Only this program": the edited workout goes to this program only. Every day of the program that uses
 * the workout moves to the program's own copy, "<name> (<program>)"; the Library workout and every other program stay
 * as they were.
 * - The workout already is this program's own copy (see isOwnCopy): saved in place.
 * - The program already has its own copy of it (same name, used only here): that copy gets the edit (new row ids, its
 *   own id and name), so a second edit never makes a second copy.
 * - Otherwise a new copy, named uniquely ("<name> (<program> 2)" when the plain name is taken by something else).
 * Suffixes never stack: the copy is named from the workout's base name. Same save paths and permissions as the program
 * page: save_workout and set_program_slot_workout (both check the caller coaches the workspace), plus the workspace
 * filter from requireCoach. If moving a day fails, the days already moved go back and a new copy is deleted.
 */
export async function saveOnlyThisProgram(input: { programId: string; doc: unknown }): Promise<OnlyThisProgramOutcome> {
  const { workspaceId } = await requireCoach();
  if (typeof input?.programId !== 'string' || !UUID.test(input.programId)) return fail('program_not_found', WHERE);
  const parsed = WorkoutDoc.safeParse(input.doc);
  if (!parsed.success) return invalidDoc(WHERE, parsed.error.issues);
  const doc = parsed.data;
  const supabase = await createServerSupabase();
  try {
    const [program, slots, current] = await Promise.all([
      supabase.from('programs').select('name').eq('id', input.programId).eq('workspace_id', workspaceId).maybeSingle(),
      supabase.from('program_workouts').select('id, program_id').eq('workout_id', doc.id).eq('workspace_id', workspaceId),
      supabase.from('workouts').select('name').eq('id', doc.id).eq('workspace_id', workspaceId).is('client_id', null).maybeSingle(),
    ]);
    if (program.error || slots.error || current.error) return fail('workout_save_failed', WHERE);
    if (!program.data) return fail('program_deleted', WHERE);
    if (!current.data) return fail('workout_not_in_library', WHERE);
    const programName = program.data.name;
    const here = slots.data.filter((s) => s.program_id === input.programId).map((s) => s.id);
    if (here.length === 0) return fail('program_day_gone', WHERE);

    // A rename made in the Planner (the draft's name differs from the saved one) goes to the program's copy, named by
    // the same convention ("<new name> (<program>)"); the Library workout keeps its own name.
    let nameTaken = false;
    const renamed = doc.name.trim() !== current.data.name;
    const ownName = renamed && !isProgramCopy(doc.name, programName) ? programCopyName(doc.name, programName) : renamed ? doc.name : current.data.name;

    // A renamed own copy keeps its row only when the new name is free; otherwise it is saved as a new, uniquely named copy.
    if (renamed && ownName !== current.data.name) {
      const clash = await supabase.from('workouts').select('id').eq('workspace_id', workspaceId).is('client_id', null).eq('name', ownName).neq('id', doc.id).limit(1);
      if (clash.error) return fail('workout_save_failed', WHERE);
      if (clash.data && clash.data.length > 0) nameTaken = true;
    }

    // 1. Already this program's own copy: save in place.
    if (!nameTaken && await isOwnCopy(supabase, workspaceId, input.programId, programName, { id: doc.id, name: current.data.name })) {
      const saved = await saveWorkout({ ...doc, name: ownName });
      if (!saved.ok) return saved;
      revalidatePath(`/programs/${input.programId}`);
      return { ok: true, id: saved.id, name: ownName, days: here.length };
    }

    // 2. The program's existing copy of this workout, or 3. a new, uniquely named one.
    const base = baseWorkoutName(renamed ? doc.name : current.data.name, programName);
    const names = Array.from({ length: COPY_NAMES_MAX }, (_, i) => programCopyName(base, programName, i + 1));
    const taken = await supabase.from('workouts').select('id, name').eq('workspace_id', workspaceId).is('client_id', null).in('name', names);
    if (taken.error) return fail('workout_save_failed', WHERE);
    let target: { id: string; name: string; reused: boolean } | null = null;
    for (const name of names) {
      // The edited workout itself counts as holding its own name (step 1 found it isn't this program's copy).
      const holders = taken.data.filter((w) => w.name === name);
      if (holders.length === 0) {
        target = { id: crypto.randomUUID(), name, reused: false };
        break;
      }
      // A renamed workout never takes over another workout's copy: it always gets a new, uniquely named one.
      const own = !renamed && holders.length === 1 && holders[0]!.id !== doc.id && (await isOwnCopy(supabase, workspaceId, input.programId, programName, holders[0]!)) ? holders[0]! : null;
      if (own) {
        target = { id: own.id, name: own.name, reused: true };
        break;
      }
    }
    if (!target) return fail('workout_save_failed', WHERE);

    const copy = duplicateWorkoutDoc(doc, () => crypto.randomUUID());
    copy.id = target.id;
    copy.name = target.name;
    const { data: id, error } = await supabase.rpc('save_workout', { p_workspace_id: workspaceId, p_doc: copy });
    if (error) {
      if (error.code === '23514') return fail(workoutCheckCode(error.message), WHERE);
      return fail('workout_save_failed', WHERE);
    }
    const moved: string[] = [];
    for (const slotId of here) {
      const { data: ok, error: moveError } = await supabase.rpc('set_program_slot_workout', { p_slot_id: slotId, p_workout_id: id });
      if (moveError || !ok) {
        for (const back of moved) await supabase.rpc('set_program_slot_workout', { p_slot_id: back, p_workout_id: doc.id });
        if (!target.reused) await supabase.from('workouts').delete().eq('id', id).eq('workspace_id', workspaceId).is('client_id', null);
        return fail('workout_save_failed', WHERE);
      }
      moved.push(slotId);
    }
    revalidatePath('/workouts');
    revalidatePath(`/programs/${input.programId}`);
    return { ok: true, id, name: target.name, days: moved.length };
  } catch {
    return fail('workout_save_failed', WHERE);
  }
}

const MUSCLES_WHERE = 'action:planner.saveExerciseMuscles';

/**
 * The Planner's "Muscles…" editor: sets an exercise's primary and secondary muscles for the whole workspace (owner
 * decision, 11 Dec). A built-in exercise is not the coach's to change, so the answer goes on this workspace's
 * exercise_overrides row (readers use it before the built-in tags); a custom exercise of this workspace is updated
 * itself. The workspace comes from requireCoach, never from the browser; RLS (is_coach_of) is the second lock. Names
 * are cleaned to the library's (cleanMuscleEdit) and the database check allows nothing else.
 */
export async function saveExerciseMuscles(
  exerciseId: string,
  edit: { primary: readonly string[]; secondary: readonly string[] },
): Promise<{ ok: true; primary: string[]; secondary: string[] } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (typeof exerciseId !== 'string' || !UUID.test(exerciseId) || !Array.isArray(edit?.primary) || !Array.isArray(edit?.secondary)) {
    return fail('request_invalid', MUSCLES_WHERE);
  }
  const { primary, secondary } = cleanMuscleEdit(edit);
  const supabase = await createServerSupabase();
  const found = await supabase.from('exercises').select('id, source, workspace_id').eq('id', exerciseId).maybeSingle();
  if (found.error) return fail('exercise_save_failed', MUSCLES_WHERE);
  const ex = found.data;
  if (!ex || (ex.source === 'custom' && ex.workspace_id !== workspaceId)) return fail('exercise_not_found', MUSCLES_WHERE);

  if (ex.source === 'custom') {
    const res = await supabase
      .from('exercises')
      .update({ primary_muscles: primary, secondary_muscles: secondary })
      .eq('id', exerciseId)
      .eq('workspace_id', workspaceId)
      .eq('source', 'custom')
      .select('id');
    if (res.error || res.data.length === 0) return fail('exercise_save_failed', MUSCLES_WHERE);
  } else {
    const updated = await supabase
      .from('exercise_overrides')
      .update({ primary_muscles: primary, secondary_muscles: secondary })
      .eq('workspace_id', workspaceId)
      .eq('exercise_id', exerciseId)
      .select('exercise_id');
    if (updated.error) return fail('exercise_save_failed', MUSCLES_WHERE);
    if (updated.data.length === 0) {
      const inserted = await supabase
        .from('exercise_overrides')
        .insert({ workspace_id: workspaceId, exercise_id: exerciseId, primary_muscles: primary, secondary_muscles: secondary });
      if (inserted.error) return fail('exercise_save_failed', MUSCLES_WHERE);
    }
  }
  revalidatePath('/planner');
  return { ok: true, primary, secondary };
}

const SWAP_WHERE = 'action:planner.swapProgramDays';
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
type DaysInput = { programId: string; week: number; dayA: number; dayB: number };
const validDays = (i: DaysInput | null | undefined): i is DaysInput =>
  !!i && typeof i.programId === 'string' && UUID.test(i.programId) && isInt(i.week, 1, PROGRAM_WEEKS_MAX) && isInt(i.dayA, 1, 7) && isInt(i.dayB, 1, 7) && i.dayA !== i.dayB;

/**
 * The Planner's "Other days this week" swap, on Save: trades every workout (and the days' alternates) of two days of one
 * program week in one transaction (swap_program_days, SECURITY INVOKER: RLS and the column grants decide). The program
 * must be in the signed-in coach's workspace (requireCoach) on top of RLS. 42501 (not the coach's program) reads as
 * the program gone; 22023 (a day or week the program doesn't have) as the day gone.
 */
export async function swapProgramDays(input: DaysInput): Promise<{ ok: true; moved: number } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!validDays(input)) return fail('request_invalid', SWAP_WHERE);
  const supabase = await createServerSupabase();
  const own = await supabase.from('programs').select('id').eq('id', input.programId).eq('workspace_id', workspaceId).maybeSingle();
  if (own.error) return fail('program_save_failed', SWAP_WHERE);
  if (!own.data) return fail('program_deleted', SWAP_WHERE);
  const { data, error } = await supabase.rpc('swap_program_days', {
    p_program_id: input.programId,
    p_week: input.week,
    p_day_a: input.dayA,
    p_day_b: input.dayB,
  });
  if (error) {
    const code = error.code === '42501' ? 'program_deleted' : error.code === '22023' ? 'program_day_gone' : 'program_save_failed';
    return fail(code, SWAP_WHERE);
  }
  revalidatePath(`/programs/${input.programId}`);
  revalidatePath('/planner');
  return { ok: true, moved: typeof data === 'number' ? data : 0 };
}

const TODAY_WHERE = 'action:planner.daySwapTodayClients';
const DAY_MS = 86_400_000;

/**
 * For the day-swap picker's "today" check (TODAY_SWAP_POLICY): per day of `week`, how many clients on this program have
 * it as their today (as Live Sync's client_today works it out) and haven't started or finished a workout today. Only
 * current clients, assignments not ended or cancelled by today. Reads only; the workspace comes from requireCoach.
 */
export async function daySwapTodayClients(input: { programId: string; week: number }): Promise<{ ok: true; today: TodayClients } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!input || typeof input.programId !== 'string' || !UUID.test(input.programId) || !isInt(input.week, 1, PROGRAM_WEEKS_MAX)) {
    return fail('request_invalid', TODAY_WHERE);
  }
  const supabase = await createServerSupabase();
  try {
    const assignments = await supabase
      .from('program_assignments')
      .select('id, client_id, start_date, end_date, cancelled_on')
      .eq('program_id', input.programId)
      .eq('workspace_id', workspaceId);
    if (assignments.error) return fail('server_error', TODAY_WHERE);
    if (assignments.data.length === 0) return { ok: true, today: {} };
    const clientIds = [...new Set(assignments.data.map((a) => a.client_id))];
    const [members, staff] = await Promise.all([
      supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client').in('user_id', clientIds),
      supabase.from('workspace_members').select('user_id, role').eq('workspace_id', workspaceId).in('role', ['owner', 'staff']),
    ]);
    if (members.error || staff.error) return fail('server_error', TODAY_WHERE);
    const current = new Set(members.data.map((m) => m.user_id));
    const staffIds = [...staff.data].sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner')).map((m) => m.user_id);
    const profiles = await supabase.from('profiles').select('id, time_zone').in('id', [...new Set([...clientIds, ...staffIds])]);
    if (profiles.error) return fail('server_error', TODAY_WHERE);
    const zoneOf = new Map(profiles.data.map((p) => [p.id, p.time_zone]));
    const staffZones = staffIds.map((id) => zoneOf.get(id));
    const now = new Date();

    const candidates: { assignmentId: string; clientId: string; day: number; today: string; zone: string | null }[] = [];
    for (const a of assignments.data) {
      if (!current.has(a.client_id)) continue;
      const zones = [zoneOf.get(a.client_id), ...staffZones];
      const today = clientToday(zones, now);
      if ((a.end_date && a.end_date < today) || (a.cancelled_on && a.cancelled_on <= today)) continue;
      const on = programDayOn(a.start_date, today);
      if (!on || on.week !== input.week) continue;
      const zone = zones.find((z): z is string => !!z && z !== 'UTC' && dateIn(z, now) !== null) ?? null;
      candidates.push({ assignmentId: a.id, clientId: a.client_id, day: on.day, today, zone });
    }
    if (candidates.length === 0) return { ok: true, today: {} };

    // Started or done logs from the last two days (covers every zone's today), and the calendar day of their workouts.
    const since = new Date(now.getTime() - 2 * DAY_MS).toISOString();
    const logs = await supabase
      .from('workout_logs')
      .select('client_id, workout_id, started_at, finished_at')
      .in('client_id', [...new Set(candidates.map((c) => c.clientId))])
      .in('status', ['in_progress', 'completed'])
      .gte('started_at', since);
    if (logs.error) return fail('server_error', TODAY_WHERE);
    const workoutIds = [...new Set(logs.data.map((l) => l.workout_id).filter((id): id is string => id !== null))];
    const copies = workoutIds.length
      ? await supabase.from('workouts').select('id, assignment_id, scheduled_on').in('id', workoutIds)
      : { data: [] as { id: string; assignment_id: string | null; scheduled_on: string | null }[], error: null };
    if (copies.error) return fail('server_error', TODAY_WHERE);
    const copyOf = new Map(copies.data.map((c) => [c.id, c]));

    const today: Record<number, number> = {};
    for (const c of candidates) {
      const logged = logs.data.some((l) => {
        if (l.client_id !== c.clientId) return false;
        const copy = l.workout_id ? copyOf.get(l.workout_id) : undefined;
        if (copy && copy.assignment_id === c.assignmentId && copy.scheduled_on === c.today) return true;
        return c.zone !== null && dateIn(c.zone, new Date(l.finished_at ?? l.started_at)) === c.today;
      });
      if (!logged) today[c.day] = (today[c.day] ?? 0) + 1;
    }
    return { ok: true, today };
  } catch {
    return fail('server_error', TODAY_WHERE);
  }
}
