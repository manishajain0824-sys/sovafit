import type { Metadata } from 'next';
import { emptyWorkout } from '@caltracker/shared';
import { WorkoutBuilder } from '@/components/workout-builder/workout-builder';
import { ParentLink } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadExercisePrefs } from '@/lib/workouts';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import header from '../[id]/header.module.css';
import styles from '../workouts.module.css';

export const metadata: Metadata = { title: 'New workout · Workouts' };

export default async function NewWorkoutPage() {
  const { unitPrefs: units, workspaceId } = await requireCoach();
  // The id is made here so the first save creates the row; later saves update it.
  const initial = emptyWorkout(() => crypto.randomUUID());
  const prefs = await loadExercisePrefs(await createServerSupabase(), workspaceId);
  return (
    <div className={styles.page}>
      {/* As on a saved workout's page: "‹ Workouts" on the left; the bell on the right on iPhone and iPad. */}
      <div className={header.topRow}>
        <ParentLink href="/workouts" label="Workouts" />
        <NotificationBell placement="phone" />
      </div>
      {/* The builder's editable name is the title ("New workout" until it has one), with the page's h1. */}
      <WorkoutBuilder initial={initial} units={units} workspaceId={workspaceId} mode="library" isNew initialPrefs={prefs} pageTitle />
    </div>
  );
}
