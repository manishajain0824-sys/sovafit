import type { Metadata } from 'next';
import type { ExerciseMuscles, WorkoutDoc } from '@caltracker/shared';
import { PageHeader } from '@/components/ui';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadWorkoutDocs } from '@/lib/workouts';
import { LibraryTabs } from '../library-tabs';
import { PlannerView, type PlannerProgram, type PlannerSlot } from './planner-view';
import styles from './planner.module.css';
import { parseScope } from './scope';

export const metadata: Metadata = { title: 'Planner' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Columns the coach can pick (6 fit side by side at 1440). */
const PICKED_MAX = 6;
// Same cap as the workout library page.
const LIBRARY_LIMIT = 200;
/** Full Program: at most 7 days x 12 workouts a day per week (the slot query is also bounded by weeks). */
const SLOTS_PER_WEEK_MAX = 84;
/** Exercise ids per muscles query, so the URL stays short. */
const MUSCLE_CHUNK = 150;

type SearchParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/**
 * Library > Planner (board luis-dec8): picked workouts, or one week of a program, side by side as whole workouts.
 * `?w=<id>,<id>` are the picked workouts; `?program=<id>&week=<n>` is a program week. Everything loads through the
 * coach's workspace (requireCoach) on top of RLS.
 */
export default async function PlannerPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { workspaceId, unitPrefs: units } = await requireCoach();
  const params = await searchParams;
  const supabase = await createServerSupabase();

  const [library, programs] = await Promise.all([
    supabase.from('workouts').select('id, name').eq('workspace_id', workspaceId).is('client_id', null).order('name').limit(LIBRARY_LIMIT),
    supabase.from('programs').select('id, name, weeks').eq('workspace_id', workspaceId).order('name').limit(LIBRARY_LIMIT),
  ]);
  if (library.error) throw new Error(`Could not load workouts: ${library.error.message}`);
  if (programs.error) throw new Error(`Could not load programs: ${programs.error.message}`);

  const programId = one(params.program);
  const program: PlannerProgram | null = UUID.test(programId) ? (programs.data.find((p) => p.id === programId) ?? null) : null;
  const mode = program ? 'program' : one(params.mode) === 'program' ? 'program' : 'picked';

  const docs: Record<string, WorkoutDoc> = {};
  async function loadDocs(ids: string[]) {
    const loaded = await loadWorkoutDocs(supabase, ids);
    for (const l of loaded) if (l && l.clientId === null) docs[l.doc.id] = l.doc;
  }

  let picked: string[] = [];
  let slots: PlannerSlot[] = [];
  let week = 1;
  const scope = program ? parseScope(one(params.scope)) : 'week';
  const otherPrograms: Record<string, number> = {};
  if (program) {
    week = Math.min(Math.max(1, Number.parseInt(one(params.week), 10) || 1), program.weeks);
    // Full Program reads every week in one bounded query; the unique workouts then load in one more.
    let q = supabase
      .from('program_workouts')
      .select('id, week, day, position, workout_id, workouts(name)')
      .eq('program_id', program.id)
      .eq('workspace_id', workspaceId);
    if (scope === 'week') q = q.eq('week', week);
    const res = await q
      .order('week')
      .order('day')
      .order('position')
      .limit(scope === 'full' ? program.weeks * SLOTS_PER_WEEK_MAX : SLOTS_PER_WEEK_MAX);
    if (res.error) throw new Error(`Could not load the program's workouts: ${res.error.message}`);
    slots = res.data.map((s) => ({ id: s.id, week: s.week, day: s.day, position: s.position, workoutId: s.workout_id, workoutName: s.workouts?.name ?? '' }));
    const ids = [...new Set(slots.map((s) => s.workoutId))];
    await loadDocs(ids);
    // For the save question: how many other programs "Also update the Library workout" would change.
    if (ids.length > 0) {
      const uses = await supabase.from('program_workouts').select('workout_id, program_id').in('workout_id', ids).eq('workspace_id', workspaceId);
      if (uses.error) throw new Error(`Could not load the workouts' uses: ${uses.error.message}`);
      for (const id of ids) {
        otherPrograms[id] = new Set(uses.data.filter((u) => u.workout_id === id && u.program_id !== program.id).map((u) => u.program_id)).size;
      }
    }
  } else {
    const wanted = [...new Set(one(params.w).split(',').filter((id) => UUID.test(id)))].slice(0, PICKED_MAX);
    if (wanted.length > 0) {
      // Only this workspace's library workouts.
      const own = await supabase.from('workouts').select('id').in('id', wanted).eq('workspace_id', workspaceId).is('client_id', null);
      if (own.error) throw new Error(`Could not load workouts: ${own.error.message}`);
      const ok = new Set(own.data.map((w) => w.id));
      picked = wanted.filter((id) => ok.has(id));
      await loadDocs(picked);
      picked = picked.filter((id) => docs[id]);
    }
  }

  // Muscles of every exercise in the shown workouts (one select), for Program Overview.
  const exerciseIds = [...new Set(Object.values(docs).flatMap((d) => d.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId))))];
  const exerciseMuscles: Record<string, ExerciseMuscles> = {};
  for (let i = 0; i < exerciseIds.length; i += MUSCLE_CHUNK) {
    const ex = await supabase.from('exercises').select('id, primary_muscles, secondary_muscles').in('id', exerciseIds.slice(i, i + MUSCLE_CHUNK));
    if (ex.error) throw new Error(`Could not load the exercises' muscles: ${ex.error.message}`);
    for (const e of ex.data) exerciseMuscles[e.id] = { primary: e.primary_muscles ?? [], secondary: e.secondary_muscles ?? [] };
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Planner"
        subtitle={<span className={styles.intro}>Build, organize, and optimize your training programs.</span>}
        action={<NotificationBell placement="phone" />}
      />
      <LibraryTabs current="/planner" />
      <PlannerView
        mode={mode}
        library={library.data}
        programs={programs.data}
        program={program}
        week={week}
        scope={scope}
        slots={slots}
        picked={picked}
        docs={docs}
        exerciseMuscles={exerciseMuscles}
        otherPrograms={otherPrograms}
        units={units}
        workspaceId={workspaceId}
        pickedMax={PICKED_MAX}
      />
    </div>
  );
}
