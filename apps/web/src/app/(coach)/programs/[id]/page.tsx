import type { Metadata } from 'next';
import { programPageTitle } from '@/lib/page-titles';
import { getProgram } from '@/lib/page-data';
import { PageHeader } from '@/components/ui';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { notFound } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { AssignButton } from '@/components/assign/assign-to-clients';
import { ProgramMenu } from './program-menu';
import { loadLiveSync } from '@/lib/live-sync';
import { loadPickerHistory, pickerHints } from '@/lib/picker-hints';
import { loadExercisePrefs } from '@/lib/workouts';
import { ProgramGrid, type LibraryWorkout, type Slot } from './program-grid';
import type { Alternate } from './alternates';
import styles from '../programs.module.css';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return programPageTitle((await params).id);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Same cap as the workout library page.
const LIBRARY_LIMIT = 200;

export default async function ProgramPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId, userId, unitPrefs: units } = await requireCoach();
  const { id } = await params;
  const justCopied = (await searchParams).copied === '1';
  if (!UUID.test(id)) notFound();
  const supabase = await createServerSupabase();

  const [program, slots, library, live, history, prefs, alternates] = await Promise.all([
    getProgram(id),
    supabase
      .from('program_workouts')
      .select('id, week, day, position, workout_id, workouts(name)')
      .eq('program_id', id)
      .eq('workspace_id', workspaceId)
      .order('week')
      .order('day')
      .order('position'),
    supabase
      .from('workouts')
      .select('id, name')
      .eq('workspace_id', workspaceId)
      .is('client_id', null)
      .order('name')
      .limit(LIBRARY_LIMIT),
    loadLiveSync(supabase, workspaceId, id),
    loadPickerHistory(supabase, workspaceId, userId),
    loadExercisePrefs(supabase, workspaceId),
    supabase
      .from('program_workout_alternates')
      .select('week, day, position, workout_id, workouts(name)')
      .eq('program_id', id)
      .eq('workspace_id', workspaceId)
      .order('week')
      .order('day')
      .order('position'),
  ]);
  if (slots.error) throw new Error(`Could not load the program's workouts: ${slots.error.message}`);
  if (library.error) throw new Error(`Could not load workouts: ${library.error.message}`);
  if (alternates.error) throw new Error(`Could not load the program's alternates: ${alternates.error.message}`);
  if (!program || !live) notFound();

  const initialSlots: Slot[] = slots.data.map((s) => ({
    id: s.id,
    week: s.week,
    day: s.day,
    position: s.position,
    workoutId: s.workout_id,
    workoutName: s.workouts?.name ?? '',
  }));
  const workouts: LibraryWorkout[] = library.data;
  const initialAlternates: Alternate[] = alternates.data.map((a) => ({
    week: a.week,
    day: a.day,
    position: a.position,
    workoutId: a.workout_id,
    workoutName: a.workouts?.name ?? '',
  }));
  const hints = pickerHints(history, workouts);

  return (
    <div className={styles.page}>
      <PageHeader
        title={program.name}
        back={{ href: '/programs', label: 'Programs' }}
        action={<><NotificationBell placement="phone" /><AssignButton kind="program" id={program.id} name={program.name} /></>}
        more={<ProgramMenu id={program.id} name={program.name} />}
        stackOnPhone
      />
      {/* key: opening a different program starts a fresh grid. */}
      <ProgramGrid key={program.id} program={program} initialSlots={initialSlots} initialAlternates={initialAlternates} library={workouts} justCopied={justCopied} liveSync={live} autoProgression={program.auto_progression} hints={hints} units={units} workspaceId={workspaceId} exercisePrefs={prefs} />
    </div>
  );
}
