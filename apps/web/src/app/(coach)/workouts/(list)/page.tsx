import type { Metadata } from 'next';
import { countExercises } from '@caltracker/shared';
import { CreateLink, PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { escapeLike } from '../../exercises/filters';
import { WorkoutList } from '../workout-list';
import styles from '../workouts.module.css';
import { LibraryTabs } from '../../library-tabs';
import { NotificationBell } from '@/app/(coach)/notifications/bell';

export const metadata: Metadata = { title: 'Workouts' };

// Libraries stay small in V1; past this the list says so instead of paging.
const LIMIT = 200;

type SearchParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

export default async function WorkoutsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { workspaceId } = await requireCoach();
  const q = one((await searchParams).q).trim().slice(0, 100);

  const supabase = await createServerSupabase();
  const library = () =>
    supabase
      .from('workouts')
      .select('id, name, updated_at, workout_blocks(kind, workout_exercises(id))')
      .eq('workspace_id', workspaceId)
      .is('client_id', null);
  // The list filters in the browser with the shared smart search (typos forgiven), as you type, over the most recent
  // LIMIT. A bigger library also gets the plain name match from the server for a submitted search (?q=), so an older
  // workout can still be found by its name.
  const { data, error } = await library().order('updated_at', { ascending: false }).limit(LIMIT + 1);
  if (error) throw new Error(`Could not load workouts: ${error.message}`);
  const limited = data.length > LIMIT;
  const found = data.slice(0, LIMIT);
  if (limited && q) {
    const older = await library().ilike('name', `%${escapeLike(q)}%`).order('updated_at', { ascending: false }).limit(LIMIT);
    if (older.error) throw new Error(`Could not search workouts: ${older.error.message}`);
    const seen = new Set(found.map((w) => w.id));
    found.push(...older.data.filter((w) => !seen.has(w.id)));
  }
  const rows = found.map((w) => ({
    id: w.id,
    name: w.name,
    updatedAt: w.updated_at,
    // A pick-one group counts once: the client does one of its options.
    exercises: countExercises(w.workout_blocks.map((b) => ({ kind: b.kind, exercises: b.workout_exercises.length }))),
  }));

  return (
    <div className={styles.page}>
      <PageHeader
        title="Workouts"
        // One line on what it is; the phone leaves it out to keep the list high (CSS).
        subtitle={<span className={styles.intro}>A workout is one session: exercises, sets, reps and rest. Build them here, then add them to programs or straight to a client&apos;s calendar.</span>}
        action={<><NotificationBell placement="phone" /><CreateLink href="/workouts/new" thing="workout" data-ph-capture-attribute-label="workout_new" /></>} />
      <LibraryTabs current="/workouts" />

      <WorkoutList rows={rows} initialQuery={q} limited={limited} limit={LIMIT} />
    </div>
  );
}
